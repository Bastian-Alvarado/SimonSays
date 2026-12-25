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
  - who followed, subscribed, gave, raided or moderated in the last stream, by
    name, for its end credits, until the next stream begins;
  - counts of what they did — when they were first and last seen, messages
    per platform, streams they took part in, bits, subs, gifts and Super
    Chats, giveaways won. Counts, not the messages themselves;
  - the most recent chat messages and events, for the chat dock and the
    events list;
  - a small copy of each TikTok viewer's profile picture, deleted once they
    have not been seen for a week, and never in a backup;
  - questions, game requests, song requests (who asked for what: the ones
    waiting and the last 50 played), giveaway entries and the players list;
  - quotes: what somebody said and you or your moderators chose to keep, with
    their name and who saved it, until you delete it;
  - who was warned in your Twitch chat, why and by whom, for the days you set;
  - the mod log: the last 200 bans, timeouts and kicks on Twitch, in Discord and
    on TikTok, with who did it and why where the platform says; the same is
    written in the Discord channel you choose for it, if you choose one;
  - with the chat filter on, the last 60 messages it took down and who wrote
    them, in memory only: gone when the app restarts, and never in a backup;
  - from Discord, members' ids, names and roles, where role menus, role
    sync, welcome messages or the call overlay need them.
- **Your streams:** when each one ran, and its chapters and highlights.
- **Who signs in to the dashboard**, once you switch sign-in on: you and your
  moderators — their Twitch name and id, when each was last seen, and the
  token Twitch gave them, kept on the server and never in a backup — and a
  record of what each moderator changed from the dashboard (the last 500
  changes, also never in a backup).
- **Who signs in to the community page**, once you switch it on: each
  viewer's platform, account id and name, how they signed in and when. A
  sign-in ends by itself after 30 days (7 for a code), is kept
  as a fingerprint of its key, and is never in a backup. Viewers you turn
  away from the page are listed by platform, id and name until you let them
  back. So is whoever is banned in your Twitch, YouTube or Discord chat while
  the page is on, until the ban ends or you let them back (there is a switch
  for it); Twitch is asked every 10 minutes which of those are still banned.
  A viewer who asks to be left out of the leaderboard is listed by
  platform and id until they change their mind. Both lists are in backups. Signing in with Twitch or Discord asks only who they are: the token
  Twitch or Discord sends back is checked once and not kept.
  While the page shows game requests, anybody who opens it can read the words
  of the most voted posts in your Discord requests channel, without who wrote
  them; there is a switch for it on the Community page screen.
  A game request made on the page is posted by your bot in your Discord
  requests channel with the viewer's name and platform, and the request
  board keeps which signed-in viewers voted for each one. A viewer who
  links another account there is checked the same way, and the two are kept
  as one person, as when they link in chat. A code can also be left as a
  comment on your latest YouTube video, where anybody can read it until its
  writer deletes it. While a viewer waits for that, SimonSays reads the newest
  comments on that video through your own YouTube connection and keeps none
  of them.

## What leaves your computer

Only what a feature you turn on needs, sent straight to that service:

- **Twitch, YouTube (Google), Discord and Spotify**, once connected: reading
  chat and events, and doing what your actions ask — posting, changing a
  title, giving a role, playing a song. When a viewer types
  !followage, Twitch is asked since when they, or the person they name, follow
  your channel; the answer is said in chat and not kept. While you are live, Twitch
  is asked when your next ads are. The stream schedule and days off you write here go to
  Twitch, which shows them to anybody. Warning somebody in chat sends Twitch who and
  why; SimonSays keeps their name and the reasons for as many days as you set (30 at
  first, 90 at most), so your moderators know it is not the first. The chat filter, once on, asks Twitch,
  YouTube or Discord to delete the message, or to time its writer out. The channel point rewards you make here, and
  what viewers redeemed and still waits, stay on Twitch: SimonSays shows them
  without saving a copy. In a versus, Twitch is asked for the profile picture of a player
  written with an @, or of one who has been in your chat. A song request sends Spotify the
  words typed, never who typed them.
- **Your own Google Drive**, once you connect it for copies: one file with your
  setup, your uploads and what is listed above about your viewers and streams,
  without the sign-ins and keys of your accounts, the recent chat and events,
  who signs in, or what moderators did. SimonSays can see only the files it put
  there, keeps as many as you choose and removes the older ones. Disconnecting
  leaves the copies in your Drive, for you to delete. What you typed into your
  actions goes with them: Discord webhook addresses, and any key in a web request step. The same file goes to a
  folder, if you choose one, and that stays between your own devices.
- **TikTok LIVE**, through Euler Stream (eulerstream.com), the signing
  service the TikTok connection relies on. It sees which TikTok LIVE is being
  connected to.
- **TikTok** itself, when you check an @handle to link somebody's account:
  the @handle you typed.
- **VDO.Ninja**, if you use remote players: the players' video goes through
  it, and the server asks it whether each seat is live.
- **StreamElements and Streamlabs**, if you connect them for tips: your token
  for each, to be told of the tips you get. **Ko-fi** is sent nothing: it sends
  each tip to your community page's address. Of a tip, SimonSays keeps the name,
  the amount and the message; the e-mail, the postal address of a shop order and
  the payment's number that come with it are never saved. One marked private is
  shown without its name or message.
- **Google Gemini**, only if you choose Gemini as the text-to-speech voice:
  the text to be spoken.
- **jsDelivr**, for the emoji pictures on welcome cards, asked for by the
  emoji's code.
- **Pictures** from the addresses you give (Discord pages, welcome cards),
  and avatars and emotes from the platforms' own image servers.
- **OBS and DroidCam**, on your own network.
- **Twitch and Discord**, when a viewer signs in to the community page with
  them: what they sent back, to check who it is.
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
- delete a message, time out or ban its sender, or lift a ban made here, when
  you or a moderator press for it in the chat dock (it keeps the banned
  channel's name and id with YouTube's id for the ban, up to 300, to be able to
  lift it);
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

The community page sets its own two, only for a viewer who signs in:
`__Host-viewer`, which says which sign-in a browser is, and `__Host-code`,
which holds a sign-in code for its ten minutes. No script can read them and
they go only to the page's own address. Unless you switch it off, the page's
leaderboard shows anybody who opens it the names of the top viewers by level,
points and streams in a row, and nothing else of them; people who only talk in
your Discord server can be among them. Any viewer can sign in and hide
themselves from it. Unless you switch it off, it also shows anybody
your last stream (title, games, length, the VOD, clips and songs), with nobody's
name in it. Their achievements are counted from what the app already
keeps, plus how many of their game requests were played and how much they
bought in the shop, and only they see the list. Unless you switch it off, a
new one is announced in chat while you are live, by name; not for anybody
hidden from the leaderboard. The page shows each viewer what it
keeps of them, and lets them sign out on every device; the levels, points
and streaks it shows come from chat, and are deleted by the streamer as
below.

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
- **The community page**: a viewer signs out on every device from the page,
  or by typing !signout in chat; you can sign anybody out on the Community
  page screen.
- **Quotes** are deleted one by one on the Quotes screen, and somebody's
  **warnings** are forgotten on the Twitch screen.
- To delete everything, stop the server and delete `data/` (and `assets/`).
- To end the app's access to an account, remove it on that platform: the bot
  from your Discord server, and the app from your connected apps on Twitch,
  Google and Spotify.
