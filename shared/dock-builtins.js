/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Dock buttons that need nothing set up first.
 *
 * A dock button points at an action you built, which is right for anything
 * particular to your stream and absurd for pausing the music: an action whose
 * whole body is one step, made once, named, and pointed at — four screens to
 * arrive at a play button. These are that button, already made.
 *
 * Shared rather than declared on either side, because both ends have to agree
 * about exactly the same list: the server refuses a button naming one it does
 * not have, and the screen offers what the server will accept.
 *
 * `category` is the tint the grid already gives a button, so a built-in one
 * looks like what it drives rather than like a thing apart.
 */

export const DOCK_BUILTINS = [
  {
    id: 'spotify_play_pause',
    category: 'spotify',
    name: 'Play / pause',
    /*
      One button, not two. The thing you press to stop the music is the thing
      you press to start it again, and two cells where one would do makes you
      read them before pressing.
    */
    op: 'toggle',
    icon: '⏯',
  },
  { id: 'spotify_next', category: 'spotify', name: 'Next track', op: 'next', icon: '⏭' },
  { id: 'spotify_previous', category: 'spotify', name: 'Previous track', op: 'previous', icon: '⏮' },
  /*
    Repeatable, unlike everything else here.

    A press that arrives while one is still in flight is normally a double-tap
    rather than a second intent — firing a scene switch twice is messy and easy
    to do on a phone. Volume is the opposite: four presses are four tenths, and
    they arrive faster than a round trip, so swallowing them is the button
    appearing not to work. Measured before this: four quick presses moved the
    volume by one step and two of the four never left the page.
  */
  { id: 'spotify_volume_up', category: 'spotify', name: 'Volume up', op: 'volume_up', icon: '🔊', repeatable: true },
  { id: 'spotify_volume_down', category: 'spotify', name: 'Volume down', op: 'volume_down', icon: '🔉', repeatable: true },
  { id: 'spotify_shuffle', category: 'spotify', name: 'Shuffle', op: 'shuffle', icon: '🔀' },
  {
    id: 'spotify_repeat',
    category: 'spotify',
    /*
      Cycles rather than toggles — off, the whole context, the one track — so
      it is named for what it is rather than for a state it does not hold.
    */
    name: 'Repeat',
    op: 'repeat',
    icon: '🔁',
  },
  /*
    The stream plan, moved from the deck the same way the Plan steps move it
    from chat — one activity forward, marking the current one done, or one
    back, undoing that. Not repeatable: a double-tap here would skip an
    activity, and there is no volume-style reason to want two.
  */
  { id: 'plan_next', category: 'plan', name: 'Complete current', op: 'next', icon: '✅' },
  { id: 'plan_back', category: 'plan', name: 'Go back', op: 'back', icon: '↩️' },
  /*
    The run timer. Start and pause are one button, as play and pause are:
    the thing you press to stop it is the thing you press to carry on. Finish
    and its undo are apart from it on purpose, so ending a run is never the
    same tap as pausing one. None repeat — a double-tap on Finish is not two
    finishes.
  */
  { id: 'timer_toggle', category: 'timer', name: 'Start / pause', op: 'toggle', icon: '⏱' },
  { id: 'timer_finish', category: 'timer', name: 'Finish', op: 'finish', icon: '🏁' },
  { id: 'timer_undo', category: 'timer', name: 'Undo finish', op: 'undoFinish', icon: '↩️' },
  { id: 'timer_reset', category: 'timer', name: 'Reset', op: 'reset', icon: '⟲' },
  /*
    The countdown, the same way: start and pause as one button, a minute on
    and a minute off, and back to its full time. The minutes repeat — three
    presses are three minutes — and the rest do not. Starting one saved
    countdown in particular is an action with a Countdown step, put on the
    deck like any other.
  */
  { id: 'countdown_toggle', category: 'countdown', name: 'Start / pause', op: 'toggle', icon: '⏳' },
  { id: 'countdown_more', category: 'countdown', name: '+1 minute', op: 'add', amount: '1:00', icon: '➕', repeatable: true },
  { id: 'countdown_less', category: 'countdown', name: '−1 minute', op: 'add', amount: '-1:00', icon: '➖', repeatable: true },
  { id: 'countdown_reset', category: 'countdown', name: 'Reset', op: 'reset', icon: '⟲' },
  /*
    The deaths count, for the button under your hand when it happens. One
    more and one fewer repeat — three deaths in a row are three presses — and
    back to none is apart from them, so it is never the tap you meant as +1.
  */
  { id: 'deaths_add', category: 'deaths', name: 'Death +1', op: 'add', icon: '💀', repeatable: true },
  { id: 'deaths_subtract', category: 'deaths', name: 'Death −1', op: 'subtract', icon: '➖', repeatable: true },
  { id: 'deaths_reset', category: 'deaths', name: 'Deaths to zero', op: 'reset', icon: '⟲' },
  /*
    YouTube's category, flipped between the two a stream actually moves
    between: whichever of them it is not in, and from anything else Gaming.
    Not repeatable — a double-tap would flip it straight back.
  */
  { id: 'youtube_category_toggle', category: 'youtube', name: 'Gaming / People & Blogs', op: 'toggle_category', icon: '🎮', categories: ['20', '22'] },
  /*
    The pixel avatar's faces, on every avatar on screen for a few seconds —
    what the "Avatar: show a face" step does, without an action around it.
    Back to normal takes a face off early. Not repeatable: a second press
    would only start the same face again.
  */
  { id: 'avatar_happy', category: 'avatar', name: 'Happy', op: 'happy', icon: '😊' },
  { id: 'avatar_surprised', category: 'avatar', name: 'Surprised', op: 'surprised', icon: '😮' },
  { id: 'avatar_startled', category: 'avatar', name: 'Startled', op: 'startled', icon: '❗' },
  { id: 'avatar_wink', category: 'avatar', name: 'Wink', op: 'wink', icon: '😜' },
  { id: 'avatar_sad', category: 'avatar', name: 'Sad', op: 'sad', icon: '😢' },
  { id: 'avatar_angry', category: 'avatar', name: 'Angry', op: 'angry', icon: '😠' },
  { id: 'avatar_star_eyes', category: 'avatar', name: 'Star eyes', op: 'star-eyes', icon: '🤩' },
  { id: 'avatar_heart_eyes', category: 'avatar', name: 'Heart eyes', op: 'heart-eyes', icon: '😍' },
  { id: 'avatar_dizzy', category: 'avatar', name: 'Dizzy', op: 'dizzy', icon: '😵' },
  { id: 'avatar_sleepy', category: 'avatar', name: 'Sleepy', op: 'sleepy', icon: '😴' },
  { id: 'avatar_deep_sleep', category: 'avatar', name: 'Fast asleep', op: 'deep-sleep', icon: '💤' },
  { id: 'avatar_normal', category: 'avatar', name: 'Back to normal', op: 'none', icon: '🙂' },
  // Something it does once, start to end, where its outfit has been drawn doing it.
  { id: 'avatar_drink', category: 'avatar', name: 'Drink water', op: 'drink', icon: '🥤' },
  // Whatever viewers dressed it in comes off.
  { id: 'avatar_undress', category: 'avatar', name: 'Own outfit back', op: 'undress', icon: '👕' },
  /*
    Twitch, live: a clip of the last half minute (its link to chat, as the
    Twitch screen says), and a marker to find this moment in the VOD. Both
    need the stream live, and say so when it is not.
  */
  { id: 'twitch_clip', category: 'twitch', name: 'Clip it', op: 'clip', icon: '🎬' },
  { id: 'twitch_marker', category: 'twitch', name: 'Stream marker', op: 'marker', icon: '📍' },
  // The next ads five minutes later. Twitch lets this be done only a few times.
  { id: 'twitch_ads_snooze', category: 'twitch', name: 'Snooze ads', op: 'ads_snooze', icon: '📺' },
  /*
    The question queue: the one on screen is answered and the next approved
    one goes up. Says so when nothing approved is left.
  */
  { id: 'question_next', category: 'questions', name: 'Next question', op: 'next', icon: '❓' },
  // One of the quotes (engine/quotes.js), any of them, on the overlays; a second press shows another.
  { id: 'quote_show', category: 'quotes', name: 'Show a quote', op: 'show', icon: '💬' },
  // The omnibar of the layout on stream (engine/ticker.js): off the screen, and back.
  { id: 'ticker_toggle', category: 'ticker', name: 'Omnibar on / off', op: 'toggle', icon: '📰' },
  // Hidden or shown by hand it stays so: this gives it back to the breaks its layout sets.
  { id: 'ticker_auto', category: 'ticker', name: 'Omnibar by itself', op: 'auto', icon: '⏲️' },
  // The match on the Versus screen (engine/versus.js). Nothing here asks twice: every one can be undone.
  { id: 'versus_one_add', category: 'versus', name: 'Left +1', op: 'one_add', icon: '🟥', repeatable: true },
  { id: 'versus_two_add', category: 'versus', name: 'Right +1', op: 'two_add', icon: '🟦', repeatable: true },
  { id: 'versus_one_subtract', category: 'versus', name: 'Left −1', op: 'one_subtract', icon: '➖', repeatable: true },
  { id: 'versus_two_subtract', category: 'versus', name: 'Right −1', op: 'two_subtract', icon: '➖', repeatable: true },
  { id: 'versus_undo', category: 'versus', name: 'Undo', op: 'undo', icon: '↩️' },
  { id: 'versus_swap', category: 'versus', name: 'Swap sides', op: 'swap', icon: '🔁' },
  { id: 'versus_rematch', category: 'versus', name: 'Rematch', op: 'rematch', icon: '⚔️' },
  { id: 'versus_winner', category: 'versus', name: 'Winner screen', op: 'winner_toggle', icon: '🏆' },
  { id: 'versus_toggle', category: 'versus', name: 'Scoreboard on / off', op: 'toggle', icon: '🆚' },
  // The tournament on the Tournament screen (engine/bracket.js), its matches played on the versus.
  { id: 'bracket_next', category: 'bracket', name: 'Next match', op: 'next', icon: '⏭️' },
  { id: 'bracket_toggle', category: 'bracket', name: 'Bracket on / off', op: 'toggle', icon: '📊' },
  /*
    Alerts: the one on screen ended now, and new ones held until pressed
    again (engine/alert-gate.js). Skip says so when nothing is showing. Pause
    and resume are one button, as play and pause are. Neither repeats — a
    double-tap on Skip would take the next alert too.
  */
  { id: 'alert_skip', category: 'alerts', name: 'Skip alert', op: 'skip', icon: '⏭' },
  { id: 'alert_pause', category: 'alerts', name: 'Pause / resume alerts', op: 'toggle', icon: '⏸' },
  /*
    Text-to-speech (engine/speech.js): the message being read stopped and the
    next one read, everything stopped, held and gone on with, or all reading
    aloud off and on.
  */
  { id: 'speech_skip', category: 'speech', name: 'Stop this message', op: 'skip', icon: '🤐' },
  { id: 'speech_clear', category: 'speech', name: 'Stop them all', op: 'clear', icon: '🔇' },
  { id: 'speech_pause', category: 'speech', name: 'Pause / resume reading', op: 'pause_toggle', icon: '⏯️' },
  { id: 'speech_toggle', category: 'speech', name: 'Text-to-speech on / off', op: 'toggle', icon: '🗣️' },
  // When chat is attacked: everything set on the Chat protection screen at once, and pressed again, put back (engine/panic.js).
  { id: 'panic_toggle', category: 'panic', name: 'Panic button', op: 'toggle', icon: '🚨' },
  /*
    OBS's recording: started and stopped, or held and gone on with, one button
    each. The stream has none ready made: starting or ending it by a tap meant
    for the button beside it is not a small mistake. An action with the step
    can still be put here.
  */
  { id: 'obs_record_toggle', category: 'obs', name: 'Start / stop recording', op: 'toggle', icon: '⏺️' },
  { id: 'obs_record_pause', category: 'obs', name: 'Pause / resume recording', op: 'pause_toggle', icon: '⏸' },
  /*
    DroidCam, the phone used as a camera: what its own remote page offers,
    without a one-step action around each. The light and the mic are one
    button each, on and off, as the phone toggles them. Zoom and brightness
    repeat — three presses are three steps, and they add up rather than
    reading the lens mid-way (platforms/droidcam.js). Back to 1x, focus,
    the exposure lock and switching cameras do not: a double-tap would undo
    a lock or skip past the camera you wanted. Each says so when the phone
    does not answer.
  */
  { id: 'droidcam_torch', category: 'droidcam', name: 'Light on / off', op: 'torch', icon: '🔦' },
  { id: 'droidcam_autofocus', category: 'droidcam', name: 'Focus', op: 'autofocus', icon: '🎯' },
  { id: 'droidcam_zoom_in', category: 'droidcam', name: 'Zoom in', op: 'zoom_in', icon: '🔍', repeatable: true },
  { id: 'droidcam_zoom_out', category: 'droidcam', name: 'Zoom out', op: 'zoom_out', icon: '🔎', repeatable: true },
  { id: 'droidcam_zoom_reset', category: 'droidcam', name: 'Zoom 1x', op: 'zoom_reset', icon: '⟲' },
  { id: 'droidcam_brighter', category: 'droidcam', name: 'Brighter', op: 'exposure_up', icon: '☀️', repeatable: true },
  { id: 'droidcam_darker', category: 'droidcam', name: 'Darker', op: 'exposure_down', icon: '🌙', repeatable: true },
  { id: 'droidcam_exposure_lock', category: 'droidcam', name: 'Lock exposure', op: 'exposure_lock', icon: '🔒' },
  { id: 'droidcam_switch', category: 'droidcam', name: 'Switch camera', op: 'camera_next', icon: '🔄' },
  { id: 'droidcam_mic', category: 'droidcam', name: 'Mic on / off', op: 'mic', icon: '🎙️' },
];

/** How long a face from the dock stays on, in seconds. */
export const DOCK_FACE_SECONDS = 5;

/** The one with this id, or nothing. */
/*
  Something a pixel avatar from the Pixel avatars tab does, as a button of
  its own: avatar_do:<its name>. Made rather than listed — the tab's avatars
  are not known here — and played on every avatar on screen that does it.
*/
export const PIXEL_ACTION_BUILTIN = 'avatar_do:';
export const pixelActionBuiltinId = (name) => `${PIXEL_ACTION_BUILTIN}${name}`;
function pixelActionBuiltin(id) {
  const name = String(id).slice(PIXEL_ACTION_BUILTIN.length);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) return null;
  const words = name.replace(/-/g, ' ');
  return { id, category: 'avatar', name: words.charAt(0).toUpperCase() + words.slice(1), op: name, icon: '✨', pixel: true, repeatable: false };
}

/*
  A button for one of the streamer's own counters (engine/counters.js):
  counter:<its id>:add, subtract or reset. Made rather than listed, as the
  pixel avatars' are; deaths has its own above.
*/
export const COUNTER_BUILTIN = 'counter:';
export const COUNTER_BUILTIN_OPS = [
  { op: 'add', icon: '➕', suffix: ' +1' },
  { op: 'subtract', icon: '➖', suffix: ' −1' },
  { op: 'reset', icon: '⟲', suffix: ' → 0' },
];
export const counterBuiltinId = (counter, op) => (counter === 'deaths' ? `deaths_${op}` : `${COUNTER_BUILTIN}${counter}:${op}`);
function counterBuiltin(id) {
  const [, counter, op] = /^counter:([a-z0-9][a-z0-9-]*):([a-z]+)$/.exec(id) || [];
  const kind = COUNTER_BUILTIN_OPS.find((k) => k.op === op);
  if (!kind) return null;
  const words = counter.replace(/-/g, ' ');
  return { id, category: 'counter', counter, op, name: `${words.charAt(0).toUpperCase()}${words.slice(1)}${kind.suffix}`, icon: kind.icon, repeatable: op !== 'reset' };
}

export const dockBuiltin = (id) => {
  const known = DOCK_BUILTINS.find((b) => b.id === id);
  if (known) return known;
  const made = String(id ?? '');
  return made.startsWith(PIXEL_ACTION_BUILTIN) ? pixelActionBuiltin(made) : made.startsWith(COUNTER_BUILTIN) ? counterBuiltin(made) : null;
};

/** Ids only, for the validator that has to refuse everything else. */
export const DOCK_BUILTIN_IDS = DOCK_BUILTINS.map((b) => b.id);
