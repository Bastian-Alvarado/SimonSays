/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * What a deck button knows about the stream: whether its thing is on (lit),
 * and the number it is about (a count or a clock).
 *
 * Worked out from what every screen is sent already, never from what was
 * pressed: a layout changed from chat or from OBS moves the light as well.
 * `live` is put together by web/deckLive.ts. What cannot be known is not lit.
 */
import { ON_SCREEN_SOURCE } from './remote-players.js';
import { dockBuiltin } from './dock-builtins.js';
import { tickerLayouts, tickerShown } from './ticker.js';

/** The layout Omnilayer has on stream: none while it is off, or with OBS on a scene of its own. The server's onAir() is the same. */
export function layoutOnAir({ omnilayer, layouts, obsScene } = {}) {
  if (!omnilayer?.enabled || !omnilayer.live) return null;
  if (omnilayer.scene && obsScene && obsScene !== omnilayer.scene) return null;
  return (layouts || []).find((l) => l.id === omnilayer.live) || null;
}

const showsWhoIsOn = (layout) => Boolean(layout?.layers?.some((y) => y.type === 'source' && y.visible !== false && y.config?.source === ON_SCREEN_SOURCE));

/** Whether one step's result is what is on now: true, false, or null for a step that says nothing about it. */
function stepIsOn(step, live) {
  const cfg = step?.config || {};
  if (step?.type === 'layout_switch') {
    const layout = layoutOnAir(live);
    // By its type, while there is a type like that, as the step itself goes (engine/steps.js).
    const byType = cfg.sceneType && (live.omnilayer?.types || []).some((x) => x.id === cfg.sceneType);
    if (!byType && !cfg.layoutId) return null;
    return Boolean(layout) && (byType ? layout.sceneType === cfg.sceneType : layout.id === cfg.layoutId);
  }
  if (step?.type === 'obs_scene') {
    if (!cfg.sceneName || /[{}]/.test(cfg.sceneName)) return null;
    return Boolean(live.obsScene) && live.obsScene === cfg.sceneName;
  }
  if (step?.type === 'remote_on_screen') {
    const n = /^\s*([1-9])\s*$/.exec(String(cfg.player ?? ''))?.[1];
    if (!n) return null;
    return Number(n) === Number(live.onScreen) && showsWhoIsOn(layoutOnAir(live));
  }
  if (step?.type === 'ticker') {
    // Given back to its times it is neither: they decide.
    if (cfg.tickerOp === 'auto') return null;
    const shown = tickerShown(tickerLayouts(live.layouts, cfg, layoutOnAir(live)), live.ticker);
    return shown === null ? null : cfg.tickerOp === 'hide' ? !shown : shown;
  }
  return null;
}

/** The built-in buttons that turn something on, by what says it is. */
const BUILTIN_ON = {
  spotify_play_pause: (live) => live.playing,
  alert_pause: (live) => live.alertsPaused,
  speech_pause: (live) => live.speechPaused,
  speech_toggle: (live) => live.speechOn,
  panic_toggle: (live) => live.panic,
  obs_record_toggle: (live) => live.recording,
  obs_record_pause: (live) => live.recordingPaused,
  droidcam_torch: (live) => live.light,
  timer_toggle: (live) => live.timerRunning,
  countdown_toggle: (live) => live.countdownRunning,
  ticker_toggle: (live) => tickerShown(tickerLayouts(live.layouts, {}, layoutOnAir(live)), live.ticker),
  // While nobody holds it hidden or shown.
  ticker_auto: (live) => { const l = tickerLayouts(live.layouts, {}, layoutOnAir(live)); return Boolean(live.ticker) && l.length > 0 && l.every((x) => !live.ticker.hand?.[x.id]); },
  versus_toggle: (live) => live.versus?.shown,
  bracket_toggle: (live) => Boolean(live.bracket?.shown),
  versus_winner: (live) => Boolean(live.versus?.winnerUp),
};

/**
 * Whether a button's thing is on. An action goes by its own steps, not the
 * ones that depend on something: every layout, scene and player it puts up
 * has to be up, and one that puts up none is never lit.
 */
export function buttonLit(button, actions, live) {
  if (!live || !button) return false;
  if (button.builtin) return Boolean(BUILTIN_ON[button.builtin]?.(live));
  const steps = (actions || []).find((a) => a.id === button.actionId)?.actions || [];
  // Two of a kind in one action (the starting screen, a wait, the game): the last is where it ends.
  const last = new Map();
  for (const s of steps) if (stepIsOn(s, live) !== null) last.set(s.type, s);
  return last.size > 0 && [...last.values()].every((s) => stepIsOn(s, live));
}

/**
 * The number a button is about: { count } for a tally, { clock } for a run
 * timer or a countdown, or null. The ones that could be mistaken for a button
 * of the same name (one more, one fewer, to zero) all show the tally.
 */
export function buttonNumber(button, live) {
  const b = live && button?.builtin ? dockBuiltin(button.builtin) : null;
  if (!b) return null;
  if (b.category === 'deaths') return { count: Number(live.counters?.deaths) || 0 };
  if (b.category === 'counter') return live.counters && b.counter in live.counters ? { count: Number(live.counters[b.counter]) || 0 } : null;
  // Each side's own points, on the buttons that change them.
  if (b.category === 'versus') { const side = /^(one|two)_/.exec(b.op)?.[1]; return side && live.versus ? { count: Number(live.versus.score?.[side === 'one' ? 0 : 1]) || 0 } : null; }
  if (b.category === 'timer') return { clock: 'timer' };
  if (b.category === 'countdown') return { clock: 'countdown' };
  if (b.id === 'question_next') return { count: Number(live.questionsWaiting) || 0 };
  // Only while there are some: nothing held is the usual, and a nought there says nothing.
  if (b.id === 'alert_pause' && live.alertsHeld) return { count: live.alertsHeld };
  return null;
}
