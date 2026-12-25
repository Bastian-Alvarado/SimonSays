# Architecture

## The one rule

**The server owns all state. Clients are replicas.**

Every design decision follows from that. If a client could own something, then
closing that client would lose it — which is the exact failure V3 exists to
remove.

---

## Data flow

```
  Twitch IRC ─┐
  EventSub   ─┤
  TikTok     ─┼─> platforms/ ──normalise──> core/bus ──┬─> engine/    ──> actions
  Discord    ─┤                                        ├─> leveling/  ──> XP
  OBS        ─┤                                        ├─> relays     ──> Discord
  Spotify    ─┘                                        └─> api/ws     ──> clients
```

Platforms never call the engine. The engine never calls a platform connector
directly — it receives a `services` object at init. Everything meets on the bus.
That is what makes the smoke test possible: swap in stub services and the entire
pipeline runs with no network.

---

## Layers

### `core/`

- **`bus.js`** — the event bus. A listener that throws is isolated, so one bad
  subscriber cannot stop an event reaching the others. Also holds
  `normaliseChat` / `normaliseEvent`, which are why the engine can treat a
  TikTok gift and a Twitch cheer identically.
- **`store.js`** — durable JSON collections. Atomic writes (temp + rename),
  debounced to coalesce bursts, synchronous flush on shutdown. A corrupt file
  falls back to defaults *independently* and is preserved as `.corrupt.<ts>`
  rather than overwritten.
- **`queue.js`** — named, rate-limited serial queues.
- **`logger.js`** — levelled logging with a 500-entry ring buffer exposed at
  `/api/logs`.

### `engine/`

The part that used to live in the browser.

- **`commands.js`** — trigger matching (longest wins, so `!top10` isn't
  shadowed by `!top`) and permissions.
- **`cooldowns.js`** — global and per-user, with role-based bypass. In-memory
  by design; cooldowns should reset on restart.
- **`conditions.js`** — condition evaluation: a list of checks, every one or
  any of them.
- **`variables.js`** — `{user}` interpolation and `user.isSub` / `random.1-100`
  resolution. Unknown paths are left intact so typos are visible rather than
  silently becoming `undefined`.
- **`run-values.js`** — what a run knows besides what set it off: points, level,
  whether a stream is on, the OBS scene, the hour. Read when asked for.
- **`points-use.js`** — points outside the shop: a command that costs some, and the
  step that gives or takes them.
- **`steps.js`** — the step executor. Depth-limited and cycle-guarded; a failing
  step is logged and skipped rather than aborting the rest of the run.
- **`alerts.js`** — matching and dispatch. Message text is rendered *server-side*
  so every connected overlay shows identical output.
- **`speech.js`** — what is read aloud. The line of messages is kept here and the
  page that speaks is given one at a time (`web/speechPlayer.ts`); it reports when
  each begins and ends, so any of them can be stopped, or all held and resumed. `speech-text.js` cuts, cleans
  and checks the words.
- **`song-requests.js`** — the songs viewers asked for. Spotify's queue can only be
  added to, so the list is kept here and Spotify is handed one song at a time; one
  taken off after that is skipped as it starts. The song itself is picked from ten
  of Spotify's answers by `shared/song-match.js`.
- **`tags.js`** — stream tags, persisted and mirrored to `data/tags/*.txt`.
- **`discord-roles.js`** — reaction roles, button roles, welcome/goodbye.

### `platforms/`

Each module owns one integration and exports:

- `init*()` — load credentials, optionally auto-connect
- `getStatus()` — for the snapshot
- `connect()` / `disconnect()`
- `service` — the narrow surface the engine's steps are allowed to call

Credentials live in the store, never in code, and `getCredentials()`
deliberately returns `hasToken: boolean` rather than the token itself. Secrets
do not travel to clients.

### `community/`
The page for viewers (4.0.0): a program of its own, on its own port, for its own
address, off until the streamer turns it on. `engine/community.js` starts it and
answers the few questions it may ask (`ANSWERS`) over a pipe between the two.
Node's permission model keeps it to its own folder: it cannot read the data,
write, or start anything, and it gets none of the server's environment. Anything
new for viewers is a new answer there, checked there, never a file or a route of
the dashboard's. It only imports Node's own modules.

Viewers sign in (`engine/community-signin.js`) with Twitch, with Discord, or with
a code typed in the live chat, which is how YouTube and TikTok viewers do it. With
no stream on, the code also works as a comment on the latest YouTube video
(`engine/community-comments.js`), looked for within a share of the day's units. The
program only carries these; the server checks them and keeps a fingerprint of
each sign-in's key, never the key or what the platform gave. `!signout` in chat
ends every sign-in of whoever writes it. Twitch and Discord each stay off until
the streamer has added the page's address to their app there.

A ban in chat turns a viewer away too (`engine/community-bans.js`): platforms emit
`viewer:ban` and `viewer:unban` for a real ban, never for a timeout. Such a block is
kept as `from: 'ban'`, so the end of the ban undoes only that. Twitch's chat does not
say when a ban ends, so its list is asked every ten minutes.

Signed in, a viewer sees their own card (`cardOf`: level, place, points, streams,
accounts), never what the dashboard keeps besides (what they gave, account ids).
Anybody sees the streams coming up on Twitch's schedule, as last fetched. The
page carries its own fonts (`page/fonts`, SIL OFL) and the app's look.

The leaderboard and the list of commands (`engine/community-board.js`, `/api/more`)
are for anybody too. The leaderboard is the only thing on the page with other
people's names: a place, a name and a number, without the channel's own accounts,
anybody turned away, or anybody who asked to be left out (`community_hidden`, by
account). The commands are those that would do something for a viewer.

The last stream (`engine/community-recap.js`, also in `/api/more`) comes from the
stream kept by `engine/stream-sessions.js`: no names, no numbers of people, no plan
steps. Its clips, and whether the VOD is still up, are asked of Twitch every half
hour and after a stream, never for a visitor.

A viewer's achievements (`engine/community-badges.js`, `badges` in `/api/me`) are
theirs alone, worked out from their history, level and game requests each time
they are asked for. Only two counts are kept for them, in viewer history: game
requests played (`requested`) and shop purchases (`bought`).

New ones are told while the stream is on (`engine/community-announce.js`): a line
in that person's chat and a `badge_earned` event for alerts and actions. They are
looked for when the person writes in chat, against what was told before
(`community_badges`, started from what everybody has when it is switched on), and
never name anybody hidden from the leaderboard.

Moments of the app's own that only set actions off (`engine/moments.js`: a giveaway
opened, a question asked, a game requested, a plan step started, a goal reached, a points game won, a heist begun) go
out as `EVENTS.TRIGGER`, never as events, a moment after what caused them has been
saved. What an action causes does not run that same action again within three seconds.
`engine/goals.js` watches every goal on the bars and layouts for that last one.

`!uptime` and `!followage` (`engine/stream-words.js`) are answered by the app itself,
after any command of the streamer's own on the same word.

The points games (`engine/points-games.js`, rules in `shared/points-games.js`, kept
in the points' settings) say everything through one queue per chat, joined into
as few messages as fit, and refuse to play in a chat that is thirty lines behind:
whoever wins or loses is always told. A duel moves points only once accepted. A
heist takes each stake as somebody joins, keeps who is in it in `points_heist`, and
gives it all back if a restart cuts it short.

The end credits (`engine/credits.js`) keep who did what in the stream on now
(`stream_credits`); who talked comes from the stream's own record. Pages get them as
`streamCredits`, at most every 15 seconds, and the layer takes them once per roll.

Twitch's ads (`engine/ad-breaks.js`, `shared/ad-breaks.js`): while live, the
schedule is asked for every minute and again just before the warning, since ads may
have been put off on Twitch. Twitch tells when ads begin and never when they end, so
the end is counted here. Kept only as settings (`ad_breaks`); the state is `adBreaks`.

The stream schedule (`engine/stream-schedule.js`) is Twitch's: what is written on the
Twitch screen is changed there and read back (`refreshSchedule`), and nothing is stored.
`twitchSchedule.segments` is the next five streams, for whatever shows them;
`twitchSchedule.streams` is all of it, each weekly one once, for the editor. Twitch has
no moving a weekly stream, so it is made again and the old one put back if that fails.

The mod log (`engine/moderation.js`) hears that something happened from one place and
who did it and why from another: in Discord the gateway's ban or member update and
the audit log's entry (`discord:audit`, only with View Audit Log), on Twitch chat and
EventSub's `channel.ban` (`twitch:ban`, needs `channel:moderate`). An entry waits up to
three seconds for its other half and is written without it if it does not come. A kick
is only ever told by the audit log.

Slash commands (`engine/slash-commands.js`) are registered one by one in the server
chosen, never as a whole list, and what was registered is kept in `discord_slash` so
it can be taken away again. They only call what the shop's buttons and the profile
picture already answer. What one person alone sees is in their language
(`discord.langOf`); posts stay in the stream's.

The Discord check (`engine/discord-check.js`, on Connections) only reads: `features()`
lists what each feature that is on needs (channels, roles, permissions, kept posts) and
`judge()` holds one against the server. A new feature that uses a Discord channel or role
gets a line in `features()`, and its name in `web/components/DiscordCheck.tsx`.

Channel point rewards (`engine/twitch-rewards.js`, `shared/twitch-rewards.js`) live on
Twitch and are not stored. An app can change, and see the redemptions of, only the
rewards it made (`ours`). A change is sent whole, because Twitch switches off any
limit that is left out. The state, `channelRewards`, is not sent to OBS pages.

Quotes (`engine/quotes.js`, `shared/quotes.js`) are one collection, `quotes`: the list,
the next number (never given twice) and the settings. The one on the overlays is
`quoteShown`, taken off by the server, since a page's clock may not agree with it. A
layer that always shows one picks it from the time, so every page shows the same.

The versus (`engine/versus.js`, `shared/versus.js`) is one match in the collection
`versus`: two sides, their points, the round, best of how many, and whether it is on the
overlays. The screen, the dock, chat and the action step all go through `control` or
`step`, so the rules (who won, what is refused, undo) are in one place. Undo is kept in
memory only. A side's picture is the streamer's own, or the profile picture the server
finds: for an `@login`, or for a name only one known chatter has. The winner screen
(`winner` layer) draws the same match while the server has `winnerUp` on it: raised just
after a win on the overlays, taken down by the server's own timer, an undo or a new match.

The tournament (`engine/bracket.js`, `shared/bracket.js`) keeps only the people and the
results, in the collection `bracket`; who meets whom is worked out from them. A result
names the two it was between, so changing an earlier one empties what came of it. Its
matches are played on the versus, which holds `from` (which match this is) and tells the
tournament of every change; undo, swapping sides and chat therefore need nothing of their own.

The ticker (`engine/ticker.js`, `shared/ticker.js`) is when a layout's omnibar is off the
screen. The breaks are the layer's own (`config.breaks`); the server times them, so every
page has it away at once and a dock button knows which it is, and sends only the ids of
the layouts whose bar is away. By hand comes before the breaks. Nothing of it is saved.
The overlay slides the bar and the layers marked `withTicker`; the editor never does.

Chat warnings (`engine/chat-warnings.js`, `shared/chat-warnings.js`) are Twitch's own,
through `twitch-mod.js`. The count is kept here (`chat_warnings`), fed by what is given
from the app and by EventSub's `channel.warning.*`; the echo of one's own, within 20
seconds, is not counted again. Neither the count nor its settings go to OBS pages.

What is going on (`happening`: the poll, the giveaway, the shop, whether
questions are open, the open game requests) is for anybody, built field by field
with no names or ids. A signed-in viewer can vote, enter, redeem and ask (`act`),
through the same engine functions chat uses (`polls.castVote`, `giveaway.enter`,
`points.redeem`, `questions.askFromPage`), one thing a second per person. Game
requests stay Discord's; a giveaway that needs a subscription or a role is
entered from chat, which is where those show.

### `api/`

- **`ws.js`** — the hub. Sends a full snapshot on connect, then deltas. Handles
  every client→server message. Dead connections are reaped by a 30s ping sweep.
- **`http.js`** — REST for monitoring, plus static hosting of the built UI with
  SPA fallback and a directory-traversal guard.

---

## Client contract

`useStreamSystem` returns the identical object V2 returned:

```
{ data, settings, status, connections, actions, spotify }
```

`App.tsx` cannot tell the difference. Internally:

- `data.*` is read from the server snapshot
- `actions.*` are requests to the server
- `settings.*` stay device-local (theme, font sizes, chat chrome) — two
  overlays on two monitors should be able to look different
- `chatMessages` and `alertQueue` are per-surface render state

### Why one socket instead of six

V2 opened a socket per platform hook plus a config socket. Each was a separate
reconnect path, a separate failure mode, and a separate source of truth. V3 has
one connection carrying a typed protocol, with request/response correlation via
message ids and exponential-backoff reconnect.

---

## Things that must stay in the browser

Only two, and both are genuine browser capabilities:

1. **Rendering.** The dock and overlay have to be displayed somewhere.
2. **`speechSynthesis`.** No headless equivalent. The server emits a `DEVICE`
   event that connected clients perform, and logs a warning when none are
   attached. Gemini TTS avoids this entirely by synthesising server-side and
   shipping audio down.

OAuth *initiation* is also browser-side, because it is a user-facing redirect —
but the resulting token is handed to the server immediately and never used from
the client.

---

## Extending it

**A new platform:** add `platforms/foo.js` that emits `normaliseChat` /
`normaliseEvent` onto the bus. The engine, leveling, relays and every client
pick it up with no further changes.

**A new action step:** add a `case` in `engine/steps.js` and the matching string
to `ActionStepType` in `web/types.ts`.

**A new trigger:** emit an event whose `type` matches a `TriggerType`. The
filtering hook is `passesFilter` in `engine/index.js`.
