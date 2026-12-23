/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: games with points (shared/points-games.js,
 * server/engine/points-games.js) — the bet, the duel and the heist, that
 * points are never made or lost on the way, and that whoever plays is told.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own. After points-actions.js.
 */

import { SCRIPT_URL, assert, bus, collection, engine, EVENTS, fs, normaliseChat, test } from './harness.js';

const games = await import('../../engine/points-games.js');
const points = await import('../../engine/points.js');
const board = await import('../../engine/community-board.js');
const leveling = await import('../../leveling/index.js');
const { MOMENTS } = await import('../../engine/moments.js');
const { MANIFEST, EXCLUDED, buildBundle } = await import('../../engine/backup.js');
const { BUILTIN_WORDS } = await import('../../../shared/guides.js');
const rules = await import('../../../shared/points-games.js');
const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
const { cleanGames, DEFAULT_GAMES, pointsSaid, winOf, heistChance, comesBack } = rules;

const kept = ['points', 'stream_live', 'commands', 'actions', 'users', 'accounts']
  .map((n) => [n, collection(n)]).filter(([, c]) => c.get()).map(([n, c]) => [n, c, structuredClone(c.get())]);
games.initPointsGames();
const T = games._test;
const realSend = { ...T.send };
const out = [];
T.send.twitch = async (text) => { out.push(['twitch', text]); };
T.send.youtube = async (text) => { out.push(['youtube', text]); };
T.send.discord = async (text, channel) => { out.push([`discord:${channel}`, text]); };
let now = 1_800_000_000_000;
let lucky = true;
const chances = [];
T.use({ clock: () => now, roll: (chance) => { chances.push(chance); return typeof lucky === 'function' ? lucky(chance) : lucky; } });

const PEOPLE = { Ana: 'g-ana', Beto: 'g-beto', Carla: 'g-carla', Dani: 'g-dani' };
const uid = (name) => leveling.personFor('twitch', PEOPLE[name], name, '');
const has = (name) => points.balanceOf(uid(name));
const give = (name, n) => { points.add(uid(name), -has(name), 'test'); if (n) points.add(uid(name), n, 'test'); };
const all = () => Object.keys(PEOPLE).reduce((n, name) => n + has(name), 0);
/** What was said since the last time, after `msg`. */
const type = (name, msg, over = {}) => { out.length = 0; T.onChat(normaliseChat({ platform: 'twitch', user: name, userId: PEOPLE[name], msg, ...over })); T.flush(); return out.map(([, text]) => text); };
const live = (on) => collection('stream_live').set({ session: on ? { id: 'g1', n: 1, startedAt: Date.now() - 1000, endedAt: 0, minutes: [], attendees: {}, songs: [], moments: [], channel: [] } : null });
const setGames = (g) => points.setPoints({ games: { ...points.getPoints().games, ...g } });
const told = [];
const onTrigger = (e) => { if (['points_game_won', 'heist_started'].includes(e.type)) told.push(e); };
bus.on(EVENTS.TRIGGER, onTrigger);
const wait = () => new Promise((r) => setTimeout(r, 20));

const G = {};
try {
  collection('commands').set([]);
  collection('actions').set([]);
  points.setPoints({ enabled: true, name: 'puntos', emoji: '🪙', words: { balance: '!puntos', shop: '!tienda', redeem: '!canjear', give: '!darpuntos' }, games: DEFAULT_GAMES });
  live(true);
  Object.keys(PEOPLE).forEach((name) => give(name, 500));
  T.forget();

  // ------------------------------------------------------------ off until turned on
  G.off = [type('Ana', '!apostar 100'), type('Ana', '!duelo @Beto 50'), type('Ana', '!atraco 50'), has('Ana')];
  G.listedOff = board.commandList().map((c) => c.says);
  setGames({ bet: { enabled: true, waitSec: 30, chance: 45, pays: 2 }, duel: { enabled: true }, heist: { enabled: true, people: 2, joinSec: 60, waitSec: 300, pays: 1.7, chance: 40, perPerson: 5, most: 60 } });
  G.listedOn = board.commandList().map((c) => c.says);

  // ------------------------------------------------------------ the bet
  G.win = [type('Ana', '!apostar 100'), has('Ana'), chances.at(-1)];
  now += 5000;
  G.soon = [type('Ana', '!apostar 100'), has('Ana')];
  G.soonAgain = type('Ana', '!apostar 100');
  now += 40_000;
  lucky = false;
  G.lose = [type('Ana', '!APOSTAR mitad'), has('Ana')];
  now += 40_000;
  G.wrong = [];
  for (const msg of ['!apostar', '!apostar 5', '!apostar 5000', '!apostar 400', '!apostar -50', '!apostar 1.5']) { G.wrong.push(type('Ana', msg)[0]); now += 11_000; }
  G.wrongKept = has('Ana');
  G.owner = [type('Beto', '!apostar 100', { isBroadcaster: true }), has('Beto')];
  now += 11_000;
  // The least a win can be is one more than was put in, however little it pays.
  setGames({ bet: { ...points.getPoints().games.bet, min: 1, pays: 1.1 } });
  lucky = true;
  G.tiny = [type('Carla', '!apostar 1'), has('Carla')];
  setGames({ bet: { ...points.getPoints().games.bet, min: 10, pays: 2 } });
  // Not live; then a command of the streamer's own on the word.
  live(false);
  now += 40_000;
  G.offline = [type('Carla', '!apostar 100'), has('Carla')];
  live(true);
  engine.store.saveCommand({ id: 'cmd-ap', name: 'ap', triggers: ['!apostar'], enabled: true, permissions: { anyone: true } });
  engine.store.saveAction({ id: 'act-ap', name: 'ap', enabled: true, trigger: { id: 't-ap', category: 'command', type: 'command_trigger', config: { commandId: 'cmd-ap' } }, actions: [] });
  now += 40_000;
  G.own = [type('Carla', '!apostar 100'), has('Carla')];
  collection('commands').set([]);
  collection('actions').set([]);
  // YouTube only when it is let; TikTok, which cannot be answered, never.
  G.youtubeOff = [type('Carla', '!apostar 100', { platform: 'youtube', userId: 'yt-carla' }), points.balanceOf(leveling.personFor('youtube', 'yt-carla', 'CarlaYT', ''))];
  G.tiktok = type('Carla', '!apostar 100', { platform: 'tiktok', userId: 'tt-carla' });

  // ------------------------------------------------------------ the duel
  Object.keys(PEOPLE).forEach((name) => give(name, 500));
  T.forget();
  await wait();
  told.length = 0;
  type('Beto', 'hola');
  G.reto = [type('Ana', '!duelo @beto 200'), all(), has('Ana')];
  G.nobodyAsked = type('Carla', '!aceptar');
  lucky = true;
  G.duel = [type('Beto', '!aceptar'), has('Ana'), has('Beto')];
  await wait();
  G.duelTold = told.map((e) => [e.user, e.platform, e.data.userId]);
  G.twice = [type('Beto', '!aceptar'), all()];
  now += 60_000;
  G.back = [type('Ana', '!duelo 100 Beto').length, type('Beto', '!rechazar'), has('Ana')];
  now += 60_000;
  // Spent meanwhile: nobody owes what they do not have.
  type('Ana', '!duelo Beto 300');
  give('Ana', 100);
  G.spent = [type('Beto', '!aceptar'), has('Ana'), has('Beto')];
  now += 60_000;
  type('Ana', '!duelo Beto 50');
  now += 61_000;
  G.late = [type('Beto', '!aceptar'), has('Ana'), has('Beto')];
  now += 60_000;
  G.duelWrong = [];
  for (const msg of ['!duelo', '!duelo @NoExisteNunca 50', '!duelo @Ana 50', '!duelo @Beto 90000', '!duelo @Beto 101']) { G.duelWrong.push(type('Ana', msg)[0]); now += 11_000; }
  // A link is not a name the bot repeats; and of two people with one name, the one in this chat is meant.
  G.link = [type('Ana', '!duelo https://malo.example 10'), type('Beto', '!puntos https://malo.example')];
  now += 60_000;
  const namesake = leveling.personFor('youtube', 'yt-beto2', 'Beto', '');
  collection('users').update((u) => ({ ...u, [namesake]: { ...u[namesake], xp: 9_999_999 } }));
  type('Ana', '!duelo Beto 50');
  G.namesake = [T.duels.has(uid('Beto')), T.duels.has(namesake)];
  type('Beto', '!rechazar');
  now += 60_000;
  // Joined into one person while the challenge waits: nobody left to duel.
  type('Ana', '!duelo Carla 50');
  bus.emit('people:merged', { into: uid('Ana'), from: uid('Carla') });
  G.merged = T.duels.size;

  // ------------------------------------------------------------ the heist
  Object.keys(PEOPLE).forEach((name) => give(name, 500));
  T.forget();
  now += 60_000;
  await wait();
  told.length = 0;
  setGames({ youtube: true });
  out.length = 0;
  T.onChat(normaliseChat({ platform: 'twitch', user: 'Ana', userId: PEOPLE.Ana, msg: '!atraco 100' }));
  T.flush();
  G.opened = [...out];
  G.taken = [has('Ana'), Object.keys(T.openHeist().in).length];
  G.join = [type('Beto', '!atraco todo'), has('Beto')];
  G.joinTwice = [type('Beto', '!atraco 100'), T.openHeist().in[uid('Beto')].amount];
  // It is seen through though the stream ends; and the chance grows with each one.
  live(false);
  type('Carla', '!atraco 50');
  live(true);
  let n = 0;
  lucky = () => { n += 1; return n !== 3; };
  out.length = 0;
  T.endHeist();
  T.flush();
  G.ended = [out.map(([, t]) => t), chances.at(-1), has('Ana'), has('Beto'), has('Carla'), T.openHeist()];
  now += 10_000;
  G.nextSoon = type('Dani', '!atraco 100');
  now += 300_000;
  // Not enough people: everybody has theirs again, and anybody but whoever began it can begin the next at once.
  give('Dani', 500);
  type('Dani', '!atraco 100');
  out.length = 0;
  T.endHeist();
  T.flush();
  G.alone = [out.map(([, t]) => t), has('Dani')];
  G.sameAgain = type('Dani', '!atraco 100');
  G.straightAway = type('Beto', '!atraco 100').length;
  G.backup = buildBundle().collections.points.balances[uid('Beto')];
  // Cut short by a restart.
  G.beforeRestart = has('Beto');
  games.initPointsGames();
  G.restart = [has('Beto'), T.openHeist()];
  await wait();
  G.told = told.map((e) => [e.type, e.user, e.data.game || '', e.data.amount]);

  // ------------------------------------------------------------ saying it
  T.forget();
  out.length = 0;
  lucky = true;
  Object.keys(PEOPLE).forEach((name) => give(name, 500));
  now += 60_000;
  for (const name of Object.keys(PEOPLE)) T.onChat(normaliseChat({ platform: 'twitch', user: name, userId: PEOPLE[name], msg: '!apostar 10' }));
  T.flush();
  G.together = out.map(([, t]) => t);
  T.forget();
  for (let i = 0; i < 45; i += 1) T.onChat(normaliseChat({ platform: 'discord', user: `Lleno ${i}`, userId: `g-lleno-${i}`, msg: '!apostar 10', raw: { channelId: '71', messageId: `${i}` } }));
  G.backlog = [...T.rooms.values()][0].lines.length;
  out.length = 0;
  T.flush();
  G.longest = Math.max(...out.map(([, t]) => t.length));
  G.saidIn = [...new Set(out.map(([where]) => where))];
} finally {
  bus.off?.(EVENTS.TRIGGER, onTrigger);
  Object.assign(T.send, realSend);
  T.forget();
  T.use({ clock: () => Date.now() });
  collection('points_heist').set({ open: null });
  for (const [, c, v] of kept) c.set(v);
}

test('points games are off until the streamer turns them on', () => {
  assert.deepEqual(G.off, [[], [], [], 500]);
  assert.deepEqual(['bet', 'duel', 'heist'].map((g) => DEFAULT_GAMES[g].enabled), [false, false, false]);
  assert.ok(!G.listedOff.includes('bet') && ['bet', 'duel', 'heist'].every((g) => G.listedOn.includes(g)), 'the community page lists them only while they are on');
  const page = read('../community/page/board.js');
  for (const g of ['bet', 'duel', 'heist']) assert.equal(page.split(` ${g}: '`).length, 3, `${g} is not said in both languages on the community page`);
  assert.deepEqual(BUILTIN_WORDS.filter((w) => ['bet', 'duel', 'heist'].includes(w.id)).map((w) => w.read({ pointsSettings: { enabled: true, games: DEFAULT_GAMES } })), [{ on: false, word: '!apostar' }, { on: false, word: '!duelo' }, { on: false, word: '!atraco' }]);
});

test('a bet pays or takes what it says, once per wait, and never less or more than allowed', () => {
  assert.deepEqual(G.win, [['Ana ganó 100 🎉 y tiene 600 🪙 puntos'], 600, 45]);
  assert.deepEqual(G.soon, [['Ana: puedes volver a apostar en 25 s.'], 600]);
  assert.deepEqual(G.soonAgain, [], 'told off again at once');
  assert.deepEqual(G.lose, [['Ana perdió 300 💸 y tiene 300 🪙 puntos'], 300]);
  assert.deepEqual(G.wrong, [
    'Ana: se juega así: !apostar 10', 'Ana: el mínimo es 10 🪙 puntos.', 'Ana: el máximo es 1,000 🪙 puntos.',
    'Ana: no te alcanza: tienes 300 🪙 puntos.', 'Ana: se juega así: !apostar 10', 'Ana: se juega así: !apostar 10',
  ]);
  assert.equal(G.wrongKept, 300);
  assert.deepEqual(G.tiny[1], 501, 'a win took points');
});

test('the streamer, a stream that is off, a command of their own and a chat that cannot be answered do not play', () => {
  assert.deepEqual(G.owner, [['Beto: los juegos son para el chat: quien lleva el canal no juega.'], 500]);
  assert.deepEqual(G.offline, [['Carla: los juegos solo van en directo.'], 501]);
  assert.deepEqual(G.own, [[], 501]);
  assert.deepEqual([G.youtubeOff[0], G.tiktok], [[], []]);
});

test('a duel moves points from one to the other, only once it is accepted', () => {
  assert.deepEqual(G.reto, [['⚔️ @Beto, Ana te reta por 200 🪙 puntos: !aceptar o !rechazar (60 s)'], 2000, 500]);
  assert.deepEqual(G.nobodyAsked, []);
  assert.deepEqual(G.duel, [['⚔️ Ana le ganó 200 🪙 puntos a Beto y tiene 700'], 700, 300]);
  assert.deepEqual(G.twice, [[], 2000]);
  assert.deepEqual(G.back, [1, ['Beto no aceptó el duelo de Ana.'], 700]);
  assert.deepEqual(G.spent, [['Sin duelo: a Ana ya no le alcanza.'], 100, 300]);
  assert.deepEqual(G.late, [[], 100, 300], 'accepted after its time');
  assert.deepEqual(G.duelWrong, [
    'Ana: se juega así: !duelo @nombre 10', 'Ana: no encuentro a esa persona en el chat.', 'Ana: contra ti no se puede.',
    'Ana: el máximo es 1,000 🪙 puntos.', 'Ana: no te alcanza: tienes 100 🪙 puntos.',
  ]);
  assert.equal(G.merged, 0);
  assert.deepEqual(G.duelTold, [['Ana', 'twitch', PEOPLE.Ana]], 'who won came without their account');
  assert.ok(G.link.flat().length && !G.link.flat().join().includes('malo.example'), 'the bot posted a link for somebody');
  assert.deepEqual(G.namesake, [true, false], 'the challenge went to somebody else with the name');
});

test('a heist takes each stake, shares out what was won, and gives everything back when it cannot go on', () => {
  assert.deepEqual(G.opened.map(([where]) => where).sort(), ['twitch', 'youtube']);
  assert.match(G.opened[0][1], /Ana prepara un atraco con 100 🪙 puntos! Entra con !atraco <cantidad>: empieza en 60 s/);
  assert.deepEqual(G.taken, [400, 1]);
  assert.deepEqual(G.join, [['Beto entra al atraco con 500 (2 en total)'], 0]);
  assert.deepEqual(G.joinTwice, [['Beto: ya estás en el atraco.'], 500]);
  assert.deepEqual(G.ended, [['🚨 El atraco salió a medias · Escaparon: Beto +350, Ana +70 · Cayeron: Carla'], 50, 570, 850, 450, null]);
  assert.deepEqual(G.nextSoon, ['Dani: el próximo atraco puede ser en 290 s.']);
  assert.deepEqual(G.alone, [['El atraco se canceló: hacían falta 2 personas. Cada quien recuperó lo suyo.'], 500]);
  assert.equal(G.straightAway, 2, 'said on Twitch and YouTube');
  assert.deepEqual(G.sameAgain, ['Dani: el próximo atraco puede ser en 300 s.'], 'one person can keep calling heists off for nothing');
  assert.equal(G.backup, 850, 'a backup taken during a heist lost what was in it');
  assert.deepEqual([G.beforeRestart, G.restart], [750, [850, null]], 'a restart kept somebody\'s points');
});

test('winning a game and starting a heist set actions off, never alerts', () => {
  assert.deepEqual(G.told, [
    ['heist_started', 'Ana', '', 100], ['points_game_won', 'Beto, Ana', 'heist', 420],
    ['heist_started', 'Dani', '', 100], ['heist_started', 'Beto', '', 100],
  ]);
  const actions = read('../../web/components/views/ActionsView.tsx');
  const picker = read('../../web/components/VariablePicker.tsx');
  for (const type of ['points_game_won', 'heist_started']) {
    assert.ok(MOMENTS.includes(type) && actions.includes(`value: '${type}'`) && picker.includes(`  ${type}: [`), `${type} is missing somewhere`);
  }
});

test('results are told together, and nobody plays in a chat that is behind', () => {
  assert.equal(G.together.length, 1);
  assert.equal(G.together[0].split(' · ').length, 4);
  assert.equal(G.backlog, 30);
  assert.ok(G.longest <= 1500);
  assert.deepEqual(G.saidIn, ['discord:71']);
  const names = Array.from({ length: 30 }, (_, i) => `Jugador${i} +100`);
  const lines = T.listed('Escaparon', names, 200);
  assert.ok(lines.length > 1 && lines.every((l) => l.length <= 200) && names.every((x) => lines.join(', ').includes(x)), 'somebody was cut off the result');
});

test('the rules are kept in range, and no two games answer to one word', () => {
  const c = cleanGames({ bet: { enabled: 'yes', min: 500, max: 20, chance: 400, pays: 0, word: 'dos palabras' }, duel: { word: '!puntos', accept: '!apostar', min: '' }, heist: { word: '!duelo', chance: 80, most: 10 } }, DEFAULT_GAMES, ['!puntos']);
  assert.deepEqual([c.bet.enabled, c.bet.min, c.bet.max, c.bet.chance, c.bet.pays, c.bet.word], [false, 500, 500, 99, 1.1, 'dos']);
  assert.deepEqual([c.duel.word, c.duel.min, c.heist.word, c.heist.most], ['!duelo', 10, '!atraco', 80]);
  assert.equal(c.duel.accept, '!apostar', 'a word nobody else uses any more was refused');
  assert.deepEqual(cleanGames(undefined), DEFAULT_GAMES);
  assert.deepEqual(['100', '1,000', '1.000', 'todo', 'mitad', '1.5', '-5', '1e3', '', '99999999999999'].map((x) => pointsSaid(x, 700, 500)), [100, 1000, 1000, 500, 350, 0, 0, 0, 0, 0]);
  assert.deepEqual([winOf(100, 1.7), winOf(1, 1.1), heistChance(DEFAULT_GAMES.heist, 1), heistChance(DEFAULT_GAMES.heist, 50), comesBack(45, 2)], [170, 2, 40, 60, 90]);
  assert.ok(MANIFEST.some((m) => m.name === 'points') && EXCLUDED.includes('points_heist'));
});
