/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Deck buttons that are pressed twice: the first tap asks, the second does it.
 *
 * Any button can be set to it, or not, on the Dock Actions screen. One nobody
 * has said anything about asks only when what it does cannot be taken back:
 * a count or a clock to zero, the stream ended, everybody sent off in a raid.
 */
import { dockBuiltin } from './dock-builtins.js';

/** How long the first tap waits for the second. */
export const TAP_AGAIN_MS = 3000;

const ends = (step) => step?.type === 'obs_stop_stream' || (step?.type === 'twitch_start_raid' && step.config?.raidOp !== 'cancel');
/** In any of the steps, the ones inside them, or an action they run. */
const anyEnds = (steps, actions, seen) => (steps || []).some((s) => {
  if (ends(s) || anyEnds(s?.thenActions, actions, seen) || anyEnds(s?.elseActions, actions, seen)) return true;
  const id = s?.type === 'trigger_action' ? s.config?.actionId : '';
  if (!id || seen.has(id)) return false;
  seen.add(id);
  return anyEnds(actions.find((a) => a.id === id)?.actions, actions, seen);
});

/** Whether a button asks when it has not been set either way. */
export function asksByItself(button, actions = []) {
  if (button?.builtin) return dockBuiltin(button.builtin)?.op === 'reset';
  return anyEnds(actions.find((a) => a.id === button?.actionId)?.actions, actions, new Set([button?.actionId]));
}

/** Whether a button waits for a second tap. */
export const asksTwice = (button, actions) => (typeof button?.confirm === 'boolean' ? button.confirm : asksByItself(button, actions));
