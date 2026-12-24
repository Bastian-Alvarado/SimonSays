/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A deck button's special inputs: something else on a quick double tap, on a
 * triple one, and on holding it down, besides what a tap does. Each is an
 * action or a built-in button of its own, kept on the button as
 *
 *   more: { double, triple, hold }   each { actionId, builtin, confirm? }
 *
 * A tap on a button with nothing on two or three taps runs at once, as ever.
 * With one, it waits MULTI_MS to see whether another tap is coming.
 */

/** The special ones, in the order they are shown. The tap itself is the button's own actionId or builtin. */
export const DOCK_INPUTS = ['double', 'triple', 'hold'];
/** How long after a tap another still belongs to it. */
export const MULTI_MS = 320;
/** How long a finger stays down before it is a hold. */
export const HOLD_MS = 500;
/** How far a finger may drift and still be holding, in pixels. */
export const HOLD_DRIFT = 12;

/** What an input runs: the button itself for a tap, or what is set for the rest; null for nothing. */
export const inputOf = (button, kind = 'tap') => (kind === 'tap' ? button : button?.more?.[kind] || null);

/** How many quick taps are worth waiting for. */
export const tapsWanted = (button) => (button?.more?.triple ? 3 : button?.more?.double ? 2 : 1);

/** Which input that many quick taps are. Two on a button with only a triple set are a tap. */
export const inputForTaps = (button, taps) => (
  taps >= 3 && button?.more?.triple ? 'triple' : taps >= 2 && button?.more?.double ? 'double' : 'tap'
);

/** What is kept of them: only what `known` says exists, and nothing at all when none is left. */
export function cleanInputs(more, known) {
  const out = {};
  for (const kind of DOCK_INPUTS) {
    const it = more?.[kind];
    if (!it || !known(it)) continue;
    out[kind] = {
      actionId: it.builtin ? '' : String(it.actionId || ''),
      builtin: it.builtin ? String(it.builtin) : '',
      ...(typeof it.confirm === 'boolean' ? { confirm: it.confirm } : {}),
    };
  }
  return Object.keys(out).length ? out : null;
}
