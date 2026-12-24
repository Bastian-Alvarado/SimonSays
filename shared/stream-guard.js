/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The stream guard's settings, and what it can warn of. The server watches
 * (server/engine/stream-guard.js); the docks and the home screen show it.
 */

/** Every warning there is, the ones that lose the stream or your voice first. `group` is the switch it goes with. */
export const GUARD_WARNINGS = [
  { id: 'obs_gone', group: 'connection', bad: true },
  { id: 'cut', group: 'connection', bad: true },
  { id: 'reconnecting', group: 'connection', bad: true },
  { id: 'muted', group: 'mic', bad: true },
  { id: 'silent', group: 'mic', bad: true },
  { id: 'dropped', group: 'connection', bad: false },
  { id: 'lagging', group: 'computer', bad: false },
  { id: 'disk', group: 'disk', bad: false },
];
export const GUARD_GROUPS = ['mic', 'connection', 'computer', 'disk'];

export const DEFAULT_GUARD = {
  mic: true, connection: true, computer: true, disk: true,
  /** The OBS source with your voice; '' for the avatar's microphone, or every one OBS has. */
  micName: '',
  /** Minutes with nothing heard before it says so. */
  silentMinutes: 2,
  /** Free space that is too little to go on recording, in GB. */
  diskGb: 10,
  /** Where no voice is expected, by layout or scene type id: true or false; not named, its name decides. */
  quiet: {},
};

const num = (v, lo, hi, d) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

export function cleanGuard(raw, prev = DEFAULT_GUARD) {
  const g = { ...prev, ...(raw && typeof raw === 'object' ? raw : {}) };
  const out = {};
  for (const k of GUARD_GROUPS) out[k] = typeof g[k] === 'boolean' ? g[k] : DEFAULT_GUARD[k];
  out.micName = typeof g.micName === 'string' ? g.micName.slice(0, 200) : '';
  out.silentMinutes = num(g.silentMinutes, 0.5, 60, DEFAULT_GUARD.silentMinutes);
  out.diskGb = num(g.diskGb, 1, 1000, DEFAULT_GUARD.diskGb);
  out.quiet = {};
  const quiet = g.quiet && typeof g.quiet === 'object' && !Array.isArray(g.quiet) ? g.quiet : {};
  for (const [id, v] of Object.entries(quiet).slice(0, 200)) if (typeof v === 'boolean' && /^[\w-]{1,80}$/.test(id) && id !== '__proto__') out.quiet[id] = v;
  return out;
}

/** A name for a screen nobody talks over: starting, a break, the end. In English or Spanish. */
const QUIET_NAME = /\b(brb|afk|breaks?|starting|start|soon|intro|waiting|offline|ending|end|outro|credits|bye|goodbye|pausa|descanso|volvemos|vuelvo|ya vuelvo|empezando|empezamos|comenzando|inicio|iniciando|pronto|espera|esperando|fin|despedida|adios|creditos|gracias|thanks)\b/;
export const soundsQuiet = (name) => QUIET_NAME.test(String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());

/**
 * Where the stream can be, to say whether a voice is expected there: the scene
 * types when layouts have them, as they hold in every profile; the layout
 * itself for one without a type.
 */
export function guardPlaces(layouts = [], types = [], quiet = {}) {
  const list = Array.isArray(layouts) ? layouts : [];
  const used = (types || []).filter((ty) => list.some((l) => l?.sceneType === ty.id));
  const place = ({ id, name }) => ({ id, name, quiet: quiet?.[id] ?? soundsQuiet(name) });
  return [...used.map(place), ...list.filter((l) => l?.id && !used.some((ty) => ty.id === l.sceneType)).map(place)];
}

/** Whether no voice is expected on this layout. */
export function isQuiet(layout, layouts, types, quiet) {
  if (!layout) return false;
  const places = guardPlaces(layouts, types, quiet);
  return Boolean((places.find((p) => p.id === layout.sceneType) || places.find((p) => p.id === layout.id))?.quiet);
}
