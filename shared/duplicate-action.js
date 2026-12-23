/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A copy of an action, to change and save as another.
 *
 * The action, its trigger and every step in it, however deep, get ids of
 * their own: a Later step that is waiting is found by the action's id and the
 * step's (engine/later.js), and the editor tells steps apart by theirs.
 */

const newId = () => Math.random().toString(36).slice(2, 11);

const freshSteps = (steps) => (Array.isArray(steps) ? steps.map((step) => ({
  ...step,
  id: newId(),
  ...(step.thenActions ? { thenActions: freshSteps(step.thenActions) } : {}),
  ...(step.elseActions ? { elseActions: freshSteps(step.elseActions) } : {}),
})) : []);

/** The first of "Hola (copy)", "Hola (copy) 2", "Hola (copy) 3"… that no action has. */
export function copyName(name, taken = [], pattern = '{name} (copy)') {
  const base = pattern.replace('{name}', () => String(name || '').trim());
  const have = new Set(taken);
  if (!have.has(base)) return base;
  let n = 2;
  while (have.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

export function duplicateAction(action, name) {
  const copy = structuredClone(action);
  return {
    ...copy,
    id: newId(),
    name,
    ...(copy.trigger ? { trigger: { ...copy.trigger, id: newId() } } : {}),
    actions: freshSteps(copy.actions),
  };
}
