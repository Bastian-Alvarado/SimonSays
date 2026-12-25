/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Action step executor.
 *
 * Executes an ActionStep[] tree against the live platform services. Steps run
 * sequentially and awaited, so `obs_scene` followed by `obs_text` is ordered
 * the way the author wrote it.
 *
 * Two safety properties V2 lacked:
 *   - `trigger_action` is depth-limited and cycle-guarded. An action that
 *     triggers itself used to recurse until the stack blew.
 *   - A failing step is logged and skipped rather than aborting the whole run,
 *     so one bad OBS source name doesn't silently kill the chat reply after it.
 */

import { evaluate } from './conditions.js';
import { interpolate, nowPlayingVars } from './variables.js';
import { giveValues } from './run-values.js';
import { changeStep as changePoints } from './points-use.js';
import { createLogger } from '../core/logger.js';
import { bus, EVENTS } from '../core/bus.js';
import { pickLine } from '../../shared/pick-line.js';
import { ownSongReplies, ownSongReply } from '../../shared/song-replies.js';
import { OVERLAY_VARS } from '../../shared/overlay-vars.js';
import { youtubeCategoryName } from '../../shared/youtube-categories.js';

const log = createLogger('steps');

const MAX_DEPTH = 8;

/** Which run card field each single-field step writes. */
const RUN_FIELDS = {
  run_set_game: 'game',
  run_set_platform: 'platform',
  run_set_year: 'year',
  run_set_category: 'category',
  run_set_estimate: 'estimate',
};

/** Every value a text layer fills in for itself, by name. */
const OVERLAY_VALUE_NAMES = new Set(OVERLAY_VARS.map((v) => v.name));

/**
 * Fill in an action's own values, and leave the overlay's for the layer.
 *
 * "{user} asked for {followers} followers" written into a text layer should
 * say who asked once, and keep the follower count live afterwards — the layer
 * fills that in, and freezing it at the moment the command ran would turn a
 * counter into a number that never moves. Where a name means something to
 * both, the overlay's meaning wins: {platform} in a text layer is the run
 * card's platform, which is what the layer's own editor offers it as.
 */
function keepOverlayValuesLive(text, ctx) {
  const held = String(text ?? '').replace(/\{([A-Za-z]+)\}/g, (all, name) => (
    OVERLAY_VALUE_NAMES.has(name) ? `\u0000${name}\u0000` : all
  ));
  return interpolate(held, ctx).replace(/\u0000([A-Za-z]+)\u0000/g, '{$1}');
}

/** The timer's time, as the clock on stream writes it: 1:02:03.4, or 12:34.5. */
function formatTimer(s) {
  const ms = s.mode === 'running' && s.startedAt ? Math.max(0, Date.now() - s.startedAt) : (s.elapsedMs || 0);
  const tenths = Math.floor(ms / 100) % 10;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}.${tenths}` : `${pad(m)}:${pad(sec)}.${tenths}`;
}

/** Chat text onto one line, since what it lands on is a single line on stream. */
const flat = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/*
  What a failing step was reaching for, for the log line that says it failed.
  OBS answers a wrong name with "No scene items were found in the specified
  scene by that name or offset" and nothing else, so a log of fifteen of those
  said that something was missing but not what. Three Show/Hide steps still
  named "Player 2" to "Player 4" after the seats became "Player 1" to
  "Player 4", and finding them meant reading every action. With the names in
  the line, the line is the answer. A step that names no scene is looking in
  the one on air, and saying so is the hint that it may be the wrong one.
*/
const NAMED = [['sceneName', 'scene'], ['sourceName', 'source'], ['filterName', 'filter']];

export function stepTarget(step) {
  const cfg = step?.config || {};
  const parts = NAMED.filter(([key]) => cfg[key]).map(([key, word]) => `${word} "${cfg[key]}"`);
  if (step?.type === 'obs_visibility' && !cfg.sceneName && cfg.sourceName) parts.unshift('the scene on air');
  return parts.length ? ` (${parts.join(', ')})` : '';
}

/*
  Steps that are not what a viewer paid points for: the ones that decide, and
  words in chat. A command whose song was not found, whose message was not read
  or whose step failed gives its points back only when nothing else came of it
  (engine/index.js): a sound that played was had. The two that can come to
  nothing without failing say so themselves.
*/
const NOTHING_YET = new Set(['condition', 'trigger_action', 'wait', 'stop', 'repeat', 'random_pick', 'random_choice', 'web_request', 'points_change', 'twitch_chat', 'discord_send', 'discord_webhook', 'browser_tts', 'spotify_control']);

/** Steps that only decide what runs: what came of them is what came of the steps inside. For what a deck button says, where a line in chat is something done. */
const ONLY_DECIDES = new Set(['condition', 'trigger_action', 'wait', 'stop', 'repeat', 'random_pick', 'random_choice']);

/**
 * @param {Array} steps
 * @param {object} ctx      evaluation context from buildContext()
 * @param {object} services { twitch, obs, discord, spotify, actions }
 * @param {object} runState { depth, visited:Set, actionId, stopped, onWait } — see runFor()
 */
export async function runSteps(steps, ctx, services, runState = { depth: 0, visited: new Set() }) {
  if (!Array.isArray(steps)) return;
  // {user.points}, {user.level}, whether a stream is on, and the rest (run-values.js).
  giveValues(ctx, services);
  // `{plan.current}` and the rest, present in every action the way the Spotify
  // ones are, so a message can say where the plan is without moving it.
  if (ctx && ctx.plan === undefined && services?.plan?.vars) ctx.plan = services.plan.vars();
  // {random.user}: somebody who has been talking lately, picked once for the whole run (chatters.js).
  // Kept beside the {random.1-100} numbers, which are read fresh each time and never land here.
  if (ctx && ctx.random === undefined && services?.chatters?.pick) ctx.random = { user: services.chatters.pick(ctx.user?.name || '') };

  for (const step of steps) {
    // "Stop here" ends the action: the rest of this list, and every list it sits in.
    if (runState.stopped) return;
    const before = ctx?.troubles?.length || 0;
    try {
      await runStep(step, ctx, services, runState);
      if (ctx && !NOTHING_YET.has(step.type)) ctx.happened = true;
      if (ctx && !ONLY_DECIDES.has(step.type) && (ctx.troubles?.length || 0) === before) ctx.did = true;
    } catch (err) {
      if (ctx) ctx.failed = true;
      // The steps inside this one have said theirs already.
      if ((ctx?.troubles?.length || 0) === before) trouble(ctx, err);
      log.error(`step "${step?.type}"${stepTarget(step)} failed:`, err);
    }
  }
}

/**
 * Something a step did not manage, kept for whoever pressed the button to be
 * told (engine/index.js, runDockAction): the errors, and what a step passes
 * over in silence everywhere else. `mild` is only worth saying when nothing
 * else in the action did anything either.
 */
function trouble(ctx, { code = '', message = '', error = '', vars } = {}, { mild = false } = {}) {
  if (!ctx) return;
  (ctx.troubles ||= []).push({ code, message: message || error, ...(vars ? { vars } : {}), ...(mild ? { mild } : {}) });
}

/** Going live with a layout, from a step: what Omnilayer could not do is kept, as it only shows it on its own card. */
async function layoutLive(ctx, go, what) {
  try {
    const now = await go();
    const found = (now?.problems || []).find((p) => LAYOUT_TROUBLE[p.code]);
    // The overlay did change: it is OBS's side of it that did not.
    if (found) { trouble(ctx, LAYOUT_TROUBLE[found.code](found)); if (ctx) ctx.did = true; }
  } catch (err) {
    // Off, it does nothing, as its editor says; anything else is worth the log.
    if (err?.code === 'omnilayer_off') { trouble(ctx, err, { mild: true }); return; }
    // A profile with nothing of that type is a setup still being made, not a fault: one line, and the Omnilayer card says it too.
    if (err?.code === 'no_type_layout') { trouble(ctx, err); log.warn(`${what}: ${err.message}`); return; }
    throw err;
  }
}
const LAYOUT_TROUBLE = {
  obs_offline: () => ({ code: 'obs_offline', message: 'OBS is not connected' }),
  no_scene: () => ({ code: 'omni_no_scene', message: 'Omnilayer has no OBS scene to work in' }),
  scene_missing: (p) => ({ code: 'omni_scene_missing', message: `OBS has no scene called ${p.scene}`, vars: { scene: p.scene || '' } }),
};

/**
 * A fresh run of one action's steps.
 *
 * Which action it is travels with the run, because a Later step is kept by
 * the action and the step within it, and reads its steps back from there when
 * its time comes. `onWait` is told the first time the run waits: the dock
 * answers its button then, since a Wait longer than the dock's patience would
 * otherwise look like a button that failed.
 */
export const runFor = (action, extra = {}) => ({ depth: 0, visited: new Set(), actionId: action?.id || '', stopped: false, ...extra });

/*
  The Wait step's limits. Ten minutes is the longest a run is held open: past
  that a restart is likely enough to lose it, and a Later step, which is kept
  on disk, is the one to use.
*/
export const WAIT_MAX_S = 600;
export const REPEAT_MAX = 50;

const clampNumber = (v, lo, hi, fallback) => {
  const x = Number(v);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};

/** A wait in a run, which tells whoever is waiting on the run (runFor's onWait) that it has begun. */
function pause(seconds, runState) {
  if (!(seconds > 0)) return Promise.resolve();
  runState.onWait?.();
  return new Promise((done) => { const t = setTimeout(done, seconds * 1000); t.unref?.(); });
}

/** One of a "Pick one at random" step's choices, each as likely as its weight says. */
export function pickChoice(choices, roll = Math.random()) {
  const weighted = (choices || []).map((c) => ({ c, w: clampNumber(c?.config?.weight, 0, 1000, 1) })).filter((x) => x.w > 0);
  const total = weighted.reduce((sum, x) => sum + x.w, 0);
  if (!total) return null;
  let at = roll * total;
  for (const x of weighted) {
    at -= x.w;
    if (at < 0) return x.c;
  }
  return weighted[weighted.length - 1].c;
}

/*
  pickLine (shared/pick-line.js): one line at random from a box of
  alternatives. Applied to every step whose editor gives a textarea rather
  than a single-line input, since a textarea is the thing that lets you type
  alternatives in the first place. The remaining text fields — stream title,
  OBS scene and text source, browser URL, Spotify URI — are single-line inputs
  holding one specific value, and are deliberately left alone.
*/

/**
 * Where a chat step's message goes: 'twitch' (also anything older or unknown,
 * as every step saved before there was a choice went there), 'youtube',
 * 'both', or 'origin' — YouTube when what set it off came from YouTube chat,
 * Twitch otherwise.
 */
export function chatDestination(sendTo, ctx) {
  if (sendTo === 'origin') {
    const from = ctx?.user?.platform || ctx?.platform;
    // A command typed in Discord is answered in the channel it was typed in.
    if (from === 'discord' && ctx?.discordChannelId) return 'discord';
    return from === 'youtube' ? 'youtube' : 'twitch';
  }
  return ['youtube', 'both'].includes(sendTo) ? sendTo : 'twitch';
}

/** One line to chat, as a chat step sends it: `cfg` is that step's own, for the account and the place. */
async function sayInChat(text, cfg, ctx, { twitch, youtube, discord }) {
  const to = chatDestination(cfg.sendTo, ctx);
  if (to === 'twitch' || to === 'both') {
    await twitch.say(text, {
      useBot: Boolean(cfg.useBotAccount),
      fallbackToMain: cfg.fallbackToMain !== false,
    });
  }
  if ((to === 'youtube' || to === 'both') && youtube?.say) {
    try {
      await youtube.say(text, { cut: true });
    } catch (err) {
      log.warn(`YouTube chat: ${err.message}`);
      // Said to both, Twitch has it: not a button's warning every time YouTube is not live.
      if (to === 'youtube') trouble(ctx, err);
    }
  }
  if (to === 'discord' && discord?.sendMessage) {
    try {
      await discord.sendMessage(ctx.discordChannelId, text.slice(0, 2000), undefined, undefined, undefined, { allowed_mentions: { parse: [] } });
    } catch (err) {
      log.warn(`Discord answer: ${err.message}`);
    }
  }
}

/*
  A song request that added nothing (no song typed, none found, too long, over
  their limit: song-requests.js whyNot) leaves the steps after it with no song to name: "Rita asked for
  by". A chat line that names the song says what went wrong instead — unless the
  step that adds it has words of its own for that, and has said them already — and
  anything else that names it is not run. Lines that do not name it are as they were.
*/
const NAMES_THE_SONG = /\{spotify\.queued/;
const SAYS_THE_SONG = new Set(['twitch_chat', 'discord_send', 'discord_webhook', 'browser_tts', 'omnibar_set', 'text_layer_set']);
async function runStep(step, ctx, services, runState) {
  let cfg = step.config || {};
  if (ctx?.noSong && SAYS_THE_SONG.has(step.type) && NAMES_THE_SONG.test(JSON.stringify(cfg))) {
    if (step.type !== 'twitch_chat' || ctx.noSongAnswered) return;
    ctx.noSongSaid = ctx.noSong;
    cfg = { ...cfg, message: '@{user} {noSongSaid}' };
  }
  const { twitch, obs, discord, spotify, youtube, actions, omnibar, questions, players, poll, giveaway, run, plan, layouts, timer, avatar } = services;

  switch (step.type) {
    // ---------- Control flow ----------
    case 'condition': {
      const passed = evaluate(cfg.logic, ctx);
      const branch = passed ? step.thenActions : step.elseActions;
      await runSteps(branch, ctx, services, runState);
      return;
    }

    case 'trigger_action': {
      if (!cfg.actionId) return;

      if (runState.depth >= MAX_DEPTH) {
        log.warn(`trigger_action stopped: max depth ${MAX_DEPTH} reached`);
        return;
      }
      if (runState.visited.has(cfg.actionId)) {
        log.warn(`trigger_action stopped: cycle detected on ${cfg.actionId}`);
        return;
      }

      const target = actions.getById(cfg.actionId);
      if (!target) {
        log.warn(`trigger_action: no action with id ${cfg.actionId}`);
        trouble(ctx, { code: 'action_gone', message: 'the action it runs is gone' });
        return;
      }

      // A run of its own — a "Stop here" in it ends that action, not this one —
      // but the same dock still waiting to hear the first wait.
      const nextState = {
        depth: runState.depth + 1,
        visited: new Set([...runState.visited, cfg.actionId]),
        actionId: cfg.actionId,
        stopped: false,
        onWait: runState.onWait,
      };
      await runSteps(target.actions, ctx, services, nextState);
      // A raid or a stream that would not start in there ends this one too: its next step may be the one that ends the stream.
      if (nextState.broke) runState.stopped = runState.broke = true;
      return;
    }

    /*
      A pause, then the next step: show a source, wait ten seconds, hide it.
      Held in the run itself, so a restart in the middle loses the rest; the
      editor says so and points at Later for anything long.
    */
    case 'wait':
      await pause(clampNumber(cfg.seconds, 0, WAIT_MAX_S, 1), runState);
      return;

    // The rest of the action does not run. Mostly inside a Condition: not a mod, say so and stop.
    case 'stop':
      runState.stopped = true;
      return;

    // Points given to somebody or taken; with not enough to take, the action may end here (points-use.js).
    case 'points_change':
      if (changePoints(cfg, ctx)) runState.stopped = true;
      return;

    /*
      Its steps, a number of times, with a wait between each if one is set:
      a source flashed three times, a countdown said in chat. {repeat.count}
      is which time it is, from 1.
    */
    case 'repeat': {
      const times = Math.round(clampNumber(cfg.times, 1, REPEAT_MAX, 2));
      const gap = clampNumber(cfg.waitSeconds, 0, WAIT_MAX_S, 0);
      for (let i = 0; i < times && !runState.stopped; i++) {
        if (i > 0) await pause(gap, runState);
        if (runState.stopped) return;
        ctx.repeat = { count: i + 1, times };
        await runSteps(step.thenActions, ctx, services, runState);
      }
      return;
    }

    /*
      One of its choices, at random: each choice is a step of its own
      (random_choice) holding its weight and its steps, so every list in the
      editor — dragging, adding, deleting — works on choices as it does on
      anything else.
    */
    case 'random_pick': {
      const choice = pickChoice((step.thenActions || []).filter((s) => s?.type === 'random_choice'));
      if (choice) await runSteps(choice.thenActions, ctx, services, runState);
      return;
    }

    // Only ever run through its pick; on its own it is its steps.
    case 'random_choice':
      await runSteps(step.thenActions, ctx, services, runState);
      return;

    // Written down to run on its own later (later.js); the action carries on now.
    case 'later':
      services.later?.schedule(step, ctx, runState);
      return;

    /*
      A sound file, played where the alerts' sounds are: the overlay page in
      OBS that shows them, so the stream hears it, or the dock when none is
      open (api/ws.js picks). No alert, no queue: "!airhorn" goes off at once.
    */
    case 'play_sound': {
      const url = String(cfg.soundUrl || '').trim();
      if (!url) return;
      bus.emit(EVENTS.DEVICE, { kind: 'play_sound', url, volume: clampNumber(cfg.soundVolume, 0, 1, 1) });
      return;
    }

    /*
      Ask a web address, and keep the answer for the steps after it as
      {response}, {response.status}, {response.json.…} (web-fetch.js). Values
      put into the address are made safe for one, so {input} can be typed by
      a viewer; the body and the headers are put in as they are.
    */
    case 'web_request': {
      const fetchFor = services.webFetch || ((req) => import('./web-fetch.js').then((m) => m.fetchForStep(req)));
      const url = interpolate(String(cfg.url || ''), ctx, encodeURIComponent);
      const res = await fetchFor({
        url,
        method: cfg.method === 'POST' ? 'POST' : 'GET',
        body: interpolate(String(cfg.body || ''), ctx),
        headers: interpolate(String(cfg.headers || ''), ctx),
      });
      ctx.response = res;
      // Only the host in the log: an address often carries its API key.
      let host = '';
      try { host = new URL(url).host; } catch { /* not an address: the error says so */ }
      if (!res.ok) log.warn(`web request to ${host || 'an unreadable address'} failed: ${res.error || res.status}`);
      // The steps after it can read {response} and put it right, so it is only said when nothing else was done.
      if (!res.ok) trouble(ctx, { message: `${host || cfg.url || ''}: ${res.error || res.status}` }, { mild: true });
      return;
    }

    // ---------- Twitch ----------
    /*
      To Twitch as ever, or to YouTube, or both — or to where it came from, so
      a command a YouTube viewer typed is answered where they can read it. A
      message to YouTube costs 50 units of the day's allowance, so it is never
      the default; one that cannot go there is logged and the rest runs on.
    */
    case 'twitch_chat': {
      const text = interpolate(pickLine(cfg.message), ctx);
      if (text) await sayInChat(text, cfg, ctx, services);
      return;
    }

    case 'twitch_set_title':
      await twitch.setTitle(interpolate(cfg.title, ctx));
      return;

    /*
      The broadcast on air, or the next one scheduled. Nothing is sent for an
      empty result, so "!ytitle" on its own cannot blank a title — and for the
      description, cannot wipe the whole thing. The description keeps its line
      breaks; the title is one line, as YouTube requires.
    */
    case 'youtube_set_title':
    case 'youtube_set_description': {
      if (!youtube) return;
      const isTitle = step.type === 'youtube_set_title';
      const text = isTitle
        ? flat(interpolate(cfg.title || '', ctx))
        : String(interpolate(cfg.description || '', ctx)).trim();
      if (!text) return;
      try {
        await (isTitle ? youtube.setTitle(text) : youtube.setDescription(text));
      } catch (err) {
        log.warn(err.message);
        trouble(ctx, err);
      }
      return;
    }

    /*
      Flips between the two categories the step names, so a single dock button
      can switch a stream between Gaming and People & Blogs. Afterwards
      {youtube.category} is the one it landed on, for a chat step to announce.
    */
    case 'youtube_toggle_category': {
      if (!youtube?.toggleCategory) return;
      try {
        const now = await youtube.toggleCategory(cfg.categoryA || '20', cfg.categoryB || '');
        ctx.youtube = { ...(ctx.youtube || {}), category: youtubeCategoryName(now) };
      } catch (err) {
        log.warn(err.message);
        trouble(ctx, err);
      }
      return;
    }

    case 'twitch_set_category':
      // Interpolated, like every other step. Without this a category action
      // built around "{input}" — the obvious way to write "!game <name>" —
      // sent Twitch the literal text instead of what the viewer typed.
      // `setCategory` looks a name up only when no id is given, so an action
      // carrying a name must leave `gameId` empty.
      await twitch.setCategory(interpolate(cfg.gameId, ctx), interpolate(cfg.gameName, ctx));
      return;

    // ---------- OBS ----------
    // With a transition named, that one for this switch only (a stinger for one command); the usual one otherwise.
    case 'obs_scene':
      if (cfg.transition) await obs.setScene(interpolate(cfg.sceneName, ctx), { transition: cfg.transition });
      else await obs.setScene(interpolate(cfg.sceneName, ctx));
      return;

    /*
      These three read a missing choice the way their editors show it — Show,
      Enable, Mute — rather than as false. A step saved without one meant what
      it showed, and reading it as off did the opposite of what was on screen.

      Each can also be 'toggle': on if it is off and off if it is on, asked of
      OBS at the time, so one command does both — a !blur that unblurs too.
    */
    case 'obs_visibility':
      if (cfg.visible === 'toggle') await obs.toggleSourceVisible(cfg.sceneName, cfg.sourceName);
      else await obs.setSourceVisible(cfg.sceneName, cfg.sourceName, cfg.visible !== false);
      return;

    case 'obs_text':
      await obs.setText(cfg.sourceName, interpolate(cfg.textContent, ctx));
      return;

    case 'obs_filter_toggle':
      if (cfg.filterEnabled === 'toggle') await obs.toggleFilter(cfg.sourceName, cfg.filterName);
      else await obs.setFilterEnabled(cfg.sourceName, cfg.filterName, cfg.filterEnabled !== false);
      return;

    case 'obs_set_volume':
      await obs.setVolumeDb(cfg.sourceName, Number(cfg.volumeDb ?? 0));
      return;

    case 'obs_set_mute':
      if (cfg.muted === 'toggle') await obs.toggleMuted(cfg.sourceName);
      else await obs.setMuted(cfg.sourceName, cfg.muted !== false);
      return;

    case 'obs_save_replay':
      await obs.saveReplayBuffer();
      return;

    /*
      Ends the stream in OBS — the end of a "goodnight" action, after the
      outro has played. Nothing going is nothing to stop, not a failure.
      OBS then says the stream stopped, which is the "Stream ended" trigger.
    */
    case 'obs_stop_stream':
      if (!(await obs.stopStream())) log.info('stop streaming: OBS was not streaming');
      return;

    // Goes on once OBS is sending it. One that would not start ends the action: what follows is for a stream that is on.
    case 'obs_start_stream':
      runState.onWait?.();
      try {
        if (!(await obs.startStream())) log.info('start streaming: OBS was streaming already');
      } catch (err) {
        runState.stopped = runState.broke = true;
        throw err;
      }
      return;

    case 'obs_record':
      await obs.record(['start', 'stop', 'toggle', 'pause', 'resume', 'pause_toggle'].includes(cfg.recordOp) ? cfg.recordOp : 'toggle');
      return;

    case 'obs_set_browser_url':
      await obs.setBrowserUrl(cfg.sourceName, interpolate(cfg.browserUrl, ctx));
      return;

    case 'obs_set_transform':
      await obs.setTransform(cfg.sceneName, cfg.sourceName, {
        positionX: cfg.positionX,
        positionY: cfg.positionY,
        scale: cfg.scale,
        rotation: cfg.rotation,
      });
      return;

    // ---------- Discord ----------
    case 'discord_webhook': {
      const template = pickLine(cfg.message);
      const content = interpolate(template, ctx);
      if (!cfg.webhookUrl || !content) return;
      // Only the pings written into the step, as with the bot's own message below: a viewer's words can say @everyone.
      await discord.postWebhook(cfg.webhookUrl, content, discord.mentionsFrom?.(template));
      return;
    }

    /*
      A message from the bot itself, to any channel it can post in — no
      webhook to set up — with an optional card. Only the pings written into
      the step go out, never ones that arrive through a variable.
    */
    case 'discord_send': {
      if (!discord?.sendMessage || !cfg.channelId) return;
      const template = pickLine(cfg.message || '');
      const content = interpolate(template, ctx);
      const card = cfg.card ? {
        title: interpolate(cfg.cardTitle || '', ctx) || undefined,
        description: interpolate(cfg.cardDescription || '', ctx) || undefined,
        color: cfg.cardColor || undefined,
        image: flat(interpolate(cfg.cardImage || '', ctx)) || undefined,
        url: flat(interpolate(cfg.cardUrl || '', ctx)) || undefined,
      } : undefined;
      if (!content && !(card && (card.title || card.description || card.image))) return;
      await discord.sendMessage(cfg.channelId, content, card, undefined, undefined, {
        allowed_mentions: discord.mentionsFrom ? discord.mentionsFrom(`${template} ${cfg.cardDescription || ''}`) : { parse: ['users'] },
      });
      return;
    }

    // ---------- Spotify ----------
    case 'spotify_control': {
      const op = cfg.spotifyOperation;

      if (op === 'queue') {
        const { songs } = services;
        const u = ctx.user || {};
        let queued = null;
        const typed = interpolate(cfg.spotifyUri, ctx);
        ctx.noSong = '';
        ctx.noSongAnswered = false;
        try {
          queued = await songs.request(typed, { id: u.id, name: u.name, platform: u.platform, avatar: u.avatar }, { free: Boolean(u.isMod || u.isBroadcaster || !u.platform || u.platform === 'system') });
        } catch (err) {
          ctx.noSong = songs.whyNot(err, ctx.command?.trigger);
          log.info(err.message);
          trouble(ctx, err);
          /*
            Their own replies on the step: said here, where it was asked, and only
            to a viewer, who has an id. OBS starting, a new song on Spotify and a
            press on the deck have a name at most; and somebody at the points shop
            in Discord is answered by the shop, not in Twitch chat.
          */
          const viewer = u.id && u.name && u.platform && u.platform !== 'system' && (u.platform !== 'discord' || ctx.discordChannelId);
          if (viewer && ownSongReplies(cfg.songReplies)) {
            const line = pickLine(ownSongReply(cfg.songReplies, err.why)) || '@{user} {noSong}';
            ctx.noSongAnswered = true;
            ctx.noSongSaid = ctx.noSong;
            await sayInChat(flat(interpolate(line, { ...ctx, ...songs.replyVars(err, ctx.command?.trigger, typed) })), { sendTo: 'origin', useBotAccount: true }, ctx, services);
          }
        }
        // Steps share one context, so a later chat step in the same action can
        // name what was added — the point of V2's {spotify.queuedTrack}.
        if (queued) {
          ctx.happened = true;
          ctx.spotify = {
            ...(ctx.spotify || {}),
            queuedTrack: queued.name,
            queuedArtist: queued.artist,
            queuedAlbum: queued.album,
            queuedUrl: queued.url,
            queuedPosition: queued.position,
          };
        }
        return;
      }

      await spotify.control(op);
      ctx.happened = true;

      // After a skip the next step usually announces the new track, so wait for
      // Spotify to actually switch before letting it run.
      if (op === 'next' || op === 'previous') {
        const now = await spotify.settleAfterSkip?.();
        if (now) ctx.spotify = { ...(ctx.spotify || {}), ...nowPlayingVars(now) };
      }
      return;
    }

    // ---------- DroidCam ----------
    case 'droidcam_control': {
      if (!services.droidcam?.control) return;
      // Interpolated so a viewer can drive it: "!zoom 3.5" reaching a step
      // configured with {input} is the whole point of exposing this.
      const raw = interpolate(String(cfg.droidcamValue ?? ''), ctx);
      try {
        await services.droidcam.control(cfg.droidcamOperation, raw);
      } catch (err) {
        // runSteps already isolates a failing step, so this is not what keeps
        // the rest of the action running — it names the operation, which the
        // generic handler cannot, and an action with several camera steps is
        // otherwise indistinguishable in the log.
        log.warn(`droidcam ${cfg.droidcamOperation} failed: ${err.message}`);
        trouble(ctx, err);
      }
      return;
    }

    // ---------- Omnibar ----------
    /*
      Put a viewer's message into the question queue.

      A step rather than its own trigger word, so it hangs off an ordinary
      command and inherits what a command already has: who may use it, and how
      often. A question box without a cooldown is a queue one person can fill
      by themselves.

      Defaults to {message}, which is what the viewer typed after the command.
    */
    // ---------- The players list ----------
    /*
      Who joins is whoever the step names — {user} for "!join", so a viewer
      adds themselves — with a colour from what they typed after it. Who may
      use the command is the command's business, as ever.
    */
    case 'players_join': {
      if (!players?.join) return;
      const name = flat(interpolate(pickLine(cfg.name || '{user}'), ctx));
      if (!players.join(name, flat(interpolate(cfg.colour || '', ctx)))) log.warn(`players: could not add "${name}"`);
      return;
    }

    case 'players_state': {
      if (!players?.setState) return;
      players.setState(flat(interpolate(pickLine(cfg.name || '{input}'), ctx)), cfg.playerState || 'out');
      return;
    }

    case 'players_remove': {
      if (!players?.remove) return;
      players.remove(flat(interpolate(pickLine(cfg.name || '{input}'), ctx)));
      return;
    }

    case 'players_reset':
      players?.reset?.();
      return;

    case 'players_clear':
      players?.clear?.();
      return;

    // ---------- The poll ----------
    /*
      "!poll Who is the impostor? | Red | Blue" opens that poll; the command
      alone opens the one set up on the Polls screen. Who may is the
      command's business, as ever — make it a mod command.
    */
    case 'poll_open':
      poll?.open?.(flat(interpolate(cfg.text ?? '{input}', ctx)));
      return;

    case 'poll_close':
      poll?.close?.();
      return;

    case 'poll_reset':
      poll?.reset?.();
      return;

    // The giveaway (giveaway.js). A refusal — nothing to draw, no prize — is the log's, not the action's end.
    case 'giveaway_open':
      await Promise.resolve(giveaway?.open?.(flat(interpolate(cfg.prize ?? '', ctx)))).catch((err) => { trouble(ctx, err); log.warn(`giveaway: ${err.message}`); });
      return;

    case 'giveaway_close':
      await Promise.resolve(giveaway?.close?.()).catch((err) => { trouble(ctx, err); log.warn(`giveaway: ${err.message}`); });
      return;

    case 'giveaway_draw':
      await Promise.resolve(giveaway?.draw?.()).catch((err) => { trouble(ctx, err); log.warn(`giveaway: ${err.message}`); });
      return;

    // ---------- The avatars ----------
    /*
      A face for every avatar on screen: a pixel avatar's expression, or the
      name of a set of pictures on a PNGtuber layer. "!face happy" works with
      {input} as the face.
    */
    case 'avatar_face':
      avatar?.face?.(flat(interpolate(cfg.face ?? '{input}', ctx)), Number(cfg.seconds) || 5);
      return;

    /*
      Viewers dress every pixel avatar on screen: an outfit or a hat, for a
      few minutes. {input} is what they typed — "!outfit" and a name, or the
      text a channel-point reward asks for — and loose words do, in English
      and Spanish.
    */
    /*
      Twitch, from an action: shout somebody out ("!so {input}"), clip the
      stream — {clip.url} is its link for the steps after — or drop a marker
      in the VOD.
    */
    case 'twitch_shoutout': {
      const target = flat(interpolate(cfg.target ?? '{input}', ctx));
      if (!target.trim()) return;
      const r = await services.twitchExtras?.shoutout?.(target);
      if (r?.ok === false) trouble(ctx, r);
      // Twitch's own shoutout and the line in chat go separately, and one can go without the other.
      else if (r?.failures?.length) { trouble(ctx, r.failures[0]); if (ctx) ctx.did = true; }
      return;
    }

    /*
      Sending everybody to somebody else's stream ("!raid {input}"), or calling
      it off while Twitch counts down. {raid.name}, {raid.link} and {raid.game}
      are for the steps after. One that did not start ends the action: what
      follows says goodbye and may well end the stream. Asked for in chat, the
      reason is said there.
    */
    case 'twitch_start_raid': {
      const off = cfg.raidOp === 'cancel';
      const asked = off ? '' : flat(interpolate(cfg.target ?? '{input}', ctx));
      const r = (off ? await services.twitchExtras?.cancelRaid?.() : await services.twitchExtras?.raid?.(asked)) || { ok: false, why: 'failed', error: 'Twitch is not here' };
      ctx.raid = { ok: r.ok, name: r.name || '', link: r.link || '', game: r.game || '' };
      if (r.ok) return;
      // None to call off is as good as called off; any other failure has the raid still counting down.
      if (!off || r.why !== 'none') runState.stopped = runState.broke = true;
      if (ctx.command || ctx.chatId) {
        ctx.raidSaid = services.twitchExtras?.whyNotRaid?.(r, ctx.command?.trigger) || '';
        if (ctx.raidSaid) await runStep({ type: 'twitch_chat', config: { message: '@{user} {raidSaid}', sendTo: 'origin' } }, ctx, services, runState).catch((err) => log.debug(`could not say why: ${err.message}`));
      }
      throw new Error(r.error);
    }

    // Twitch's ads: the next ones five minutes later, or some now. Asked for in chat, why not is said there.
    case 'twitch_ads': {
      const r = (cfg.adOp === 'run' ? await services.twitchAds?.run?.(cfg.adSeconds) : await services.twitchAds?.snooze?.()) || { ok: false, why: 'failed', error: 'Twitch is not here' };
      if (r.ok) return;
      if (ctx.command || ctx.chatId) {
        ctx.adSaid = services.twitchAds?.whyNot?.(r.why) || '';
        if (ctx.adSaid) await runStep({ type: 'twitch_chat', config: { message: '@{user} {adSaid}', sendTo: 'origin' } }, ctx, services, runState).catch((err) => log.debug(`could not say why: ${err.message}`));
      }
      throw new Error(r.error);
    }

    // The match and its score (versus.js). {versus.…} is there for every step (run-values.js).
    case 'versus': {
      try {
        services.versus?.step?.({
          op: cfg.versusOp || 'add',
          who: flat(interpolate(cfg.versusWho ?? '{input}', ctx)),
          text: flat(interpolate(cfg.versusText ?? '{input}', ctx)),
        });
      } catch (err) {
        // Asked for in chat, why not is said there.
        ctx.versusSaid = services.versus?.whyNot?.[err.code] || '';
        if (ctx.versusSaid && (ctx.command || ctx.chatId)) await runStep({ type: 'twitch_chat', config: { message: '@{user} {versusSaid}', sendTo: 'origin' } }, ctx, services, runState).catch((e) => log.debug(`could not say why: ${e.message}`));
        throw err;
      }
      return;
    }

    // The omnibar off the screen, back, or left to its own times (ticker.js).
    case 'ticker': {
      const forSeconds = flat(interpolate(String(cfg.tickerSeconds ?? ''), ctx));
      services.ticker?.control?.({ op: cfg.tickerOp || 'toggle', layoutId: cfg.layoutId || '', sceneType: cfg.sceneType || '', seconds: forSeconds });
      return;
    }

    // A quote shown or kept (quotes.js), and there for the steps after as {quote.text} and the rest.
    case 'quote': {
      const { quotes } = services;
      ctx.quote = quotes.values(null);
      try {
        ctx.quote = quotes.values(quotes.step({
          op: cfg.quoteOp || 'show',
          which: flat(interpolate(cfg.quoteWhich ?? '{input}', ctx)),
          text: flat(interpolate(cfg.quoteText ?? '{input}', ctx)),
          by: flat(interpolate(cfg.quoteBy ?? '', ctx)),
          onStream: cfg.quoteOnStream !== false,
          addedBy: ctx.user?.name,
        }));
      } catch (err) {
        // Asked for in chat, why not is said there.
        ctx.quoteSaid = { no_quote: 'no encuentro esa cita.', quote_empty: 'falta lo que se dijo.', quote_limit: 'ya no caben más citas.' }[err.code] || '';
        if (ctx.quoteSaid && (ctx.command || ctx.chatId)) await runStep({ type: 'twitch_chat', config: { message: '@{user} {quoteSaid}', sendTo: 'origin' } }, ctx, services, runState).catch((e) => log.debug(`could not say why: ${e.message}`));
        throw err;
      }
      return;
    }

    /*
      Channel point rewards SimonSays made: the redemption that set this off
      marked done or given back, or a reward paused, hidden, or at another cost.
    */
    case 'twitch_reward': {
      const what = cfg.rewardOp || 'refund';
      if (what === 'done' || what === 'refund') { await services.twitchRewards?.settle?.(ctx.event, what === 'done'); return; }
      if (!cfg.rewardId) throw new Error('no reward chosen');
      await services.twitchRewards?.change?.(cfg.rewardId, what, flat(interpolate(cfg.rewardCost ?? '', ctx)).replace(/[,.\s]/g, ''));
      return;
    }

    /*
      Moderating from an action, through the channel's login
      (engine/twitch-mod.js): time out, ban or unban somebody by name —
      "{user}" is whoever set it off, "{input}" whoever they named — delete
      the message that set it off, or switch one of the chat's modes.
    */
    case 'twitch_moderate':
      await services.twitchMod?.step?.({ ...cfg, what: cfg.what || 'timeout', targetName: flat(interpolate(cfg.target ?? '{user}', ctx)), reason: flat(interpolate(cfg.reason ?? '', ctx)) }, ctx);
      return;

    case 'twitch_chat_mode':
      await services.twitchMod?.step?.({ ...cfg, what: 'chat_mode' }, ctx);
      return;

    case 'twitch_clip': {
      const made = await services.twitchExtras?.clip?.();
      if (made?.ok === false) trouble(ctx, made);
      ctx.clip = made?.ok ? { url: made.url, id: made.id } : { url: '', id: '', error: made?.error || '' };
      return;
    }

    case 'twitch_marker': {
      const made = await services.twitchExtras?.marker?.(flat(interpolate(cfg.description ?? '{input}', ctx)));
      if (made?.ok === false) trouble(ctx, made);
      return;
    }

    /*
      Every pixel avatar on screen does something once: drinks a glass of
      water. {input} lets chat pick, by name or a loose word ("!tomar agua").
    */
    case 'avatar_action':
      avatar?.act?.(flat(interpolate(cfg.action ?? 'drink', ctx)));
      return;

    case 'avatar_dress':
      avatar?.dress?.(cfg.what === 'hat' ? 'hat' : 'outfit', flat(interpolate(cfg.name ?? '{input}', ctx)), Number(cfg.minutes) || 5);
      return;

    case 'question_add': {
      if (!questions?.add) return;
      const asked = interpolate(pickLine(cfg.text || '{message}'), ctx);
      if (!asked || !asked.trim()) return;
      /*
        Who asked is whoever ran it, unless the step says otherwise — so a mod
        can pass on a question from somewhere chat cannot see, and the queue
        credits the person it came from rather than the mod who typed it.
      */
      const named = String(cfg.asker ?? '').trim() ? flat(interpolate(cfg.asker, ctx)).trim() : '';
      /*
        ctx.user is the whole chatter — name, id, badges — not a name. Their id
        and the message it came in on go along, so a moderator deleting the
        message or timing them out takes the question too. A question passed
        on for somebody else is not theirs to lose that way.
      */
      questions.add({
        user: named || ctx.user?.name,
        ...(named ? {} : { userId: ctx.user?.id, msgId: ctx.chatId }),
        platform: ctx.platform,
        text: asked,
      });
      return;
    }

    case 'omnibar_set': {
      if (!omnibar?.setItemText) return;
      omnibar.setItemText(cfg.slotId, interpolate(pickLine(cfg.text), ctx));
      return;
    }

    /*
      {input} by default, so "!goal +50" adds fifty. Afterwards {goal.value},
      {goal.target}, {goal.left} and {goal.percent} say where it got to, for a
      chat step after this one.
    */
    /*
      The run timer, from chat or from an action. Afterwards {timer.time} is
      the time on the clock, for a chat step after it: "Finished in {timer.time}".
    */
    case 'timer_control': {
      if (!timer?.control) return;
      const now = timer.control(cfg.timerOp || 'toggle');
      if (now) ctx.timer = { time: formatTimer(now), mode: now.mode };
      return;
    }

    /*
      The countdown: one of the saved setups started from the top, or the
      clock paused, carried on, given or docked time, or put back. After it,
      {countdown.time} is what is left and {countdown.label} what it says,
      for a chat step: "Volvemos en {countdown.time}".
    */
    /*
      Omnilayer: put a layout on stream — the overlay, and where OBS puts the
      game and the camera — with the transition set up for it, or the one
      this step names.
    */
    case 'layout_switch': {
      // A scene type means whichever layout is that type in the profile that is on (scene-types.js).
      // A type since deleted falls back to the layout the step named before it named the type.
      const byType = Boolean(cfg.sceneType && services.omnilayer?.goLiveType && (!services.omnilayer.hasType || services.omnilayer.hasType(cfg.sceneType)));
      if (!byType && (!services.omnilayer?.goLive || !cfg.layoutId)) return;
      const how = { transition: cfg.transition || '' };
      await layoutLive(ctx, () => (byType ? services.omnilayer.goLiveType(cfg.sceneType, how) : services.omnilayer.goLive(cfg.layoutId, how)), 'go live with a type');
      return;
    }

    /*
      Remote players: whose game is on screen — what the stand-in slots
      (ON_SCREEN_SOURCE) show, the Gameplay layouts' game, full screen. A seat by
      number or by who is in it, so "!ver benji" works with {input}. With a
      scene type it then goes live with that type's layout too — but, unless
      the step says any layout will do, only from a layout already showing the
      players: a viewer's command never takes the stream off the start screen,
      BRB or Just Chatting. From one of those it only changes whose game will
      be up when the stream comes back to it.
    */
    case 'remote_on_screen': {
      const rp = services.remotePlayers;
      if (!rp?.putOnScreen) return;
      const n = rp.putOnScreen(flat(interpolate(String(cfg.player ?? '{input}'), ctx)));
      if (!n) trouble(ctx, { code: 'remote_no_seat', message: 'there is no seat like that' });
      if (!n || !cfg.sceneType || !services.omnilayer?.goLiveType) return;
      if (cfg.anyLayout !== true && !rp.liveShowsPlayers()) return;
      await layoutLive(ctx, () => services.omnilayer.goLiveType(cfg.sceneType, { transition: cfg.transition || '' }), 'player on screen');
      return;
    }

    case 'countdown_control': {
      if (!services.countdown?.act) return;
      const { after, time } = services.countdown.act(cfg.countdownOp || 'start', {
        timer: cfg.timer || '',
        amount: interpolate(cfg.value ?? '1:00', ctx),
      });
      ctx.countdown = { time, label: after.label || '', mode: after.mode };
      return;
    }

    /*
      A counter's number; deaths for a step saved before there were others.
      {input} by default, so "!muerte" on its own is one more, "!muerte -1"
      takes one back and "!muerte 5" sets it. {deaths}, or {counter.<id>}, is
      the count for a chat step after this one (run-values.js).
    */
    case 'deaths_change': {
      if (!services.counters?.change) return;
      const which = cfg.counter || 'deaths';
      if (!services.counters.change(which, cfg.deathsOp || 'auto', interpolate(cfg.value ?? '{input}', ctx))) log.warn(`no counter called ${which}: it was deleted`);
      return;
    }

    case 'goal_change': {
      if (!omnibar?.changeGoal) return;
      const now = omnibar.changeGoal(cfg.slotId, cfg.goalMode || 'auto', interpolate(cfg.value ?? '{input}', ctx));
      if (now) ctx.goal = now;
      return;
    }

    case 'text_layer_set': {
      if (!layouts?.setTextLayer) return;
      layouts.setTextLayer(cfg.layoutId, cfg.layerUid, keepOverlayValuesLive(pickLine(cfg.text), ctx));
      return;
    }

    // ---------- The run card ----------
    /*
      One field each, so the editor lists them by name. The value is written
      whatever it comes to, empty included: "!platform" on its own is how a mod
      takes a platform off the card.
    */
    case 'run_set_game':
    case 'run_set_platform':
    case 'run_set_year':
    case 'run_set_category':
    case 'run_set_estimate': {
      if (!run?.setField) return;
      run.setField(RUN_FIELDS[step.type], flat(interpolate(pickLine(cfg.value), ctx)));
      return;
    }

    /*
      A person's name is always written, like the fields above. The second
      line only when the step has something in its box, so a step that renames
      the runner leaves their pronouns alone — which is also why a blank box
      means "leave it" rather than "empty it".
    */
    case 'run_set_runner':
    case 'run_set_host':
    case 'run_set_commentator': {
      if (!run?.setPerson) return;
      const fields = { name: flat(interpolate(pickLine(cfg.name), ctx)) };
      if (String(cfg.subtitle ?? '').trim()) fields.subtitle = flat(interpolate(pickLine(cfg.subtitle), ctx));
      const role = step.type.slice('run_set_'.length);
      run.setPerson(role, fields, role === 'commentator' ? (cfg.seat ?? 1) : undefined);
      return;
    }

    case 'run_clear': {
      if (!run?.clear) return;
      run.clear(cfg.clearWhat || 'all');
      return;
    }

    // ---------- The stream plan ----------
    /*
      Each refreshes `{plan.*}` afterwards, so a chat step after it can say
      "now: {plan.current}" and mean the activity it moved to.
    */
    case 'plan_add': {
      if (!plan?.add) return;
      plan.add(flat(interpolate(pickLine(cfg.text), ctx)), flat(interpolate(cfg.note || '', ctx)), cfg.where || 'end');
      ctx.plan = plan.vars();
      return;
    }

    case 'plan_next':
    case 'plan_back': {
      if (!plan?.step) return;
      plan.step(step.type === 'plan_next' ? 1 : -1);
      ctx.plan = plan.vars();
      return;
    }

    // ---------- Device (browser-only capability) ----------
    case 'browser_tts': {
      // In line behind whatever is being read, cut and checked (speech.js). A Gemini voice is made here and the page only plays it.
      const line = pickLine(cfg.ttsText || cfg.message);
      const became = await services.speech.say({
        render: (c) => interpolate(line, c),
        provider: cfg.ttsProvider,
        voice: cfg.ttsVoice,
        rate: cfg.ttsRate ?? 1,
        pitch: cfg.ttsPitch ?? 1,
        volume: cfg.ttsVolume ?? 1,
        synthesise: services.tts?.synthesise,
      }, ctx);
      // Their own words, not read: a command that cost points gives them back (engine/index.js).
      if (['reading', 'waiting'].includes(became)) ctx.happened = true;
      else if (/\{(input|message|command\.args)/.test(line)) ctx.notRead = became;
      return;
    }

    case 'speech_control': {
      const op = ['skip', 'clear', 'pause', 'resume', 'pause_toggle', 'on', 'off', 'toggle'].includes(cfg.speechOp) ? cfg.speechOp : 'skip';
      await services.speech.control({ op });
      return;
    }

    // The panic button (engine/panic.js), so a command only moderators may use can press it from chat.
    case 'chat_panic':
      services.panic({ op: ['start', 'stop', 'toggle'].includes(cfg.panicOp) ? cfg.panicOp : 'start' }, { name: ctx.user?.platform === 'system' ? '' : ctx.user?.name || '' });
      return;

    default:
      log.warn(`unknown step type "${step.type}"`);
  }
}
