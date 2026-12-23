/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * A channel point reward as SimonSays keeps it, in fewer and plainer fields
 * than Twitch's, and as Twitch wants it told. Used by
 * server/engine/twitch-rewards.js and the editor on the Twitch screen.
 */

/** Twitch's own limits. */
export const TITLE_MAX = 45;
export const PROMPT_MAX = 200;
export const REWARDS_MAX = 50;

export const NEW_REWARD = { title: '', cost: 500, prompt: '', color: '#9147FF', enabled: true, input: false, skipQueue: false, perStream: 0, perUser: 0, cooldown: 0 };

const between = (v, low, high, was) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : was; };

/** What was typed, kept within what Twitch takes. A limit of 0 is none. */
export function cleanReward(r = {}, before = NEW_REWARD) {
  const flag = (key) => (typeof r[key] === 'boolean' ? r[key] : before[key]);
  return {
    title: String(r.title ?? before.title).replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX),
    cost: between(r.cost, 1, 1_000_000_000, before.cost),
    prompt: String(r.prompt ?? before.prompt).trim().slice(0, PROMPT_MAX),
    color: /^#[0-9a-f]{6}$/i.test(r.color ?? '') ? r.color.toUpperCase() : before.color,
    enabled: flag('enabled'),
    input: flag('input'),
    skipQueue: flag('skipQueue'),
    perStream: between(r.perStream, 0, 1_000_000, before.perStream),
    perUser: between(r.perUser, 0, 1_000_000, before.perUser),
    cooldown: between(r.cooldown, 0, 604_800, before.cooldown),
  };
}

/** From Twitch's answer. `ours` is whether this app made it, and so may change it. */
export function fromTwitch(r, ours) {
  const limit = (setting, key) => (setting?.is_enabled ? Number(setting[key]) || 0 : 0);
  return {
    id: String(r.id),
    title: String(r.title ?? ''),
    cost: Number(r.cost) || 0,
    prompt: String(r.prompt ?? ''),
    color: /^#[0-9a-f]{6}$/i.test(r.background_color ?? '') ? r.background_color.toUpperCase() : '#9147FF',
    enabled: r.is_enabled !== false,
    paused: r.is_paused === true,
    input: r.is_user_input_required === true,
    skipQueue: r.should_redemptions_skip_request_queue === true,
    perStream: limit(r.max_per_stream_setting, 'max_per_stream'),
    perUser: limit(r.max_per_user_per_stream_setting, 'max_per_user_per_stream'),
    cooldown: limit(r.global_cooldown_setting, 'global_cooldown_seconds'),
    image: String(r.image?.url_2x || r.default_image?.url_2x || ''),
    ours: Boolean(ours),
  };
}

/** To Twitch, whole: a limit left out is one it would switch off. */
export function toTwitch(r) {
  return {
    title: r.title,
    cost: r.cost,
    prompt: r.prompt,
    background_color: r.color,
    is_enabled: r.enabled,
    is_user_input_required: r.input,
    should_redemptions_skip_request_queue: r.skipQueue,
    is_max_per_stream_enabled: r.perStream > 0,
    ...(r.perStream > 0 ? { max_per_stream: r.perStream } : {}),
    is_max_per_user_per_stream_enabled: r.perUser > 0,
    ...(r.perUser > 0 ? { max_per_user_per_stream: r.perUser } : {}),
    is_global_cooldown_enabled: r.cooldown > 0,
    ...(r.cooldown > 0 ? { global_cooldown_seconds: r.cooldown } : {}),
  };
}
