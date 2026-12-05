/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * Smoke tests: the Android app (android/, 3.4.0) — SimonSays as an APK that
 * runs the server on a phone, with Node inside it and no Termux. What the
 * server and the build scripts do for it, and what the app has to keep to
 * so that Android lets it run all stream long.
 *
 * Runs in order with the other feature files, on the one engine the harness
 * boots — through scripts/smoke.js, never on its own.
 */

import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SCRIPT_URL, assert, fs, test } from './harness.js';

const read = (p) => fs.readFileSync(new URL(p, SCRIPT_URL), 'utf8');
// The READMEs this copy has: the public edition's own README is the override, and it has no override folder.
const readmes = () => ['../../README.md', '../../public-edition/overrides/README.md'].filter((p) => fs.existsSync(new URL(p, SCRIPT_URL)));
const repo = path.resolve(path.dirname(fileURLToPath(SCRIPT_URL)), '..', '..');
const { PLATFORM_KEYS, cleanReleaseManifest, platformPackageName, packageName } = await import('../../../shared/release.js');
const updater = await import('../../engine/updater.js');
const { isMainScript } = await import('../../../start.js');
const { resolveServerUrl } = await import('../../../shared/server-url.js');

// A built copy of the Android app's package, as scripts/portable.mjs --platform android leaves it.
const program = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-android-'));
fs.writeFileSync(path.join(program, 'portable.json'), JSON.stringify({ version: '9.9.9', platform: 'android', arch: 'arm64', node: '24.22.1' }));
const savedApp = process.env.SIMONSAYS_APP;
process.env.SIMONSAYS_APP = program;
const builtKey = updater.builtFor();
if (savedApp === undefined) delete process.env.SIMONSAYS_APP; else process.env.SIMONSAYS_APP = savedApp;
fs.rmSync(program, { recursive: true, force: true });

test('the Android app is one more platform a release carries a package for, and updates from it', () => {
  assert.ok(PLATFORM_KEYS.includes('android-arm64'));
  assert.equal(builtKey, 'android-arm64', 'the app\'s copy does not know it was built for Android, so it would reach for npm, which it has not got');
  const entry = { file: platformPackageName('9.9.9', 'android-arm64'), size: 10, sha256: 'a'.repeat(64) };
  const m = cleanReleaseManifest({ version: '9.9.9', file: packageName('9.9.9'), size: 10, sha256: 'b'.repeat(64), node: 22, platforms: { 'android-arm64': entry } });
  assert.deepEqual(Object.keys(m?.platforms || {}), ['android-arm64'], 'a release\'s Android package is dropped as off');
});

test('the diagnostics tell the Android app from Termux', () => {
  const src = read('../engine/diagnostics.js');
  assert.ok(src.includes("const app = process.env.SIMONSAYS_ANDROID_APP;"));
  assert.ok(src.includes("termux ? 'Android (Termux)' : app ? `Android (app ${app})`"));
  assert.ok(read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/ServerService.java').includes('env.put("SIMONSAYS_ANDROID_APP", versionName());'));
});

test('the app keeps to what Android needs to let it run all stream long', () => {
  const manifest = read('../../android/app/src/main/AndroidManifest.xml');
  // dataSync would be stopped after 6 hours on Android 15: mid-stream.
  assert.ok(manifest.includes('android:foregroundServiceType="specialUse"'));
  assert.ok(!/foregroundServiceType="[^"]*dataSync/.test(manifest), 'the service is a dataSync one, which Android 15 stops after 6 hours');
  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_SPECIAL_USE'));
  assert.ok(manifest.includes('android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE'));
  for (const p of ['INTERNET', 'WAKE_LOCK', 'RECEIVE_BOOT_COMPLETED', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'POST_NOTIFICATIONS']) {
    assert.ok(manifest.includes(`android.permission.${p}"`), `the app does not ask for ${p}`);
  }
  // Node can only be run from the app's library folder, unpacked there as a file (Android 10+).
  assert.ok(manifest.includes('android:extractNativeLibs="true"'));
  const gradle = read('../../android/app/build.gradle.kts');
  assert.ok(gradle.includes('jniLibs { useLegacyPackaging = true }'));
  assert.ok(gradle.includes('abiFilters += "arm64-v8a"'));
  assert.ok(gradle.includes('minSdk = 26'));
  const service = read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/ServerService.java');
  assert.ok(service.includes('new File(c.getApplicationInfo().nativeLibraryDir, "libnode.so")') || read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/Home.java').includes('new File(c.getApplicationInfo().nativeLibraryDir, "libnode.so")'), 'Node is not run from the library folder');
  // Said to Android within seconds of being started, before the slow unpacking.
  assert.ok(service.indexOf('goForeground(getString(R.string.note_preparing));') < service.indexOf('if (intent != null && ACTION_STOP.equals'), 'the service is slow to say it is running, and Android stops it');
  assert.ok(service.includes('PowerManager.PARTIAL_WAKE_LOCK'), 'the phone sleeps under the server');
  // A phone may refuse the restart after an update (BootReceiver); opening the app starts it, unless it stopped on its own.
  assert.ok(read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/MainActivity.java').includes('if (Home.wanted(this) && ServerService.state == ServerService.State.STOPPED) {'), 'a server Android did not restart after an update stays stopped');
});

test('the app runs the launcher with the streamer\'s things in a home an APK update never touches', () => {
  const service = read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/ServerService.java');
  const home = read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/Home.java');
  assert.ok(service.includes('new File(app, "start.js")'), 'it runs the server without the launcher, so no updates');
  assert.ok(service.includes('env.put("SIMONSAYS_HOME", home.getAbsolutePath());'));
  assert.ok(service.includes('env.put("TMPDIR", tmp.getAbsolutePath());'));
  assert.ok(home.includes('return new File(c.getFilesDir(), "app");') && home.includes('return new File(c.getFilesDir(), "home");'), 'the program and the home are the same folder, so an APK update would replace the streamer\'s data');
  // An installed copy listens on this computer only; the phone's is opened from the computer.
  assert.ok(read('../config.js').includes("host: process.env.HOST || (installedCopy ? '127.0.0.1' : '0.0.0.0'),"));
  assert.ok(home.includes('"HOST=0.0.0.0\\n"'), 'the app\'s server would listen on the phone only, out of the computer\'s reach');
  // Unpacked beside and swapped in, nothing outside its folder.
  assert.ok(service.includes('if (!to.getCanonicalPath().startsWith(root))'));
  assert.ok(service.includes('if (!next.renameTo(app))'));
  // A code 0 is the server stopped on purpose; anything else is started again, but not forever.
  assert.ok(service.includes('if (code == 0) {') && service.includes('if (restarts.size() > MAX_RESTARTS) {'));
});

test('the app speaks English and Spanish, every word in both', () => {
  const names = (xml) => [...xml.matchAll(/<string name="([^"]+)">([\s\S]*?)<\/string>/g)].map((m) => [m[1], m[2]]);
  const en = names(read('../../android/app/src/main/res/values/strings.xml'));
  const es = new Map(names(read('../../android/app/src/main/res/values-es/strings.xml')));
  assert.ok(en.length > 20);
  assert.deepEqual([...es.keys()].sort(), en.map(([k]) => k).sort(), 'the two languages do not have the same words');
  for (const [k, text] of en) {
    const holes = (s) => (s.match(/%\d\$s/g) || []).sort().join();
    assert.equal(holes(es.get(k)), holes(text), `${k} does not keep its %1$s in Spanish`);
    assert.ok(!/(^|[^\\])'/.test(es.get(k)), `${k} has an apostrophe Android would refuse`);
  }
});

test('the dock and the dashboard open inside the app, signed in on the phone\'s own server and told where the server is', () => {
  const java = (f) => read(`../../android/app/src/main/java/xyz/simondoeseverything/simonsays/${f}.java`);
  const web = java('WebActivity');
  const home = java('Home');
  // The phone's own server: signed in with the owner key, which only the app can read, from where the server keeps it.
  assert.ok(read('../api/auth.js').includes("secrets = collection('auth_secrets', {});") && read('../api/auth.js').includes('secrets.get().ownerKey'), 'the owner key moved, and the app no longer finds it');
  assert.ok(home.includes('"auth_secrets.json"') && home.includes('optString("ownerKey", "")'), 'the app reads the owner key from somewhere else');
  assert.ok(read('../api/http.js').includes("case 'POST /auth/owner-key': {"), 'the owner-key sign-in the app uses is gone');
  assert.ok(web.includes('"/auth/owner-key"') && web.includes('cookies.setCookie(at, cookie)'), 'the app does not sign its pages in');
  // At localhost, a secure page, so the dock's Twitch player can play.
  assert.ok(web.includes('list.add("http://localhost:" + Home.port(this));'));
  // The live connection named outright too, so a dock-only phone also works with a SimonSays from before the page found its own port.
  assert.ok(web.includes('"server=" + Uri.encode(socket)'), 'the app does not tell the page where its server is');
  assert.deepEqual(resolveServerUrl({ protocol: 'http:', hostname: 'localhost', port: '8082', search: '?mode=dock&server=ws%3A%2F%2Flocalhost%3A8082' }), { url: 'ws://localhost:8082', remember: 'ws://localhost:8082' });
  assert.equal(resolveServerUrl({ protocol: 'http:', hostname: 'localhost', port: '8082', search: '?mode=dock' }, { servedByServer: true }).url, 'ws://localhost:8082', 'a page the server served on 8082 looks for it on another port');
  // A dock-only phone reaches the streamer's SimonSays at its home address, which is plain http.
  assert.ok(read('../../android/app/src/main/res/xml/network_security.xml').includes('<base-config cleartextTrafficPermitted="true" />'), 'a dock-only phone could not open http://192.168.x.x');
  assert.ok(read('../../android/app/src/main/AndroidManifest.xml').includes('android:name=".WebActivity"'));
  // Full screen: the bars hidden until a swipe brings them back.
  assert.ok(web.includes('c.hide(WindowInsets.Type.systemBars());') && web.includes('BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE'), 'the dock is not full screen');
  // Android 8 to 10 ignore adjustResize in full screen: without measuring, the keyboard covers the field being typed in.
  assert.ok(web.includes('root.getWindowVisibleDisplayFrame(seen);'), 'on Android 8 to 10 the keyboard covers the page');
  // window.open(url) often skips shouldOverrideUrlLoading on a new window's first load, so it is caught as it starts.
  assert.ok(web.includes('public void onPageStarted(WebView w, String url, Bitmap icon) {'), 'a page\'s new windows open nowhere');
  // A late answer reaching a screen Android rebuilt (another language, font size) is dropped.
  assert.ok(web.includes('if (isFinishing() || isDestroyed()) return;'));
  // Which addresses answer is asked of /api/health, which needs no sign-in.
  assert.ok(read('../api/http.js').includes("if (!(url.pathname === '/api/health' && req.method === 'GET')) {"), 'the health check now needs a sign-in, and a dock-only phone finds no address');
});

test('only SimonSays\'s own page can ask the app to save a file', () => {
  /*
    The app's SimonSaysApp is put into every frame of every page, the Twitch
    player's iframe included, and Android does not say which frame called. A
    call without the token, which only the hook run in SimonSays's own top page
    holds, is dropped; and so is one made once the top page is another site.
  */
  const web = read('../../android/app/src/main/java/xyz/simondoeseverything/simonsays/WebActivity.java');
  assert.ok(web.includes('if (ours(url)) v.evaluateJavascript(SAVE_HOOK.replace("%TOKEN%", saveToken), null);'), 'the save hook runs on any page');
  assert.ok(web.includes("var token='%TOKEN%';") && web.includes('SimonSaysApp.save(token,'), 'the hook no longer sends its token');
  assert.ok(web.includes('if (!saveToken.equals(token)) return;'), 'the app saves for a call without the token');
  assert.ok(web.includes('if (!ours(web.getUrl())) return;'), 'the app saves while another site is the top page');
  assert.ok(web.includes('java.util.UUID.randomUUID().toString()'), 'the token is not random');
});

test('the APK is built from the release\'s own Android package, with a Node pinned by its checksum', () => {
  const pin = JSON.parse(read('../../scripts/android-node.json'));
  const portable = JSON.parse(read('../../scripts/portable-node.json'));
  assert.equal(pin.version, portable.version, 'the phone runs another Node than the computers');
  assert.ok(!('repo' in pin), 'the pin names a repo, which the public edition would carry');
  for (const sum of Object.values(pin.sha256 || {})) assert.match(sum, /^[0-9a-f]{64}$/);
  const script = read('../../scripts/android.mjs');
  assert.ok(script.includes("'--platform', 'android', '--arch', 'arm64'"), 'the APK is not built from the Android package');
  assert.ok(script.includes('if (got !== pin.sha256[f]) fail('), 'a Node that differs from the pin goes in');
  assert.ok(read('../../scripts/portable.mjs').includes("if (android && arch !== 'arm64') fail("));
  const build = read('../../scripts/android-node-build.sh');
  assert.ok(build.includes('sha256sum -c -'), 'Node\'s source is not checked against nodejs.org\'s sums');
  assert.ok(build.includes('#define V8_TRAP_HANDLER_SUPPORTED false') && build.includes('#define ARMV8_OS_LINUX 1'), 'the fixes Node\'s own Android patches miss are gone, and it no longer builds');
  assert.ok(build.includes('never the latest release'), 'nothing says the Node build must not become the "latest" release, which the updater reads');
});

test('the guide and the READMEs offer the APK first, with Termux still there as the other way', () => {
  const guides = read('../../shared/guides.js');
  assert.ok(guides.includes('download SimonSays-Android.apk from the latest release') && guides.includes('descarga SimonSays-Android.apk de la última versión'), 'the guide does not offer the APK in both languages');
  assert.ok(guides.includes('No limitar la batería') && guides.includes('Iniciar al encender el teléfono'), 'the guide names buttons the app does not have in Spanish');
  const es = read('../../android/app/src/main/res/values-es/strings.xml');
  assert.ok(es.includes('>No limitar la batería<') && es.includes('>Iniciar al encender el teléfono<'), 'the app\'s buttons are not what the guide says');
  for (const file of readmes()) assert.match(read(file), /Download \*\*(SimonSays-Android\.apk\*\*|\[SimonSays-Android\.apk\]\(\.\.\/\.\.\/releases\/latest\/download\/SimonSays-Android\.apk\))/, `${file} does not offer the APK`);
});

test('a release APK is only ever signed with the streamer\'s own key', () => {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('SIMONSAYS_ANDROID_')) delete env[k];
  const r = spawnSync(process.execPath, [path.join(repo, 'scripts', 'android.mjs'), '--out', path.join(os.tmpdir(), 'ss-android-nokey')], { env, encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /signed with your key: set SIMONSAYS_ANDROID_KEYSTORE/);
  const gradle = read('../../android/app/build.gradle.kts');
  assert.ok(gradle.includes('System.getenv("SIMONSAYS_ANDROID_KEYSTORE")') && !/storePassword = "/.test(gradle), 'a password is written in the build');
});

test('the launcher knows it was started even when the path it was given is another way to the same folder', () => {
  // Android shows an app's folder as both /data/user/0/… and /data/data/…: Node gives the launcher its real path.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-android-main-'));
  try {
    const real = path.join(dir, 'real');
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'start.js'), '');
    const self = pathToFileURL(fs.realpathSync(path.join(real, 'start.js'))).href;
    assert.equal(isMainScript(path.join(real, 'start.js'), self), true);
    assert.equal(isMainScript(undefined, self), false, 'imported by a test, it would start the server');
    assert.equal(isMainScript(path.join(real, 'other.js'), self), false);
    let alias = path.join(dir, 'alias');
    try { fs.symlinkSync(real, alias, 'junction'); } catch { alias = null; }
    if (alias) assert.equal(isMainScript(path.join(alias, 'start.js'), self), true, 'started through the other path, the launcher would do nothing');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('both READMEs lead with the simple install, the APK and the Windows installer, before the full guide', () => {
  for (const file of readmes()) {
    const text = read(file);
    const simple = text.indexOf('### The simple install');
    assert.ok(simple > 0, `${file} has no simple install`);
    assert.ok(simple < text.indexOf('### What you need') && simple < text.indexOf('### 1. Install it'), `${file} puts the simple install after the full guide`);
    const part = text.slice(simple, text.indexOf('### What you need'));
    assert.ok(part.includes('SimonSays-Setup.exe') && part.includes('SimonSays-Android.apk'), `${file}'s simple install does not name both downloads`);
    assert.ok(!/Termux\]|npm install|install\.sh/.test(part), `${file}'s simple install grew the full guide's ways`);
  }
});
