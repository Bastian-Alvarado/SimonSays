<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/banner.png">
    <img src="docs/readme/banner.gif" alt="Simon Systems SS-APP · SimonSays: stream automation that runs without a browser open, for Twitch, YouTube, TikTok, Discord, OBS and Spotify" width="100%">
  </picture>
</p>

# SimonSays

Multi-platform stream automation that **runs without a browser open**:
Twitch, YouTube, TikTok LIVE, Discord, OBS and Spotify, driven by one small
server you run on your own computer (or a spare phone or PC on your network).
The web app is where you set it up; close it and everything keeps working.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/arch.png">
    <img src="docs/readme/arch.gif" alt="The server owns the platforms (Twitch, YouTube, TikTok, Discord, OBS, Spotify, DroidCam, TTS) and the engine; the config UI, chat dock and OBS overlay connect over one WebSocket and can all be closed" width="100%">
  </picture>
</p>

<details>
<summary>The same diagram as text</summary>

```
┌──────────────────────────────────────────────────────┐
│  server/  —  always running, owns everything          │
│                                                       │
│  Twitch IRC · EventSub · TikTok · Discord gateway     │
│  OBS · Spotify · commands · actions · alerts · XP     │
│  cooldowns · tags · persistence                       │
└──────────────────────────────────────────────────────┘
        ▲                    ▲                   ▲
        │ one WebSocket      │                   │
   ┌────┴─────┐        ┌─────┴──────┐     ┌──────┴──────┐
   │ Config UI│        │ Chat dock  │     │ OBS overlay │
   │ (closable)│       │ (closable) │     │  (closable) │
   └──────────┘        └────────────┘     └─────────────┘
```

</details>

## What it does

- **Chat, alerts and automation** across platforms: commands, actions with
  triggers and steps, alerts, a grid of buttons for your phone or OBS dock.
- **Overlays** built from layers — chat, alerts, bars, timers, goals, polls,
  avatars and more — switched by OBS scene, or all in one scene with
  Omnilayer. Two themes to start from, **SimonSays Default** and
  **Cyberpunky**, and an editor to make your own.
- **Pixel avatars** drawn in the app, with **Sandwichxample** as a complete
  example: every face, extras, hats, outfits and actions.
- **Community**: levels, points and a shop, points games, polls, giveaways,
  questions, quotes, game and song requests, remote players.
- **Fighting games and challenges**: a versus scoreboard, a winner screen and
  small tournaments, run from the dock or chat.
- **A page for your viewers**, off until you switch it on: they sign in, see
  their level and points, and vote, ask and spend points from it.
- **Discord**: welcome cards, role menus, pages, go-live posts.
- **Your moderators**: a sign-in for the dashboard, so you and the
  moderators of your Twitch channel can use it from anywhere. They help run
  the stream from their own dock, moderate chat as themselves, and never touch
  your connections, overlays or backups.
- **A home screen** that greets whoever opens it with the stream at a glance
  and only what needs doing.
- **Guides** inside the app walk a new streamer through setting it all up,
  including each platform's keys, click by click.

English and Spanish throughout. What changed in each version is in
[CHANGELOG.md](CHANGELOG.md).

## Privacy

It runs on your own computer and sends nothing to the people who make it: no
analytics and no tracking. Its only cookies are the sign-in's: the
dashboard's, and the community page's for a viewer who signs in there. What it keeps about you and your viewers,
where, and what reaches which service is in [PRIVACY.md](PRIVACY.md).

## Terms

Using SimonSays means agreeing to its terms of use in [TERMS.md](TERMS.md),
including the terms of each platform you connect (for YouTube, the YouTube
Terms of Service).

## License

Source available under the Apache License 2.0 with the **Commons Clause**
(see [LICENSE](LICENSE)). In plain words: use it for your own streams —
monetized ones included — change it and share it, as long as the license
goes with it; but do not sell it, or sell hosting, setup or support whose
value is mainly SimonSays itself.

---

## Getting started

Installing takes a minute or two. Connecting your accounts and OBS takes
about ten minutes more the first time, and the app walks you through it
itself, on its home screen and in **Guides**, in English and Spanish. This
is the same path, written down. The SimonSays website,
linked under **About** on this page, has it step by step with pictures for
Windows, Linux and Android phones, also in English and Spanish.

### The simple install

Two downloads that bring everything SimonSays needs, Node included, with
nothing to set up by hand:

- **A Windows PC** (the one that runs OBS): download **[SimonSays-Setup.exe](../../releases/latest/download/SimonSays-Setup.exe)**
  from the latest release and open it. If Windows says it protected your PC, click
  **More info**, then **Run anyway**. Pick English or Español, and it
  installs just for you and opens the dashboard.
- **An Android phone** (64-bit, Android 8 or newer, plugged in on your
  Wi-Fi): download **[SimonSays-Android.apk](../../releases/latest/download/SimonSays-Android.apk)** and open it on the phone,
  allowing the install. Open SimonSays, tap **Start** and **Don't limit
  battery**, then open the address it shows on your computer.

Either way, the first setup in the dashboard does the rest. Linux, a phone
with Termux, the portable copy, or running it from source are in the full
guide below.

### What you need

- **A computer to run it on.** The one that runs OBS is simplest: Windows 10
  or 11 with the installer below, Linux with its own download, or an old
  Android phone on your network with one command.
- **[OBS Studio](https://obsproject.com) 28 or newer**, for the overlays.
- **The accounts you stream from** — Twitch, YouTube, TikTok — and Discord
  or Spotify if you want those too.

### 1. Install it

<p align="center">
  <img src="docs/readme/install.png" alt="Four ways to install: Windows (SimonSays-Setup.exe), Linux (install.sh or AppImage), Android (Termux, one command), or from source (npm run serve, Node 22 or newer)" width="100%">
</p>

On Windows, download **[SimonSays-Setup.exe](../../releases/latest/download/SimonSays-Setup.exe)**
and run it. It brings everything SimonSays needs, Node included, and asks
for no administrator: it is installed just for you.

- **"Windows protected your PC"?** The installer is not signed yet, so
  SmartScreen does not know it. Click **More info**, then **Run anyway**.
- It asks **English or Español**, and SimonSays starts in the one you pick.
- It adds SimonSays to the **Start menu** (and, if you tick them, to the
  desktop and to start with Windows), then starts it.

SimonSays runs from its icon in the **tray**, by the clock (under the **^**
if Windows hides it): click it to open the dashboard, right-click it to
restart, find the logs, start it with Windows, or quit. Your things — data,
pictures, settings, backups — are kept in `%LOCALAPPDATA%\SimonSays`,
apart from the program, so installing a newer one over it or uninstalling
it keeps them. Uninstalling asks before deleting them.

Rather not install anything? **[SimonSays-Windows-Portable.zip](../../releases/latest/download/SimonSays-Windows-Portable.zip)**
is the same, unzipped anywhere: double-click `SimonSays.exe`. It keeps
everything in its own folder.

#### On Linux

Download **[SimonSays-Linux-x64.tar.gz](../../releases/latest/download/SimonSays-Linux-x64.tar.gz)**
(64-bit Intel or AMD, glibc 2.28 or newer: any Linux from the last few
years), unpack it, and install it, with no sudo:

```bash
tar -xzf SimonSays-Linux-x64.tar.gz
SimonSays/install.sh
```

It brings everything it needs, Node included, and runs as a service of
yours that starts by itself: `systemctl --user stop simonsays` stops it,
`journalctl --user -u simonsays -f` shows what it says. It takes another
port when 8081 is in use, and on a computer with no screen it listens on
your network, so you can open it from another device; it prints the
address. Your things stay in `~/.local/share/simonsays`, apart from the
program; `~/.local/opt/simonsays/uninstall.sh` keeps them unless you add
`--purge`. On a desktop,
**[SimonSays-x86_64.AppImage](../../releases/latest/download/SimonSays-x86_64.AppImage)**
is the same in one file to double-click: it opens a window to stop it from,
and the dashboard.

#### On an Android phone

Download **[SimonSays-Android.apk](../../releases/latest/download/SimonSays-Android.apk)** from the latest release and open it on the phone
(64-bit, Android 8 or newer), allowing the install when Android asks. It
carries everything it needs, Node included: tap **Start**, then open the
address it shows on your computer. It keeps running with the screen off,
starts again when the phone turns on, and updates itself from
**Settings → About** like any other copy.

The dock and the dashboard also open inside the app, full screen and
already signed in. To connect Twitch from there, add
`http://localhost:8081/` (with the port the app shows) to your Twitch
app's OAuth Redirect URLs as well.

Already running SimonSays on a computer? Install the same app on any
Android phone or tablet and choose **Just the dock**. Add the address you
open SimonSays at (your home one, and your own https one for when you are
away), and the app opens that SimonSays's dock and dashboard at the first
address that answers.

Or with [Termux](https://f-droid.org/packages/com.termux/) (from F-Droid),
one command installs it: it is on the SimonSays website, linked under **About**. It
checks the release as it arrives, takes a port of its own, starts SimonSays
when the phone boots (with the Termux:Boot app), and never touches a
SimonSays already on the phone.

#### Or from source (with git, or anywhere else)

You need **[Node.js](https://nodejs.org) 22 or newer** (the LTS, with its
defaults; `node -v` checks). Download **[SimonSays.zip](../../releases/latest/download/SimonSays.zip)**
and unzip it somewhere that stays put, or `git clone` the address under
**Code**. Then, in a terminal in that folder:

```bash
npm install
npm run serve
```

The first time it downloads what the app needs and builds it, a few
minutes. When it says `listening on http://0.0.0.0:8081`, it's running.
**Leave that window open** — it is the app. Every time after that,
`npm start` is enough. Start it before you go live.

### 2. Open it

Installed, it opens by itself; from source, go to **http://localhost:8081**
in your browser. A new install starts with a short setup: your language,
bringing in a SimonSays you used before, who can open the dashboard, and
OBS. Then the home screen shows the setup steps still to do, each with a
button to where it's done, and ticks them off as you go.

### 3. Connect where you stream

On the **Connections** screen:

- **Twitch.** Twitch needs an app of your own, made once:
  1. Turn on two-factor authentication on your Twitch account (twitch.tv →
     Settings → Security and Privacy). Twitch won't let you make an app
     without it.
  2. At [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps),
     press **Register Your Application**. Any name; **OAuth Redirect URLs**:
     `http://localhost:8081/`; category: Chat Bot.
  3. Press **Manage**, copy the **Client ID** (not the secret), paste it on
     the Connections screen and press **Login with Twitch**.

  Sign in on the computer the app runs on: Twitch accepts a plain `http://`
  address only for `localhost`. A second account for the bot is optional
  (see [Connecting a separate bot account](#connecting-a-separate-bot-account)).
- **YouTube**, **TikTok LIVE**, **Discord** and **Spotify** each have a
  click-by-click walkthrough in **Guides → Start here**.

### 4. Connect OBS

In OBS: **Tools → WebSocket Server Settings**, tick **Enable WebSocket
server**, press **Show Connect Info** and copy the password. On the
Connections screen, fill in `localhost`, `4455` and that password, and
connect.

### 5. Put your stream in OBS

Add a **Browser** source to your scenes, 1920 × 1080, with the address from
the **Overlays** screen (`http://localhost:8081/?mode=canvas`). That one
source draws everything the app puts on stream: chat, alerts, bars, timers,
avatars. Copy the address from the app rather than typing it — once sign-in
is on, it carries the key OBS needs.

For the chat and your buttons beside OBS's preview, add a dock: **Docks →
Custom Browser Docks**, with `http://localhost:8081/?mode=dock`.

### 6. Make it yours

- **Overlays:** make a layout, or start from a theme in **Looks**. Bind
  each layout to the OBS scenes it shows in, or turn on **Omnilayer** to run
  the whole stream from one scene.
- **Alerts:** turn on the ones you want, with their sounds.
- **Commands** and **Actions:** a command is what chat types; an action is
  what happens — chat lines, scene switches, sounds, timers, anything.
- **Dock Actions:** a grid of buttons for those actions, in the OBS dock and
  on your phone.

### 7. Before anyone else can reach it

An installed copy starts reachable from this computer only; the first setup,
or **Settings**, opens it to your phone and other devices when you want a
dock there. On your home network nothing more is needed. If the app can be reached
from anywhere else — a public address in front of it, say — switch
**sign-in** on first (**Settings → Sign-in**): from then on only you and
your Twitch channel's moderators can open the dashboard. Every address you
sign in from must be added to your Twitch app's OAuth Redirect URLs, as in
step 3.

Moderators then sign in with their own Twitch account and help run the
stream from their own dock, without touching what's yours. The
**Moderators** screen shows who's in and what they did.

### If something goes wrong

- **"Port 8081 is already in use":** the app is already running, in another
  window. Use that one, or close it first.
- **`'&&' is not a valid statement separator`** (Windows PowerShell 5.1):
  run the commands on separate lines, or join them with `;`.
- **Twitch says "redirect_mismatch":** the address in your Twitch app must be
  exactly the one you opened, `http://localhost:8081/` — slash included.
- **A phone or another PC can't open it:** allow Node.js through the
  Windows firewall on private networks (Windows asks the first time).
- **Anything else:** **Guides** has a "when it doesn't work" list for every
  platform.
- **Still stuck, or found a bug?** Open an issue here (**Bug report**, or
  **Reporte de error** in Spanish). **Settings → About → Report a problem**
  copies what it needs — the version, your system, which platforms are
  connected and the latest errors, with keys and your accounts' names taken out — for you to read and paste.
  A way into somebody's dashboard or accounts goes privately instead: see
  [SECURITY.md](SECURITY.md).

### Keys in a file, if you prefer

Everything above goes in through the app, and the server keeps it. To set
the port, the address it listens on, or platform keys in a file instead,
copy `.env.example` to `.env` and fill in what you need; anything left
blank is ignored.

---

## Updating

The app keeps itself up to date, installed or started with `npm start`. It
checks GitHub once a day, and **Settings → About** shows when a new version
is out, with what's new in it. **Update now** downloads it, checks it
arrived whole, backs up your data and restarts into it. That takes a few
seconds, and overlays come back by themselves. If the new version won't
start, the app goes back to the one you had.

It never updates on its own, and never while OBS is streaming or recording.
An installed copy downloads the update made for Windows, with everything in
it, so it never needs npm. Each version gets its own folder under
`versions/`; your data, pictures and `.env` stay where they are. Installing
a newer SimonSays-Setup.exe over it works too.

Your data is also backed up once a day: **Settings → Data** lists the
backups, the newest seven of each kind, and puts any of them back.

Prefer git? `git pull`, `npm install` and `npm run serve` still work, and a
newer copy from git wins over an older version installed from Settings.
`npm run dev` has no updater: update that one with git.

---

## The important part: closing the UI

Start the server, configure your commands, then **close every browser tab**.

- Chat commands keep firing
- Alerts keep dispatching to any connected overlay
- XP keeps accruing
- Discord reaction roles and welcome messages keep working
- OBS scene switches keep happening
- Stream tags keep updating

Check on it from anywhere:

```bash
curl localhost:8081/api/health
```

The two things that genuinely need a browser are **rendering** (the chat dock
and alert overlay have to be displayed somewhere) and **browser speech
synthesis**. For TTS the server delegates to whichever surfaces are connected,
and warns in the log if none are. Gemini TTS is synthesised server-side and
only needs a client to play the audio.

---

## Using it from another device

The server holds every credential, connection and automation, so any device
that can reach it gets the same fully-configured app. Run it once on the
machine that hosts your stream, then open the UI anywhere.

**On the host machine**, build once and serve everything from a single port:

```bash
npm run serve
```

**On any other device** — laptop, phone, tablet — open:

```
http://<host-machine-ip>:8081
```

Everything is already synced: connected accounts, commands, actions, alerts,
XP. Nothing needs configuring twice, and closing the tab changes nothing.

A few things worth knowing:

- **Log in to platforms once, on the host.** OAuth redirect URLs are registered
  per-origin, so signing in from `http://192.168.1.50:8081` would need that
  exact URL added to your Twitch app. Do the login once on the host machine and
  every other device inherits the session, because the tokens live server-side.
- **Prefer `npm run serve` over `npm run dev` for this.** In dev the UI is on
  port 5173 and the API on 8081 — two different origins, which means two
  separate `localStorage` buckets and a second Twitch redirect URL to register.
  The single-port build avoids all of it.
- **Shared config lives on the server** (client IDs, channels, commands,
  alerts). Only per-display preferences stay device-local: theme, font sizes,
  chat chrome. That is deliberate — two overlays on two monitors should be able
  to look different.
- **Firewall:** Windows will likely prompt the first time something connects
  from another machine. Allow it on private networks.
- **Switch sign-in on before it can be reached from outside your home**
  (Settings → Sign-in). Until then there is no authentication: anybody who can
  reach the port has all of it. With it on, only you and the moderators of your
  Twitch channel can open the dashboard and the docks, and pages in OBS show
  with a page key in their links. Set `HOST=127.0.0.1` to restrict it to the
  host machine only.
- **Signing in with Twitch comes back to the address it was opened at**, so
  every address you or your moderators use — `http://192.168.1.50:8081`, a
  public address in front of the app — has to be added to your Twitch app's
  OAuth Redirect URLs (dev.twitch.tv → Your Console → Applications).

To point a dev-mode UI at a server on another machine, append
`?server=ws://<host-ip>:8081` to the URL.

## Connecting a separate bot account

Twitch authorises whichever account your browser is already signed into, so
clicking "Connect Bot" in the same window tends to reconnect your main account.
The login always shows Twitch's consent screen (`force_verify`), and warns
if the returning account is the one already connected as main — but the browser
session is still the thing that decides.

The reliable way, which the server architecture makes easy:

1. Open the app in a **private / incognito window** — a separate cookie jar, so
   it has no Twitch session.
2. Sign in to Twitch there as the **bot** account.
3. Go to Connections and click **Connect Bot**.

Because credentials live on the server, your normal window will show the bot as
connected straight away. Close the private window; nothing was stored in it.

The same trick works from a second device — a phone signed into the bot account
can connect it, and the host picks it up.

## OBS setup

Point OBS browser sources at the server:

| Source | URL |
|---|---|
| Chat dock | `http://localhost:8081/?mode=dock` |
| The stream (every layer, chat included) | `http://localhost:8081/?mode=canvas` |
| Alerts only | `http://localhost:8081/?mode=alerts` |

Copy these from their screens in the app rather than typing them: once sign-in
is on, the pages OBS shows carry a page key in their links, and the dock signs
in like any browser.

The chat on stream is a layer on a layout, with its own settings on the
Overlays screen, so it changes with the overlay profile like everything else.
The standalone chat page (`?mode=overlay`) is retired and draws nothing.

Stream tags are also mirrored to plain text files, so a **Text (GDI+) → Read
from file** source works with no browser at all:

```
data/tags/latestFollower.txt
data/tags/topDonation.txt
```

Or over HTTP at `http://localhost:8081/tags/latestFollower.txt`.

### Live TikTok counters

While connected to a TikTok live, two more files are kept up to date the same
way — no configuration needed, just point a text source at them:

```
data/tags/tiktokViewers.txt    current viewer count
data/tags/tiktokLikes.txt      cumulative likes for the stream
```

Writes are throttled to once a second, because likes arrive many times per
second on a busy stream.

---

## Layout

```
start.js          starts the server (what npm start, the tray and the
                  installed copies run)

server/           headless service — the whole application
  core/           event bus, atomic store, queues, logging
  engine/         commands, cooldowns, conditions, steps, alerts, tags,
                  layouts, profiles, backups, the updater
  platforms/      twitch, tiktok, youtube (chat and stream), discord (and
                  voice), obs, spotify, droidcam, tts
  leveling/       unified XP + identity linking
  api/            REST + WebSocket hub, sign-in
  scripts/smoke.js  end-to-end test, no network needed — runs scripts/smoke/,
                    a file per part of the app, on one engine, in order

shared/           code both sides run: wire protocol, style presets, looks,
                  layer conditions and motion, dock built-ins, guides,
                  pixel avatars

web/              config UI, dock and overlays
  App.tsx         shell and navigation
  components/     screens (views/), layers, panels, overlays
  hooks/          thin client over the one server socket

tray/             the Windows tray app (Rust)
installer/        the Windows installer (Inno Setup), the Linux install.sh and
                  the AppImage start
scripts/          the release builds: portable, installer, AppImage, update
                  package, Termux install, version bump
docs/             ARCHITECTURE.md and the README's pictures
```

How the parts fit together is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Testing

```bash
npm --prefix server run test
```

Boots the engine with stub platforms, pushes synthetic chat and events through
the bus, and asserts on the results — permissions, cooldowns, condition
branching, variable interpolation, event filters, tag updates and the
recursion guard. No network, no OBS, no browser.

### Developing

```bash
npm run dev
```

Runs the server on `:8081` and the UI on `:5173`, reloading as you edit.
It has no updater; keep a development copy up to date with git.

---

<p align="center">
  <img src="docs/readme/sig.png" alt="Simon Systems · Design · SimonDesigns · SS-APP // SimonSays" width="100%">
</p>
