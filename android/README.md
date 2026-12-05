# SimonSays for Android

The Android app (3.4.0): SimonSays on a phone with no Termux. It is a small
app around the same server every other copy runs.

- **Node** is compiled from nodejs.org's source for Android arm64 by
  `scripts/android-node-build.sh` (on Linux, or in WSL on Windows), and kept
  as the pre-release `node-android-<version>` of the repo, where
  `scripts/android.mjs` downloads it from. It is shipped in the APK as
  `lib/arm64-v8a/libnode.so`: Android 10 and later only let an app run a
  program from its own library folder.
- **The app** is `assets/app.zip`, built by `scripts/portable.mjs --platform android`.
  It holds the server, the web pages and the server's dependencies, already
  installed for Android. On the first start, and the first after every APK
  update, it is unpacked into `files/app`.
- **What is the streamer's** lives in `files/home`, the launcher's home:
  data, assets, backups, the versions updated to, and `.env`. An APK update
  never touches it.
- **`ServerService`** runs `libnode.so start.js` as a foreground service of
  type `specialUse`, with a wake lock. Android 15 stops a `dataSync` service
  after 6 hours. The launcher does the rest as on a computer: it restarts
  the server if it crashes, and handles updates from Settings → About and
  rolling them back.
- **`MainActivity`** is the one screen: Start/Stop, the address to open on
  the computer, and the battery settings.
- **`BootReceiver`** starts it again after a reboot or an update, if it was
  running.

## Building

```sh
node scripts/android.mjs --debug                       # an APK to try, signed with the debug key
node scripts/android.mjs <public clone> --out <dir>    # a release APK, signed with your key
```

A release APK needs the signing key: `SIMONSAYS_ANDROID_KEYSTORE` and
`SIMONSAYS_ANDROID_STORE_PASSWORD` (plus `_KEY_PASSWORD` and `_KEY_ALIAS`
when they differ). Every APK update must be signed with the same key, or
Android refuses it, so keep a backup of it.

Gradle uses Android Studio's own Java. The SDK comes from `ANDROID_HOME`, or
from `%LOCALAPPDATA%\Android\Sdk`.
