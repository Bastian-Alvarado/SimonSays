# Changelog

Newest first. Versions are **major.minor.patch**: patch for fixes, minor for something new, major for something you must redo (an old backup that won't load, a removed feature, signing in again). The app shows its version under Settings → About.

## [4.2.0] — 2026-12-25

- Versus scoreboard: two people or teams on stream with their names, pictures, points, round and best of how many. Run it from the new Versus screen, the dock, chat (`!vs Ana vs Beto`, `!vs ana`) or actions. In every theme, in three shapes, with triggers for a point and for a win.
- Winner screen: when somebody wins the versus, their picture, name and score fill the overlay for a few seconds with confetti. The whole screen or a band across it, in every theme. Set it up on the Versus screen.
- Tournament: a small bracket for 3 to 8 people, on its own screen. Each match goes to the versus scoreboard with one button and the winner moves on by itself. The bracket has its own overlay layer, which steps aside while a match is played, with dock buttons, `!vs next`, action steps and a trigger for whoever wins it.
- The omnibar can leave the screen: a layout's omnibar takes breaks (so long on screen, so long hidden) and comes back early for a new follower, sub, raid or tip. Hide and show it yourself with a dock button or an action, and let other layers go with it. In the overlay editor, on the omnibar layer.
- Trying an alert uses the names of people who really followed, subscribed or gave on your stream, a different one each time you press Replay. Whoever you ban is left out.
- Fixed: when TikTok takes somebody out of the chat, their messages leave the dock too.

## [4.1.0] — 2026-12-24

- **Log out of Twitch and back in once** on the Connections screen after updating: writing your schedule and the mod log need it.
- The overlay editor no longer lags, and works on a phone: full screen, tap to pick a layer, drag it, zoom with two fingers, and undo.
- Drafts in the overlay editor: with Draft on, what you change waits until you press Put on stream. Off by default.
- On the PC, the editor has undo and redo, Delete, and copy and paste of layers, also into another layout. Layers can be given a name.
- The dock no longer lags in a fast chat, and says when it has lost the server, or when Twitch, OBS or another platform drops.
- In the dock's chat: moderate YouTube messages like Twitch's, open links after seeing the site they really go to, and spot the messages that mention you. The Chat tab counts what waits there.
- "This device" in the dock: which tabs show, their order and the size of the words, for that phone or computer only. Buttons are bigger on phones and tablets.
- Dock buttons light up while their thing is on, show live numbers, and turn red with the reason in words when something fails.
- A dock button can do something else on a double tap, a triple tap or holding it down, and can ask for a second tap first. Those that end the stream or reset something ask from the start.
- Dock buttons are moved, changed and added from the deck itself with the pencil. There is a search in Dock Actions.
- Sound faders in the dock: the volume, the mute and a moving level for every OBS source that makes sound.
- Stream guard: a warning in the docks when you talk into a muted mic, frames are lost, the connection drops, the disk fills up or OBS stops answering. Settings in Connections, under OBS.
- Tips from Ko-fi, StreamElements and Streamlabs, for your alerts, actions, goals and end credits. It only reads them: the money never goes through SimonSays. Ko-fi needs the community page switched on.
- Chat filter for links, banned words, repeated messages, capitals and too many emotes, in Setup → Chat protection. Off until you turn it on. `!permit name` lets somebody post links.
- Panic button for when chat is attacked: it hides chat on stream, stops text-to-speech, holds alerts, turns the filter on and closes Twitch's chat to people who do not follow you. Pressing it again puts everything back.
- Copies of everything somewhere else, every day: your own Google Drive, a folder on a computer, or another drive. Your sign-ins are never in them. In Settings, under Data.
- Write your stream schedule in SimonSays, on the Twitch screen, and it goes to Twitch: weekly streams, dates, skipping one, and days off.
- Your own replies when a song can't be added, one for each reason, in an action's Spotify step.
- Check my Discord, a button on Connections: it looks at the bot's permissions and at every channel, role and post your features use, and says what to fix.
- The mod log says who did it and why, on Discord and on Twitch, and also tells of kicks and of bans and timeouts lifted.
- Slash commands in Discord: /perfil, /puntos and /tienda (/profile, /points and /shop in English). Off until you switch them on, on the Points screen.
- The shop's post in Discord follows the shop when a reward or a price changes. What the bot answers privately is in English or Spanish, like the person's Discord.
- The Discord bot comes back by itself after a connection problem, and the go-live post is tried again until Discord answers. Connections says why when Discord refuses the bot.
- A message deleted in Discord disappears from the dock, the stream and the game requests too. Reaction menus are posted when you save them.
- Level and subscriber roles also reach whoever links Discord later or rejoins the server. Giveaway winners from Discord are pinged, and linked accounts enter only once.
- New invites for the bot ask for four more permissions: Create Events, Ban Members, Timeout Members and View Audit Log. A bot that is Administrator already has them.
- The community page shows Twitch's or Discord's own page before signing in, so a viewer sees which account it is and can switch.
- Fixed: color palettes showed gray squares, a source renamed in OBS kept its old name here, and a welcome with only a direct message was never sent.

## [4.0.0] — 2026-12-23

- **Log out of Twitch and back in once** on the Connections screen after updating: raids, ads, channel point rewards and warnings need it. So do moderators who want their warnings under their own name.
- The community page: a page of your own for viewers, a separate program on a port of its own, off until you switch it on (Community → Community page, with the setup steps). They sign in with Twitch or Discord, or with a code typed in chat on any platform.
- Signed in, viewers see their level, points, rank, streak and achievements, vote in polls, enter giveaways, spend points in the shop, ask questions, and request games or vote for them on the same board as Discord's.
- The page also shows your schedule, a top 10, your commands and the last stream (games, clips, songs, VOD). Each has its own switch, and anybody can hide themselves from the top 10.
- Viewers link their other accounts on the page, and their levels and points are added together. With no stream on, YouTube viewers leave the code as a comment on your latest public video.
- You and your moderators can sign a viewer out or turn them away. A ban in Twitch, YouTube or Discord chat closes the page to them too, on every account they linked.
- Achievements for streams, streaks, messages, level, linked platforms, giveaways and more, none of them for money. New ones are announced in chat while you are live, and an alert or an action can answer them.
- Song requests: a screen and a dock tab with who asked for each song, to add, move, take off, skip or block. Set the longest song, how many each person may have waiting, and whether explicit songs are taken.
- Songs are found by name alone, or with the artist before or after it. A request that finds nothing says so.
- Text-to-speech can be paused, skipped and stopped, from the dock, the deck or an action. Its new screen shows what waits and sets the limits, links are left out, and blocked words are caught however they are spelled.
- Messages read with a Gemini voice are heard again, and wait their turn.
- Points in actions: a step gives or takes them, texts and conditions can use them, and a command can cost points, given back when nothing came of it.
- Points games in chat, each off until you turn it on: a bet against the app, a duel, and a group heist.
- Quotes: !cita says one, !nuevacita saves one, also as a reply to the message. They have a screen, a step, a dock button and an overlay layer.
- Counters of your own beside deaths, up to 20, changed from chat, actions or the dock, with an overlay layer.
- End credits: a layer that rolls everybody who was part of the stream, with the parts, headings and speed you choose.
- Twitch ads: how long until the next ones, on the Twitch screen, the dock and an overlay layer, with a snooze button, an action step, and a word to chat before and after (off at first).
- Channel point rewards made, changed, paused and deleted from SimonSays. What viewers redeem waits in the dock until it is marked done or its points are given back.
- Warn somebody on Twitch from the dock before timing them out, with the reason and how many they have had. After as many as you choose, the next can be a timeout by itself (off at first).
- Actions can start a raid or cancel it, start the stream in OBS, start, stop, pause or resume the recording, and be duplicated.
- New things set an action off: a giveaway opened, a question, a game requested, a step of the plan, a goal reached, a points game won, a heist started, ads and achievements.
- !uptime and !followage are built in. Turn each off or give it another word on the Commands screen.
- "Stream stopped" and "Recording stopped" come only when they did stop, so the stream plan and questions are no longer cleared early.
- Four checks a condition offered never worked and now do: whether the stream is live, the scene in OBS, the hour and the song's name.
- Whoever gives subs on Twitch gets the points the Points screen promises. Nobody got them before.
- About 100 texts that were only in English are in Spanish too, more screens fit a phone, an overlay that holds its 40 layers says it is full, and a stream that changes games keeps the one it began with.

## [3.6.1] — 2026-12-17

- Discord cards draw again when an uploaded font is a variable font (Oswald, for example) or cannot be read. One such font left every welcome and goodbye card out of its post.
- Names are drawn in any alphabet on welcome, goodbye and profile cards, and in the words on banners: decorated letters (𝓢𝓽𝔂𝓵𝓮𝓭, ツ, ꧁ ꧂), Cyrillic, Japanese, Korean, Arabic, ł and ş. Missing letters come from the fonts of the computer SimonSays runs on; none are downloaded.
- Long names are drawn smaller to fit the card instead of running off it. Joined emoji (❤️‍🔥) draw too.
- TikTok's own emojis show as emojis in the dock, on stream and everywhere else, instead of as words like [heart] or [wave].

## [3.6.0] — 2026-12-13

- The dock has a second style, Minimal: one window, flat parts and the quieter Simon Systems colours, with everything still in it. Pick Regular or Minimal on the Chat dock screen; every dock, the deck page and the screen's preview change with it.
- TikTok profile pictures no longer go broken after a stream. SimonSays keeps a tiny copy of each viewer's picture (64 px, a couple of KB), checks it for changes at most once a day, after midnight, and deletes it once that viewer has not been seen for a week. A picture that is already gone shows the event's icon in the Events dock instead of a broken image.
- YouTube’s own chat emojis, like the pink waving hand, now show as pictures in the dock and on stream instead of their :code: words. SimonSays knows 57 of them; one it does not know yet still shows as its code.
- The dock’s Plan tab can add a step: type it and press Add for the end of the plan, or turn on Up next to put it straight after the current step. A moderator can add one too. A full plan says so, with how many steps it holds.
- The dock’s button back to the newest message says how many arrived while you were scrolled up again. It stopped counting once the dock held its 200 messages, so on a real stream it only ever said Jump to newest. Past the 200 it keeps it says 200+.
- Tapping a name in the dock (or on the Chat dock screen) opens who they are: when they were first seen, the streams they came to and their streak, their messages, level, points, what they gave and the giveaways they won, every account linked to them, and their last lines in the dock. Reply starts a message to them, as a tap did before, and a Twitch line has a Shoutout button. A moderator’s dock has it too.
- The dock tags somebody arriving, beside their name: “First time” on their first message ever, and “Back after 45 days” on their first after a month or more away, so you know who to greet. On Twitch it goes by Twitch’s own word on who is new to the channel, which covers the time before SimonSays kept a history; on YouTube, TikTok and Kick by the viewer history. Only in the dock, never on stream, and never for your own accounts.
- The chat box suggests as you type: an @ lists the people who talked lately, and a ! at the start lists your commands that are on and do something. Tap one, or press Tab for the first or the arrows for another; Enter still sends what you typed. Escape puts the list away. A moderator’s dock has it too, with the commands moderators may use.
- Replying to a YouTube viewer whose name already starts with @ no longer writes two.
- The dock’s chat has a filter: one platform, only what mentions you, or only questions, and both at once (questions from YouTube, say). Mentions go by your names on each platform, with an @ or without, and you can add others people call you. While it is on, a line above the box says what is shown, with a button back to everything; it is off again when the dock is reopened.
- Linking a TikTok account on the Role Management screen lists the people seen on your TikTok, with their pictures, found by name or @handle (fancy letters and accents do not matter). Somebody not seen yet can be added by their exact @handle or a link to their profile: it is checked on TikTok first, so a typo no longer links nobody, and capitals no longer keep it from matching their chat.
- Uploaded fonts are known by the family, weight and slant written inside the file: the Regular, Bold and Italic files of one family are one font, each drawn at its own weight. Layers saved with the old file-given names still draw.
- Fonts can be added several at a time, or as the .zip a font site hands out: the font files in it are kept, licences and previews are skipped, and a font file that cannot be used is named.
- Looks has a Fonts list: each family drawn in its own letters, its weights, a delete for the whole family, and a warning when it cannot draw accents, ñ or ¿ ¡. When two files share a weight, the one that draws more letters is used, on cards too.
- A font that is added or deleted draws on every open page, OBS's included, straight away, without a reload.
- A PNGtuber layer's faces work again: Add a face kept no row, as a face without its pictures yet was thrown away. Two faces can no longer share a name, and a new one never takes the name of one still there.
- Faces you named yourself on a PNGtuber layer ("gg", "rage") get a button on the Avatar & mic screen and are suggested in the "Avatar: show a face" step.
- The Avatar & mic screen no longer marks a webcam as a microphone, and the layer's picture buttons say what they do.
- The Avatar & mic screen can set both marks from your voice: press Set them from my voice, stay quiet, talk, then shout (or skip it), a few seconds each. The marks it finds show on the meter to check against your voice and are kept with Use these. It says when your voice was barely heard or is close to the room's noise.
- The Avatar & mic screen's moves fold into a group per avatar, with the built-in avatar's (and your house avatar's) open, and a search box once there are many.
- A PNGtuber layer can have a Talking softly picture and a Loud one, for the mouth a little open and wide open, used with your microphone when the layer has them.
- The PNGtuber screen is now called Avatar & mic, as it sets the microphone for the pixel avatar too and tries every avatar's faces and moves. Searching the menu for "PNGtuber" still finds it.

## [3.5.0] — 2026-12-05

- The Android app has the SimonSays look: the dashboard's windows, keys, colours and fonts, with a status panel that turns amber while starting and red when it stops.
- The dock and the dashboard open inside the Android app, full screen and already signed in; saving backups and choosing pictures work there too.
- On first start the Android app asks what the phone is for: running SimonSays, or just the dock of one that runs elsewhere, opened at the first of your addresses that answers.
- Opening the Android app starts SimonSays again when the phone did not after an update.
- A SimonSays on a port other than 8081 connects again when opened at its own address, without ?server= in it.

## [3.4.0] — 2026-12-05

- SimonSays for Android: SimonSays-Android.apk runs it on a phone with no Termux. Tap Start and open the address it shows; it brings its own Node, keeps running with the screen off, starts with the phone and updates from Settings → About. The Termux command is still there.
- The install guides lead with the simple install, the Windows installer or the Android app; the full guide for Linux, Termux and running from source follows, as it was.
- Report a problem names the Android app, with its version.
- The launcher no longer does nothing when it is started through another path to its own folder, as Android does.

## [3.3.1] — 2026-12-03

- A Pixel avatar layer drew nothing on the public edition once its example avatar (Sandwichxample) was deleted, and its “Drawn as” list showed your own avatar as if it were chosen, so choosing it changed nothing. Such a layer now draws your first pixel avatar, and the list shows what it really draws.

## [3.3.0] — 2026-12-03

- Stinger transitions that live in OBS. With Omnilayer, switching can now be Behind a stinger in OBS: add your stinger video to the Omnilayer scene as a Media Source at the very top, choose it on the Layouts screen with its cut point, and going live plays it, changes the layout at the moment it covers the screen, and hides it again at its end. A command or deck button can ask for it with the Omnilayer step.
- The OBS scene step can name a transition for that one switch, such as your Stinger; OBS goes back to its usual transition once it ends.
- A pixel avatar can do up to 64 things instead of 40, and hold up to 8 MB instead of 2, so one can be animated frame for frame.
- A pixel avatar can be drawn bigger than 100 by 100 pixels, up to 200 by 200, so a character drawn bigger keeps every pixel. Its room to be kept grows with it. The Pixel avatars tab draws, edits and exports it at its own size.
- Sharing layouts as a file now takes along the pictures, videos and fonts you uploaded that they use (a choice in the Share menu, on by default), so they look the same on the other side, styles and custom CSS included. Adding such a file puts them in your uploads first, never over one that is there.
- Anton and Oswald come with the app, for any layout, text layer or chat.
- PRIVACY.md now says that the app asks GitHub once a day whether a newer version is out, and that installing an update downloads it from GitHub and npm. It no longer says the app has no website: the SimonSays site now has the policy as a page of its own, in English and Spanish.
- TERMS.md: terms of use, with the platforms' own terms you agree to when you connect them (for YouTube, the YouTube Terms of Service, as its API rules ask). PRIVACY.md has a YouTube section: what the connection reads and does, the Google Privacy Policy, and how to take its access away. Both are pages on the SimonSays site too.

## [3.2.0] — 2026-11-15

- A new look for the dashboard and the docks: a control console, with a bar across the top that says whether you are on air, a numbered menu, windows with title bars, readouts for the live numbers, and pages that use the whole screen (Stream plan, Game and People on stream sit in two columns on a wide one). Dark and light both have it, and the accent colour is still yours to pick. What your viewers see on stream has not changed.
- Two new dashboard themes under Settings: Zerotype and Zerotype Night, in cream, cobalt and vermilion.
- The chat dock's look is now CHAT.LOG: one line per message, a tag for the platform, a second tag for the top rank (HOST, MOD, VIP, SUB), and names in softer colours that stay readable. A dock you had already set up keeps its settings until you press Use the default look on the Chat dock screen.
- The dashboard says when it has lost the server, or is still getting your setup from it, instead of looking signed out and empty. The bar over the overlay editor says Not connected: not saved, not All changes saved.
- Fixed: an overlay edit made while the connection dropped was lost without a word. It is now kept on the page and sent once the server is back.
- Fixed: on a slow connection a dashboard could be dropped and started again every 30 seconds, for ever. What the server sends is now squeezed to about an eighth, and a page still receiving is left to finish.
- Fixed: chat set to hide after a while left at about half that time, and stayed far too long when the computer's clock and the server's disagreed.
- Fixed: with SimonSays on another device (a phone, a mini PC), a bot account logged out could not be logged in again. The streamer, signed in, can now do it from any device; with sign-in off it stays on the computer SimonSays runs on.
- Something the server refuses now says so on the screen, where before some buttons did nothing.
- Under the hood: two libraries are on their fixed versions (one high and one moderate advisory, neither reachable from the app).
- DroidCam has dock buttons of its own: light on / off, focus, zoom in and out, back to 1x, brighter and darker, lock exposure, switch camera and mic on / off. Zoom and brightness can be pressed again and again, and each press adds up.
- Overlays, alerts and the other areas can each keep up to 50 profiles instead of 12, and one past that says so instead of failing in English; a backup with more than that keeps every one.

## [3.1.0] — 2026-10-27

- On Linux, SimonSays-Linux-x64.tar.gz brings everything it needs, Node included: unpack it and run ./install.sh, with no sudo. It installs just for you, runs as a service that starts by itself (stopped with systemctl --user stop simonsays), takes another port when 8081 is in use, and on a computer with no screen listens on your network so you can open it from another device. Your things stay in ~/.local/share/simonsays, apart from the program; uninstall.sh keeps them unless you add --purge.
- For a Linux desktop, SimonSays-x86_64.AppImage: one file to double-click. It opens a window to stop it from and the dashboard in your browser, and keeps your things in the same place, so a newer AppImage finds them.
- On an Android phone with Termux, one command installs SimonSays (the command is on the SimonSays website): the release checked as it arrives, a port of its own, and starting when the phone boots. It never touches a SimonSays already on the phone.
- Installed Linux copies update themselves from Settings → About like Windows ones, with a package made for Linux.
- Fixed: on Windows, closing SimonSays.cmd's window, or Ctrl+C in it, stopped the server without saving what it had not saved yet. Every way of stopping it now lets it save and say goodbye first.
- Fixed: updating a copy from a zip or git on a phone could fail with "npm ci can only install packages when your package.json and package-lock.json are in sync": it now installs anyway, keeping to the lock where it can.

## [3.0.0] — 2026-10-26

- **After updating:** nothing to redo. A copy from a zip or git keeps everything in its own folder, as before, and keeps updating from Settings → About. To move to the installer instead: close the old SimonSays, run SimonSays-Setup.exe, and in its first setup choose Bring in my existing SimonSays with your old folder. Your layouts, commands, accounts and pictures come with it, and the old folder is left as it was. On Linux and Android phones nothing changes.
- An installer for Windows: SimonSays-Setup.exe puts SimonSays on the computer with everything it needs, Node included, with no administrator asked for. It adds SimonSays to the Start menu (and, if you tick them, to the desktop and to start with Windows), and it runs from an icon in the tray: open the dashboard, restart, find the logs, start with Windows, quit. Installing a newer one over it, or uninstalling it, first stops SimonSays cleanly, and neither touches your things; uninstalling asks before deleting them, and says No unless you choose Yes.
- An installed copy updates itself from Settings → About like any other: each release carries a package made for Windows, with everything it needs in it, so an update never needs npm on your computer. Your data is backed up first, and if the new version will not start, the app goes back to the one you had.
- A new install starts with a short setup: your language, bringing in a SimonSays you used before, who can open the dashboard (only this computer, which is where an installed copy starts, or your phone and other devices too), and OBS, found from its own WebSocket settings, its password used only when you say so and never shown. Then on to the setup steps for your platforms. Every question can be skipped, and a copy that already has your things never sees it.
- Automatic backups, under Settings → Data: everything in your data (layouts, commands, accounts, settings) copied once a day, before every update, and whenever you press Back up now, with the newest 7 of each kept on your computer. Any of them can be put back; what was there is kept as a backup first, so that can be undone too. Pictures you uploaded are not in them.
- The installer asks English or Spanish each time, and SimonSays starts in the one you chose: the tray’s menu and the first setup too.
- Settings → About → Your things says which folder your data, pictures and settings are kept in. A copy put on the computer by the installer (coming in this version) keeps them in your own app-data folder (AppData → Local → SimonSays on Windows), apart from the program, so reinstalling or uninstalling it keeps them; a zip or git copy keeps them in its own folder, as before.
- Bring in my existing SimonSays, under it: paste the folder of a copy you used before and it says what is in it (how many layouts, commands, actions and alerts, which accounts were signed in), then copies its data, pictures and .env into this one, keeping what was here in a backup. The app restarts for a few seconds to do it.
- Under the hood: a dependency of the welcome-card drawing is on its fixed version (a moderate advisory, which the app could not reach), and React, Vite and PostCSS have their latest small fixes.

## [2.4.0] — 2026-10-25

- Overlays → the profile menu has New from a template: SimonSays Casual — every scene ready in the SimonSays look (starting, in game, just chatting, BRB, ending, 16:9 and 4:3 game, co-op and 4 players, each with its vertical side), as a new profile, in the dashboard’s language. Nobody’s content comes with it: the default avatar, no pictures, and no OBS sources, timers or scenes picked, for you to choose.
- A new install, and every new overlay profile, starts with the omnibar on and one message slot — “Go to the omnibar tab to modify what appears here!” — so an omnibar layer shows something and says where to change it, instead of nothing.
- Overlays → layouts can be shared as a file: Share, beside New layout, downloads this layout or every layout of the profile, leaving out what is yours unless you say otherwise (the OBS sources, timers and scenes picked, which avatar it draws, pictures you uploaded). Add from a file puts somebody’s layouts in this profile as new ones, and New from a file in the profile menu makes them a profile of their own. Nothing that is there is ever replaced.

## [2.3.2] — 2026-10-25

- The overlay editor’s layout settings — name, size, typeface, accent, background and custom CSS — fold to one line showing the name, size, accent and background, remembered in that browser.
- Syncing someone’s Discord roles from Role Management says why when it fails, under their name, instead of failing silently.
- The overlay editor’s list of layers scrolls on its own, about eight rows tall, so the layers to add stay in reach without scrolling the page; a layer picked on the canvas is brought into view in it. (On narrower screens, where a layer’s settings open inside the list, it grows as before.)
- The vertical side of a layout can have groups of its own: group, ungroup or reorder layers on the vertical side and the horizontal side’s groups and order stay as they were. Until you do, the vertical side follows the horizontal one; “Use the horizontal groups” makes it follow again.

## [2.3.1] — 2026-10-25

- The Roadmap’s next major is 3.0.0 The easy install update; The kick update moves to 6.0.0.
- Connections → Discord has an Invite the bot to a server button: Discord’s own link, made from your Client ID with the permissions the bot needs, instead of the Developer Portal’s URL Generator.
- With sign-in on, a backup can be restored from any device you are signed in on as the streamer, not only from the computer the app runs on. With sign-in off it still stays on that computer, and the message says how to change that.
- Making a new owner key now also lets go of any connection opened with the old one, as it already ended the sign-ins made with it.

## [2.3.0] — 2026-10-18

- The dock can show the stream: a TV button by its tabs puts Twitch’s own player at the top (beside the tabs on a phone held sideways), switched on per device and off until you do. The picture comes straight from Twitch, so it costs your computer and the server nothing.
- Held sideways, or in a wide window at a desk, the stream sits beside the panels at 16:9 with no bars, and a handle between them sets how wide it is (remembered per device); held upright, the dock’s tab bar has the full-screen and keep-awake buttons on a phone too.
- Under the stream, beside the panels: a line with how long you have been live, the title and category, and how many are watching; and, where there is room, a second panel (Actions, Plan, Questions or Events, picked per device), so the chat on the right and the deck under the stream show at once. The deck there folds into a wide grid on a desk too, so its buttons stay big in a short space.
- In the dock, a name with no colour of its own (or with name colours off) takes its platform’s: Twitch the accent, TikTok white, Discord a washed-out blue, YouTube a brighter red.
- A chat layer’s Name colours is now a choice: the layout’s, the platform’s (as in the dock) or their own (else the platform’s), and it works on looks that only know their accent, such as SimonSays Casual’s.

## [2.2.2] — 2026-10-16

- The Roadmap’s 4.0.0 The community update plans TikTok viewers signing in with TikTok, through its official Login Kit.
- The Roadmap’s 3.0.0 The kick update says it will need a public address or domain: Kick sends chat and events only to an address on the internet, and they come straight to you.
- Settings → About → Report a problem copies the details a bug report needs (version, system, platform states, latest errors) with keys and your accounts’ names taken out, and shows them to read and change before you paste them anywhere.
- Bug report forms on GitHub, in English and Spanish, and SECURITY.md for reporting a way in privately.
- The README downloads SimonSays.zip from the latest release, points to the website, and no longer says macOS.

## [2.2.1] — 2026-10-15

- YouTube chat costs a fraction of the daily allowance: the app now keeps one connection open and YouTube sends messages as they are written, where before it asked every seven seconds — about 2,600 of the day’s 10,000 units an hour, so chat could stop after three or four hours of streaming. If YouTube refuses the connection, or keeps closing it within moments, the app goes back to asking every seven seconds for that broadcast. The Connections screen says which it is doing.
- The Roadmap plans five more major updates: 5.0.0 The creators update, 6.0.0 The easy install update, 7.0.0 The automation update, 8.0.0 The insights update and 9.0.0 The on-the-go update, each with what it is planned to bring.

## [2.2.0] — 2026-10-15

- Pixel avatars start plainly: with none yet, the tab offers three ways in — an example, a picture you already have (read in its own colours, the importer open), or an empty grid to draw — and a file, instead of a closed dropdown.
- Drawing is quicker: the pencil and eraser come 1, 2 or 3 pixels wide ([ and ]), the right button rubs out with any drawing tool, Alt and a click picks a colour, Ctrl and the wheel zoom on the pixel pointed at, and Space (or the middle button) and a drag moves around the drawing. Each tool shows its key, and a Keys and mouse list (?) has them all.
- The colours are right over the canvas: the one drawing with, the last ones chosen, and all of them a press away. The colours column now sits beside the canvas on a laptop too, not only on the widest screens.
- The head line is moved by dragging it on the drawing, and the boxes kept the right way round when mirrored, and an outfit’s own face box, are drawn on the drawing, instead of typing row numbers and x0, y0, x1, y1.
- A new pixel avatar can start with a simple character already drawn — a head on a body, talking and blinking — to change rather than start from nothing; or from an empty grid, as before.
- “Getting it ready” over the drawing says what a new avatar still needs to come alive — drawn, the head line placed, a talking face, a blink, and the front view for one that turns — each a press away, with how many are left once it is put away.
- The avatar is shown alive in a corner over the drawing while you draw, talking at a press; it moves to the other corner or out of the way.
- The list of outfits, faces, extras, hats and things it does folds by group, with how many each has and a line on what it is for; a colour’s settings say what they do under them, not only on a hover.

## [2.1.2] — 2026-10-14

- A stream no longer stays “live” for days when its end was missed — OBS crashing, its connection dropping or the app restarting mid-stream. A stream on is checked every few minutes: with OBS, whether it is still streaming; without OBS, whether Twitch still has the channel live; and with neither, a stream nothing has happened in for six hours is over from its last message. One found over long after it ended is kept as ending when it was last known to be on, not as days long, on home, the Streams screen and the recap.
- A stream OBS is already sending when the app connects to it is counted from then, instead of not at all.
- TikTok chat no longer comes in twice. Two connections to TikTok could open side by side (pressing Connect while the app was already looking, or OBS going live during a look), so every message came in twice, and the one left behind kept going after Disconnect. Now there is only ever one, Disconnect really stops it, and a message TikTok sends again shows once.
- TikTok is looked for only while OBS is streaming. Twitch being live decides only when OBS is not connected.

## [2.1.1] — 2026-10-14

- The README has a step-by-step Getting started guide in place of the old quick start: what you need, installing and starting the app, connecting Twitch and OBS, the stream page and dock in OBS, sign-in, and what to do when something goes wrong.

## [2.1.0] — 2026-10-14

- A new home screen, for whoever opens it: a greeting by name; while live, the stream’s viewers per platform and tonight’s follows, subs and bits; offline, the next scheduled stream, the plan and a quick check that OBS and the stream page are ready.
- “Needs you” on the home screen lists only what does — Twitch wanting connecting again, a platform that dropped, a new version, what AutoMod holds, moderators here now — each with a button to where it’s fixed.
- Buttons on the home screen for the layouts you pick, to put one on screen in a press; each moderator picks their own.
- A “Live view” switch on the home screen shows the live view while you’re offline, marked “Live preview”, so you and your moderators can set it up before a stream; each person’s own choice.
- A moderator’s home has their own deck, the chat’s modes and the AutoMod queue. Somebody new gets a welcome with the setup steps still to do, in place of the old headline.
- The OBS setup steps stay done while OBS is closed, on every browser: the server remembers having seen the stream page and the dock in OBS, where before only the browser that saw it did.

## [2.0.0] — 2026-10-13

- **After updating:** connect Twitch again once on the Connections screen, as it asks for new permissions (moderating, the chat’s modes, AutoMod). Copy your OBS links again from their screens, so they carry the page key. Then switch sign-in on in Settings → Sign-in, and add every address you and your moderators open the app at to your Twitch app’s OAuth Redirect URLs (dev.twitch.tv), since signing in with Twitch comes back to it. Sign-in stays off until you switch it on, so nothing changes until then.
- Sign-in for the dashboard (Settings → Sign-in), off until you switch it on: you and your Twitch moderators sign in with Twitch, and an owner key is your way in when Twitch is not. Switching it on needs a sign-in of your own first, so it cannot lock you out.
- Pages OBS shows carry a page key in their links, which lets them draw the stream and nothing else. Links copied from now on have it already; copy older ones again before switching sign-in on.
- With sign-in on, the docks and the dashboard ask who you are, other websites cannot use your sign-in, and moderators cannot touch your connections, backups, updates or pixel avatars.
- Moderators see the overlays and the looks without changing them, and browse every overlay profile without switching yours: picking one shows it to them only, while your stream stays on the live one.
- On Twitch a moderator chats as themselves or as your bot, never as you. Your connections, the Guides, the PNGtuber and the pixel avatar editors are not in their menu.
- Each moderator has their own dock: how it shows the chat, its tabs, and their own stream deck. It starts as a copy of yours; what they change is theirs only, and yours stays as it is.
- A Moderators screen for you alone: who has signed in and who is here now, what each of them did from the dashboard, and buttons to sign one out, turn one away (and let them back in) or put their dock back to yours.
- The viewer counter follows each layout’s accent, as the other layers do, while its accent is left automatic on the Viewer count screen (it says “follows the layout”); a colour picked there is the same on every layout.
- Moderating Twitch chat from the dock: a menu on each message to delete it, time its sender out, ban or unban them; the chat’s modes (slow, emotes only, followers only, subscribers only); and what AutoMod holds back, to let through or keep out. Moderators do it as themselves, so Twitch’s own mod log names them. Two new steps in Actions do the same from a command or a trigger. Connect Twitch again on the Connections screen once, to allow it.

## [1.2.3] — 2026-10-13

- Tidier inside before 2.0.0: unused words and code removed, and security updates to the build tools and the server's packages.
- OBS pages load much less: the dashboard's screens load only when the dashboard opens them, so an overlay downloads about 60% less.
- Data from V2 and from before 1.0's settings changes is no longer converted on start: V2's XP file, its single-check conditions and {username}/{args}, the old chat override map, V1 settings-only backups. Anything saved by 1.x is unaffected.
- New Condition steps start in the list form the editor shows.
- "Somebody says something" trigger: chat with certain words, a start, the whole message or a pattern sets an action off, with cooldowns; {match} is what matched.
- Play a sound step: a sound file from an action, played where alert sounds play.
- Fetch a web address step: ask an address and use the answer as {response} (JSON fields too). It cannot reach the server itself.
- {random.user}: somebody who talked in the last half hour.
- One per line, picked at random, in more places: alert captions and speech, the shoutout and clip chat lines, the !pregunta and !plan replies, live DMs, the "stream over" message, level-up messages, and the welcome card's title, footer and drawn words.

## [1.2.2] — 2026-10-12

- When an action step fails, the server log says which scene, source or filter it was looking for.
- New Logic steps: Wait, Stop here, Repeat, Pick one at random (with weights) and Later.
- Later runs its steps after a set time (up to 7 days) or when the stream ends, even after a restart; using the action again starts the wait over. The Actions screen lists what is waiting, with Run now and Cancel.
- "Add steps here" under any list inside a step: the menus then add any step there, conditions included.
- New triggers: gifted sub bundles, the Hype Train (start, new level, end), Twitch going live and ending, YouTube Super Chats, members and gifted memberships, and somebody's first message this stream or ever.
- The trigger menus no longer redraw themselves while open.

## [1.2.1] — 2026-10-12

- Custom CSS boxes hold 10,000 characters (layers had 2,500), count as you type, and won't save past the limit instead of cutting the end off.
- The vertical canvas can show a mock of TikTok LIVE (name, follow button, comments, gift and share buttons) instead of the shaded areas, to see what it covers.

## [1.2.0] — 2026-10-11

- Updates from the app: Settings → About checks GitHub once a day, and "Update now" backs up your data, installs the new version and restarts into it (and goes back if it won't start). Start the app with `npm run serve` or `npm start` for this.
- Overlays have a vertical side for OBS's vertical canvas (Twitch dual format, TikTok): arrange each layout for vertical, show a layer on both sides or just one, and add the vertical browser source.
- Omnilayer can move sources on a vertical canvas too, where OBS lets it (Aitum Vertical yes, SE.Live's no); OBS source boxes can fill their box, with a fit of their own on vertical.
- Roadmap: every update so far and the big ones planned, under Setup. It doubles as the changelog.
- Stopping or restarting the app takes a second or two instead of waiting for every page.

## [1.1.4] — 2026-10-10

- Error messages are in your language on every screen (Go live, Discord buttons, Role management, Tags, DroidCam, backups and more); DroidCam says whether the phone did not answer or could not be reached.
- The last English labels in the layer panels (nameplate sizes and sides, picture fit) are translated.
- Deck upright: the buttons sit right against the page buttons, with no gap.
- Chat docks: you can send to YouTube with Twitch off, a YouTube-only stream no longer says "Connecting…", and an emoji goes where the cursor is.
- Avatar layers can have an outline, for an avatar on a dark background.

## [1.1.3] — 2026-10-10

- Deck on a phone held sideways: the page folds its rows side by side so the buttons are bigger, the tabs and page buttons move to the sides, and "Phone sideways" in Dock Actions can show two pages at once instead.
- Full screen and keep-the-screen-on buttons on the sideways deck (keeping it on needs the https address).
- The menu starts collapsed except the section you are in, and layer groups in Overlays start collapsed.
- Guides count YouTube, TikTok and OBS as set up once they are, even when not live; the sidebar still lights only what is connected.

## [1.1.2] — 2026-10-09

- "!pregunta" works in any Discord channel and is answered there. Built-in chat words step aside only for a command of your own that has an action.
- Overlays: a switch gives every layout of the profile the same accent.
- Named pixel avatars: name an avatar layer and pick that name on other layouts; they share one set of settings.

## [1.1.1] — 2026-10-08

- Dock Actions on a phone: the page scrolls, so the deck preview shows in full, and the columns, rows and Open deck controls wrap instead of running off the screen.
- Deck: the page buttons are 40px, and the editor can put them above the buttons or below.

## [1.1.0] — 2026-10-08

- Alerts: Skip and Pause / resume, on the Alerts screen and as deck buttons; waiting alerts can be dropped.
- An alert that fires while the scene on stream shows none waits for one that does (up to 30 minutes; can be turned off).
- An alert's sound plays once, from the page that reads it aloud, even with two alert pages in OBS.
- {words.*} are in Spanish (seguidor, suscriptor, miembro…) and listed under Variables.
- Variations for any-platform and YouTube alerts (Super Chats by amount), with every field, uploads, and "Fire this one on stream".
- Deck: the pages are numbered buttons, one tap to any page.

## [1.0.5] — 2026-10-08

- Alerts read aloud now play from the stream page that follows your OBS scene, instead of the chat dock.
- Alerts screen: every label in both languages, new alerts start with Spanish captions, and "Fires on" names the platform.
- "Fire on stream" fills every field (level, prize, reward, Super Chat amount), and the preview shows {words.*} as the stream will.
- A failed alert upload says why, and deleting an alert asks first.

## [1.0.4] — 2026-10-08

- Pixel avatars: the page uses the full width, like the overlay editor, and the canvas grows to fit.
- The avatar list is now a dropdown at the top of the editor: the open avatar with its picture, the rest with theirs when opened. New, from a file and the examples are at its foot.

## [1.0.3] — 2026-10-08

- Pixel avatar editor: one list, with a Side | Front switch over the canvas. "+ Front" starts what isn't drawn from the front yet.
- Any face can be drawn from the front.
- Sandwichxample: side view corrected (a stray pixel, the blush, and the hats, headset and pick centred).
- An example edited back to the shipped one gets updates again.

## [1.0.2] — 2026-10-08

- Pixel avatar editor: side view first, front view folded below, every hat under Hats.
- The preview faces the view being drawn.

## [1.0.1] — 2026-10-07

- Pixel avatars that turn: outfits, hats and extras can be drawn from the front, so they show while it faces you. Sandwichxample has them all.
- It turns to its side to drink or wave.
- Examples nobody edited update themselves on the next start.

## [1.0.0] — 2026-10-06

The first public release.

- **Runs on its own:** a server keeps chat, alerts, XP, Discord and OBS going with every browser closed. Sign-ins stay on the server. English and Spanish.
- **Platforms:** Twitch (with a bot account, shoutouts, clips, markers and the schedule), YouTube, TikTok LIVE, Discord, OBS, Spotify and DroidCam.
- **On screen:** layouts of layers, switched by OBS scene or Omnilayer; overlay profiles; two themes (SimonSays Default and Cyberpunky) plus your own; alerts, chat, omnibar, timers, goals, run card, plan, polls, giveaways, questions, players, Spotify, the Discord call, a PNGtuber and pixel avatars, with Sandwichxample as the example; remote players through VDO.Ninja. Picture pickers stay smooth with big GIFs.
- **Community:** levels and XP, points and a shop, game requests, stream history, accounts linked across platforms.
- **Discord:** welcome cards, role menus and role sync, pages, go-live posts, recaps, scheduled events, chat relay, a voice call overlay.
- **Automation:** commands and actions, Dock Actions, the chat dock.
- **Help:** guides with setup steps and platform walkthroughs, backups without sign-ins, a [privacy note](PRIVACY.md), and a page for addresses that don't exist.
