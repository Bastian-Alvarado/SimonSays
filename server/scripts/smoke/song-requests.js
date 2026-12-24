/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: song requests (server/engine/song-requests.js) and finding the
 * song somebody means (shared/song-match.js), against answers Spotify really
 * gave, kept in fixtures-spotify-search.json.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import { EVENTS, SCRIPT_URL, assert, bus, chat, doubles, engine, fs, said, settle, spotifyOps, test } from './harness.js';

const songs = await import('../../engine/song-requests.js');
const leveling = await import('../../leveling/index.js');
const { collection } = await import('../../core/store.js');
const { BACKED_UP, EXCLUDED } = await import('../../engine/backup.js').then((m) => ({ BACKED_UP: (m.MANIFEST || []).map((x) => x.name), EXCLUDED: m.EXCLUDED }));
const { pickSong, plain, songScore, withoutChatter } = await import('../../../shared/song-match.js');
const { runSteps } = await import('../../engine/steps.js');
const { SONG_REPLIES } = await import('../../../shared/song-replies.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8').split('\r\n').join('\n');
const { OVERLAY_VARS } = await import('../../../shared/overlay-vars.js');

// ------------------------------------------------------------ finding it

const answers = JSON.parse(fs.readFileSync(new URL('./smoke/fixtures-spotify-search.json', SCRIPT_URL), 'utf8'));
const track = ([name, artist, popularity]) => ({ uri: `spotify:track:${name}`, name, popularity, artists: artist.split(', ').map((n) => ({ name: n })) });

test('a song is found by its name alone, or with its artist before or after it', () => {
  assert.ok(answers.length >= 10);
  for (const a of answers) {
    const got = pickSong(a.ten.map(track), a.q);
    assert.ok(plain(got.name).startsWith(plain(a.want[0])) && got.artists.some((x) => plain(x.name).includes(plain(a.want[1]))), `"${a.q}" gave ${got.name} by ${got.artists[0].name}`);
  }
  const wrongBefore = answers.filter((a) => plain(a.one) !== plain(a.want[0]));
  assert.ok(wrongBefore.length >= 5, 'the answers kept are not the ones that used to go wrong');
});

test('another version only when it is asked for, and slips and other words are forgiven', () => {
  const creep = [['Creep - Acoustic', 'Radiohead', 80], ['Creep', 'Radiohead', 78]].map(track);
  assert.equal(pickSong(creep, 'radiohead creep').name, 'Creep');
  assert.equal(pickSong(creep, 'creep acoustic radiohead').name, 'Creep - Acoustic');
  const mega = [['Undertale', 'Toby Fox', 60], ['MEGALOVANIA', 'Toby Fox', 50]].map(track);
  assert.equal(pickSong(mega, 'megalovnia toby fox').name, 'MEGALOVANIA');
  assert.equal(pickSong([['Lemon', 'Kenshi Yonezu', 70], ['Other', 'Nobody', 90]].map(track), '米津玄師').name, 'Lemon', 'nothing has the words typed: Spotify knows better');
  assert.equal(pickSong([], 'x'), null);
  assert.equal(withoutChatter('La canción Numb de Linkin Park (official video)'), 'numb de linkin park');
  assert.ok(songScore(track(['Numb', 'Linkin Park', 80]), 'numb de linkin park') > 5);
});

// ------------------------------------------------------------ the list

const before = songs.getSongSettings();
const list = () => collection('song_requests').get().list;
const played = () => collection('song_requests').get().played;
const reset = (settings = {}) => { collection('song_requests').set({ list: [], played: [] }); collection('song_request_settings').set(songs.cleanSongSettings({ ...before, ...settings })); };
const song = (id, over = {}) => ({ id, uri: `spotify:track:${id}`, name: `Song ${id}`, artist: `Artist ${id}`, artists: [{ id: `art-${id}`, name: `Artist ${id}` }], durationMs: 200_000, explicit: false, url: '', ...over });
const library = {
  long: song('long', { name: 'Long one', durationMs: 725_000 }),
  rude: song('rude', { name: 'Rude one', explicit: true }),
};
doubles.findSong = (text) => {
  if (text === 'nothing') throw Object.assign(new Error('no'), { code: 'song_not_found' });
  if (text.startsWith('https://youtu')) throw Object.assign(new Error('no'), { code: 'song_link' });
  return library[text] || song(text);
};
const handed = [];
let refusing = false;
doubles.addSong = (uri) => { if (refusing === true || uri.endsWith(`:${refusing}`)) throw new Error('no device'); handed.push(uri.split(':').pop()); };
const plays = async (id, over = {}) => { bus.emit(EVENTS.STATUS, { platform: 'spotify', status: 'connected', track: { ...song(id), isPlaying: true, ...over } }); await settle(); };
const ana = { id: '7711', name: 'Ana', platform: 'twitch' };
const beto = { id: '7712', name: 'Beto', platform: 'twitch' };
const why = async (text, who = ana, opts) => { try { await songs.request(text, who, opts); return 'taken'; } catch (err) { return err.why || err.message; } };
const shape = () => list().map((r) => `${r.trackId}:${r.dropped ? 'dropped' : r.status}`);

reset();
const first = await songs.request('a', ana);
const second = await songs.request('b', beto);
await songs.request('c', ana);
const waiting = shape();
const handedAtFirst = [...handed];
await songs.control({ op: 'first', id: list()[2].id });
const moved = shape();
await plays('a');
const started = shape();
const handedThen = [...handed];
const nowAsker = songs.askerOf(song('a'));
await songs.control({ op: 'remove', id: list().find((r) => r.trackId === 'c').id });
const taken = shape();
spotifyOps.length = 0;
await plays('c');
const skipped = { list: shape(), ops: spotifyOps.map((o) => (typeof o === 'string' ? o : o[0] ?? o.op)), handed: [...handed] };
await plays('b');
await plays('theirs');
const finished = { list: shape(), played: played().map((r) => r.trackId) };

test('Spotify is given one request at a time, and the rest can still be moved', () => {
  assert.deepEqual([first.position, second.position], [1, 2]);
  assert.deepEqual(waiting, ['a:next', 'b:waiting', 'c:waiting']);
  assert.deepEqual(handedAtFirst, ['a']);
  assert.deepEqual(moved, ['a:next', 'c:waiting', 'b:waiting']);
  assert.deepEqual(started, ['a:playing', 'c:next', 'b:waiting']);
  assert.deepEqual(handedThen, ['a', 'c']);
  assert.equal(nowAsker, 'Ana');
});

test('one taken off after Spotify has it is skipped as it starts, with the next already in', () => {
  assert.deepEqual(taken, ['a:playing', 'c:dropped', 'b:waiting']);
  assert.deepEqual(skipped.list, ['b:next']);
  assert.deepEqual(skipped.handed, ['a', 'c', 'b']);
  assert.equal(skipped.ops.filter((o) => o === 'next').length, 1, JSON.stringify(skipped.ops));
  assert.deepEqual(finished, { list: [], played: ['b', 'a'] });
});

reset({ maxMinutes: 10, perPerson: 2 });
const limits = { long: await why('long'), longMod: await why('long', beto, { free: true }) };
reset({ maxMinutes: 10, perPerson: 2, explicit: false });
Object.assign(limits, { rude: await why('rude'), nothing: await why('nothing'), empty: await why('  '), link: await why('https://youtu.be/x'), one: await why('a'), again: await why('a', beto), two: await why('b'), three: await why('c'), other: await why('c', beto) });
await songs.control({ op: 'settings', settings: { open: false } });
Object.assign(limits, { closed: await why('d', beto), closedMod: await why('d', beto, { free: true }) });
test('too long, explicit, repeated, over their limit or closed: each is told apart, and moderators are not held to them', () => {
  assert.deepEqual(limits, {
    long: 'too_long', longMod: 'taken', rude: 'explicit', nothing: 'not_found', empty: 'empty', link: 'link', one: 'taken', again: 'repeated', two: 'taken', three: 'limit', other: 'taken', closed: 'closed', closedMod: 'taken',
  });
  assert.equal(songs.whyNot({ why: 'too_long', song: 'Long one', ms: 725_000, max: 10 }), 'Long one dura 12:05 y el máximo es de 10 min.');
});

reset({ perPerson: 1 });
const atOnce = await Promise.all([why('a'), why('b')]);
test('two asked for at the same moment still count as two', () => assert.deepEqual(atOnce.sort(), ['limit', 'taken']));

reset();
refusing = true;
const down = { why: await why('a'), list: shape() };
refusing = false;
await songs.request('a', ana);
await songs.request('b', ana);
refusing = true;
await plays('a');
const kept = shape();
refusing = false;
const taker = await why('c');
const caughtUp = shape();
test('when Spotify does not take a song it is not left on the list, and one already there is tried again', () => {
  assert.deepEqual(down, { why: 'failed', list: [] });
  assert.deepEqual(kept, ['a:playing', 'b:waiting']);
  assert.equal(taker, 'taken');
  assert.deepEqual(caughtUp, ['a:playing', 'b:next', 'c:waiting']);
});

// One song Spotify will never have, with others behind it.
reset();
await songs.request('a', ana);
await songs.request('b', ana);
await songs.request('c', beto);
refusing = 'b';
await plays('a');
const tried = [];
for (let i = 0; i < 3; i += 1) { tried.push(shape().join(' ')); await songs.request('d', beto).catch(() => {}); await songs.control({ op: 'remove', id: list().find((r) => r.trackId === 'd')?.id }).catch(() => {}); }
const goneOn = shape();
refusing = false;
test('a song Spotify keeps refusing stops holding up the ones behind it', () => {
  assert.ok(tried[0].includes('b:waiting') && tried[0].includes('c:waiting'), tried[0]);
  assert.ok(goneOn.includes('c:next') && !goneOn.some((s) => s.startsWith('b:')), goneOn.join(' '));
});

// Gone from Spotify's queue: seen twice before it is believed.
reset();
await songs.request('a', ana);
await songs.request('b', ana);
const reading = async (seconds, tracks) => { doubles.spotifyQueue = { at: Date.now() + seconds * 1000, playing: true, tracks }; await plays('theirs'); await plays('theirs'); };
await reading(20, [song('a')]);
await reading(50, []);
const once = shape();
await reading(80, []);
const twice = shape();
doubles.spotifyQueue = null;
test('one that vanished from Spotify’s queue does not hold up the rest', () => {
  assert.deepEqual(once, ['a:next', 'b:waiting']);
  assert.deepEqual(twice, ['b:next']);
});

reset();
await songs.request('a', ana);
await songs.request('b', ana);
await songs.request('b2', beto);
await songs.control({ op: 'block', id: list()[1].id, what: 'artist' });
await songs.control({ op: 'block', id: list()[0].id, what: 'song' });
const afterDropped = (await songs.request('z', beto)).position;
await songs.control({ op: 'remove', id: list().find((r) => r.trackId === 'z').id });
const blocked = { list: shape(), song: await why('a', ana, { free: true }), artist: await why('b') };
await songs.control({ op: 'unblock', ...songs.getSongSettings().blocked.find((b) => b.kind === 'artist') });
blocked.after = await why('b');
bus.emit('stream:ended', {});
await settle();
blocked.ended = shape();
test('a blocked song or artist goes from the list and cannot be asked for, by anybody', () => {
  assert.deepEqual(blocked, { list: ['a:dropped', 'b2:waiting'], song: 'blocked', artist: 'blocked', after: 'taken', ended: ['a:dropped'] });
});

// Skipping what is playing: once, and never what came after it.
reset();
await songs.request('a', ana);
await songs.request('b', ana);
await songs.request('b3', ana);
await plays('a');
doubles.nowPlaying = song('a');
const onAir = list()[0].id;
spotifyOps.length = 0;
await songs.control({ op: 'remove', id: onAir });
await songs.control({ op: 'remove', id: onAir });
const skipsOnce = spotifyOps.length;
await plays('b');
await songs.control({ op: 'remove', id: onAir });
doubles.nowPlaying = song('b3');
await songs.control({ op: 'remove', id: list().find((r) => r.trackId === 'b').id });
const skipsAfter = spotifyOps.length;
// Blocked with Spotify refusing the skip: the ones to come go all the same.
library.b4 = song('b4', { artists: song('b').artists });
await songs.request('b4', beto);
doubles.nowPlaying = song('b');
doubles.controlFails = true;
await songs.control({ op: 'block', id: list().find((r) => r.trackId === 'b').id, what: 'artist' });
doubles.controlFails = false;
const blockedAnyway = { list: shape(), blocked: songs.getSongSettings().blocked.length };
doubles.nowPlaying = null;
test('a skip pressed twice, or as the song ends, does not take the one after it', () => {
  assert.equal(skipsOnce, 1);
  assert.equal(skipsAfter, 1);
});
test('a block takes the ones to come off even when Spotify will not skip the one playing', () => {
  assert.deepEqual(blockedAnyway, { list: ['b:playing', 'b3:next'], blocked: 1 });
  assert.equal(afterDropped, 2, 'one that will be skipped was counted in the place told');
});

// A reading as long as Spotify ever gives proves nothing about a song further down.
reset();
await songs.request('a', ana);
for (const s of [20, 50, 80]) { doubles.spotifyQueue = { at: Date.now() + s * 1000, playing: true, full: true, tracks: [] }; await plays('theirs'); }
doubles.spotifyQueue = null;
const deep = shape();
test('a request below what Spotify tells of its queue is not taken for lost', () => assert.deepEqual(deep, ['a:next']));

test('the dock shows the songs in a tab of their own', () => {
  const app = fs.readFileSync(new URL('../../web/App.tsx', SCRIPT_URL), 'utf8');
  assert.ok(app.includes("panel === 'songs'") && app.includes("{dockPanelBody('songs')}") && app.includes("case 'songs': return <SongList compact"));
});

// ------------------------------------------------------------ people, and chat

reset();
await songs.request('a', ana);
const uid = leveling.personFor('twitch', '7711', 'Ana', '');
bus.emit('people:forgotten', { uids: [uid] });
const forgotten = list()[0].by;
test('somebody forgotten is no longer on the list by name', () => assert.deepEqual(forgotten, { name: '', platform: '', uid: '' }));

reset({ chat: { enabled: true, ask: '!cancion', undo: '!quitar', list: '!lista' } });
const told = [];
songs.initSongRequests({ say: { twitch: (text) => { told.push(text); } } });
const flood = async () => { for (let i = 0; i < 4; i += 1) { chat('!cancion nothing', { userId: '7713', user: 'Caro' }); await settle(); } };
let looked = 0;
const later = async (msg, over) => { const real = Date.now; const at = real() + told.length * 3000 + 3000; Date.now = () => at; try { chat(msg, { userId: '7711', user: 'Ana', ...over }); await settle(); } finally { Date.now = real; } };
await later('!cancion a');
await later('!lista');
await later('!quitar');
await later('!cancion');
const findBefore = doubles.findSong;
doubles.findSong = (text) => { looked += 1; return findBefore(text); };
await flood();
doubles.findSong = findBefore;
told.splice(4);
collection('song_request_settings').set(songs.cleanSongSettings({ ...songs.getSongSettings(), chat: { enabled: false } }));
await later('!cancion b');
test('its own words in chat ask, list and take back, and are off until switched on', () => {
  assert.deepEqual(told, [
    '@Ana Song a de Artist a: suena después de esta.',
    '@Ana 1. Song a (Ana)',
    '@Ana quité Song a de la lista.',
    '@Ana escribe la canción después de !cancion: el nombre y el artista, o su enlace de Spotify.',
  ]);
  assert.equal(songs.cleanSongSettings({}).chat.enabled, false);
  assert.equal(looked, 1, 'every line of a flood went to Spotify');
});

// A command that found nothing does not start its wait.
reset();
engine.store.saveCommand({ id: 'cmd-sr2', name: 'Pedir', triggers: ['!pide'], enabled: true, permissions: { anyone: true }, userCooldown: 120 });
engine.store.saveAction({
  id: 'act-sr2', name: 'Pedir', enabled: true,
  trigger: { id: 't-sr2', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-sr2' } },
  actions: [
    { id: 's1', type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: '{input}' } },
    { id: 's2', type: 'twitch_chat', config: { message: '{user}: {spotify.queuedTrack} #{spotify.queuedPosition}' } },
  ],
});
said.length = 0;
const real = Date.now;
chat('!pide nothing', { userId: '7711', user: 'Ana' }); await settle();
Date.now = () => real() + 6000;
chat('!pide a', { userId: '7711', user: 'Ana' }); await settle();
Date.now = () => real() + 12_000;
chat('!pide b', { userId: '7711', user: 'Ana' }); await settle();
Date.now = real;
engine.store.deleteAction('act-sr2');
engine.store.deleteCommand('cmd-sr2');
const cooled = [...said];
test('a request that found nothing can be tried again in a few seconds; one that worked waits as set', () => {
  assert.deepEqual(cooled, ['@Ana no encontré esa canción en Spotify.', 'Ana: Song a #1']);
});

// The streamer's own replies, on the step.
const ownReplies = async (songReplies, lines, more = [{ id: 's2', type: 'twitch_chat', config: { message: '{user}: {spotify.queuedTrack}' } }]) => {
  reset({ perPerson: 1 });
  engine.store.saveCommand({ id: 'cmd-sr3', name: 'Pon', triggers: ['!pon'], enabled: true, permissions: { anyone: true }, userCooldown: 0 });
  engine.store.saveAction({
    id: 'act-sr3', name: 'Pon', enabled: true,
    trigger: { id: 't-sr3', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-sr3' } },
    actions: [{ id: 's1', type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: '{input}', songReplies } }, ...more],
  });
  said.length = 0;
  for (const [user, userId, line] of lines) { chat(line, { user, userId }); await settle(); }
  engine.store.deleteAction('act-sr3');
  engine.store.deleteCommand('cmd-sr3');
  return [...said];
};
const asks = [['Ana', '8811', '!pon a'], ['Beto', '8812', '!pon a'], ['Ana', '8811', '!pon b'], ['Beto', '8812', '!pon nothing'], ['Beto', '8812', '!pon']];
const own = {
  mine: await ownReplies({ repeated: '{user}, {song} de {artist} ya la pidieron OwO', limit: 'solo {max}, {user}', not_found: 'no existe "{song}"' }, asks),
  usual: await ownReplies({ repeated: '  ' }, asks),
  alone: await ownReplies({ repeated: 'uno {user}\ndos {user}' }, asks.slice(0, 2), []),
  aloneUsual: await ownReplies(undefined, asks.slice(0, 2), []),
};
test('a song that could not be added is answered in the streamer’s own words, once, and in the usual ones for the rest', () => {
  assert.deepEqual(own.mine, ['Ana: Song a', 'Beto, Song a de Artist a ya la pidieron OwO', 'solo 1, Ana', 'no existe "nothing"', '@Beto escribe la canción después de !pon: el nombre y el artista, o su enlace de Spotify.']);
  assert.deepEqual(own.usual.slice(1, 3), ['@Beto Song a ya está en la lista.', '@Ana ya tienes una canción en la lista; espera a que suene.'], 'a box of spaces counts as a reply');
  assert.ok(own.alone.length === 1 && ['uno Beto', 'dos Beto'].includes(own.alone[0]), `one of the lines, with no chat step after it: ${JSON.stringify(own.alone)}`);
  assert.deepEqual(own.aloneUsual, [], 'an action with no chat step and no replies of its own began to talk');
});

const stepSays = async (user, extra = {}) => {
  const out = [];
  const ctx = { user, ...extra };
  await runSteps([{ id: 's1', type: 'spotify_control', config: { spotifyOperation: 'queue', spotifyUri: 'x', songReplies: { repeated: 'ya {user}' } } }], ctx, {
    songs: { request: async () => { throw Object.assign(new Error('no'), { why: 'repeated', song: 'X' }); }, whyNot: songs.whyNot, replyVars: songs.replyVars },
    twitch: { say: async (m) => { out.push(`twitch ${m}`); } }, discord: { sendMessage: async (to, m) => { out.push(`${to} ${m}`); } }, youtube: { say: async (m) => { out.push(`youtube ${m}`); } },
  });
  return out;
};
const answeredTo = {
  twitch: await stepSays({ id: '1', name: 'Ana', platform: 'twitch' }),
  youtube: await stepSays({ id: '1', name: 'Ana', platform: 'youtube' }),
  discord: await stepSays({ id: '1', name: 'Ana', platform: 'discord' }, { discordChannelId: '77' }),
  shop: await stepSays({ id: '1', name: 'Ana', platform: 'discord' }),
  obs: await stepSays({ name: 'OBS', platform: 'obs' }),
  train: await stepSays({ name: 'Hype Train', platform: 'twitch' }),
  deck: await stepSays({ name: 'Dock', platform: 'system' }),
};
test('the step answers a viewer where they asked, and nobody when it was not a viewer', () => {
  assert.deepEqual(answeredTo, { twitch: ['twitch ya Ana'], youtube: ['youtube ya Ana'], discord: ['77 ya Ana'], shop: [], obs: [], train: [], deck: [] });
});

test('every reason a song is refused for has its box, named in both languages', () => {
  const thrown = new Set([...read('../engine/song-requests.js').matchAll(/refuse\('([a-z_]+)'/g)].map((m) => m[1]).concat(['not_found', 'link', 'failed']));
  assert.deepEqual(SONG_REPLIES.map((r) => r.why).sort(), [...thrown].sort());
  const words = read('../../web/constants.ts');
  for (const key of ['songReplies', 'songRepliesCount', 'songRepliesHint', 'songRepliesNone', 'songRepliesWhere', ...SONG_REPLIES.map((r) => `songReply_${r.why}`)]) assert.equal((words.match(new RegExp(`^    ${key}: `, 'gm')) || []).length, 2, key);
  for (const r of SONG_REPLIES) for (const [, name] of r.text.matchAll(/\{(\w+)\}/g)) assert.ok(r.vars.includes(name), `${r.why} does not offer {${name}}`);
  assert.ok(read('../../web/components/views/ActionsView.tsx').includes('<SongRepliesFields replies={step.config.songReplies}'));
});

test('the settings are backed up, tonight’s list is not, and who asked can be shown on stream', () => {
  assert.ok(BACKED_UP.includes('song_request_settings') && !BACKED_UP.includes('song_requests'));
  assert.ok([...EXCLUDED].includes('song_requests'));
  assert.equal(OVERLAY_VARS.find((v) => v.name === 'songRequestedBy').get({ spotifyTrack: { requestedBy: 'Ana' } }), 'Ana');
});

doubles.findSong = null;
doubles.addSong = null;
reset(before);
songs.initSongRequests();
