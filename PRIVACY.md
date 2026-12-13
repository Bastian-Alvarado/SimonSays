# Privacy

SimonSays is software you run yourself, on your own computer or on a spare
PC or phone on your network. There is no SimonSays account and no SimonSays
service behind it, and it sends nothing to the people who make it: no
analytics, no crash reports, no tracking of any kind.

## Who is responsible for the data

Whoever runs it. Each copy keeps its data on the machine it runs on, and the
streamer running it decides what it connects to. That makes the streamer
responsible for their viewers' data under the rules where they stream (the
GDPR in the EU, for example). The authors never see any of it.

## What it keeps, and where

Everything is in two folders beside the server — `data/` (settings and
records) and `assets/` (the pictures, sounds and fonts you upload) — and in
`.env`, if you put sign-ins there.

- **Your sign-ins:** the keys and tokens for the platforms you connect. The
  server keeps them; they are never sent to a browser, and backups leave
  them out.
- **Your setup:** commands, actions, alerts, layouts, themes, Discord
  messages and every other setting.
- **About your viewers**, from the chats and events of the platforms you
  connect:
  - their names and account ids on each platform, and which accounts are one
    person, when they or you link them;
  - levels, XP, points and what they bought with them;
  - counts of what they did — when they were first and last seen, messages
    per platform, streams they took part in, bits, subs, gifts and Super
    Chats, giveaways won. Counts, not the messages themselves;
  - the most recent chat messages and events, for the chat dock and the
    events list;
  - a small copy of each TikTok viewer's profile picture, deleted once they
    have not been seen for a week, and never in a backup;
  - questions, game requests, giveaway entries and the players list;
  - from Discord, members' ids, names and roles, where role menus, role
    sync, welcome messages or the call overlay need them.
- **Your streams:** when each one ran, and its chapters and highlights.
- **Who signs in to the dashboard**, once you switch sign-in on: you and your
  moderators — their Twitch name and id, when each was last seen, and the
  token Twitch gave them, kept on the server and never in a backup — and a
  record of what each moderator changed from the dashboard (the last 500
  changes, also never in a backup).

## What leaves your computer

Only what a feature you turn on needs, sent straight to that service:

- **Twitch, YouTube (Google), Discord and Spotify**, once connected: reading
  chat and events, and doing what your actions ask — posting, changing a
  title, giving a role, playing a song.
- **TikTok LIVE**, through Euler Stream (eulerstream.com), the signing
  service the TikTok connection relies on. It sees which TikTok LIVE is being
  connected to.
- **TikTok** itself, when you check an @handle to link somebody's account:
  the @handle you typed.
- **VDO.Ninja**, if you use remote players: the players' video goes through
  it, and the server asks it whether each seat is live.
- **Google Gemini**, only if you choose Gemini as the text-to-speech voice:
  the text to be spoken.
- **jsDelivr**, for the emoji pictures on welcome cards, asked for by the
  emoji's code.
- **Pictures** from the addresses you give (Discord pages, welcome cards),
  and avatars and emotes from the platforms' own image servers.
- **OBS and DroidCam**, on your own network.
- **GitHub**, once a day, to see whether a newer version of SimonSays is out
  (and when you press Check for updates in Settings → About). Only when you
  choose to install an update does it download the new version from GitHub,
  and any packages that version needs from npm (registry.npmjs.org).

Each service handles what it receives under its own privacy policy.

## YouTube

SimonSays uses the YouTube API Services. Once you connect your channel, it
uses the access you grant to:

- read your channel's name and id, and find your live broadcast;
- read your live chat: viewers' channel names and ids, their messages, Super
  Chats, Super Stickers and memberships;
- post messages in your chat, and time out or ban viewers, when your commands
  and actions ask for it;
- change your stream's title and category, when you ask for it.

What it keeps of that is listed above, under what it keeps about your
viewers. It stays on the computer running SimonSays and is not shared with
anyone, the authors included. Google's own handling of your data is covered by
the Google Privacy Policy (http://www.google.com/policies/privacy).

You can take away SimonSays's access at any time on the Google security
settings page (https://security.google.com/settings/security/permissions).
Signing out of YouTube in SimonSays deletes its YouTube sign-in at once; to
delete what it kept about your viewers too, see Deleting below. A viewer who
wants their data deleted asks the streamer whose copy holds it.

The details for a bug report (Settings → About → Report a problem) are not
sent anywhere: they are copied for you to read, change and paste yourself,
with keys, passwords, your accounts' names and your folders taken out.

## Cookies

One, and only once somebody signs in: `ss_session`, which says which
sign-in a browser is. No script can read it, and it goes only to your own
copy of the app. Otherwise the dashboard keeps a few preferences in the
browser — the colour theme, which server to talk to — and they stay on that
device. There are no
ads, no analytics and no outside scripts, and the fonts ship with the app.

## Keeping it private

- Until you switch sign-in on (Settings → Sign-in), anybody who can reach the
  dashboard has all of it. Keep it on your own network until then, and switch
  sign-in on before it can be reached from anywhere else. It also asks search
  engines not to index it, but that is a request, not a lock.
- The links you put in OBS carry a page key, which shows your stream without
  signing in. Keep them as privately as a password, and make a new key in
  Settings → Sign-in if one gets out.
- A backup is a file you download, with the sign-ins left out on purpose.
  It still holds your viewers' data, so keep it as privately as the app.

## Deleting

- **Levels & XP** can forget people after 3, 6 or 12 months away — those with
  a single account and no points to spend. It is off unless you choose it.
- To delete everything, stop the server and delete `data/` (and `assets/`).
- To end the app's access to an account, remove it on that platform: the bot
  from your Discord server, and the app from your connected apps on Twitch,
  Google and Spotify.
