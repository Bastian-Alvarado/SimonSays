#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 *
 * The Android app (3.4.0): SimonSays as an APK that runs the server on a
 * phone with no Termux (android/).
 *
 *   node scripts/android.mjs [folder] [--out <dir>] [--debug] [--node-dir <dir>] [--package <dir>] [--node-repo <owner/name>]
 *
 * `folder` is the app, as for scripts/portable.mjs: the public edition's
 * clone, built, and this one by default. The APK carries:
 *
 *   assets/app.zip     the app for android-arm64 (scripts/portable.mjs --platform android):
 *                      what the phone unpacks and runs, and what a release's
 *                      android-arm64 package updates it to afterwards
 *   lib/arm64-v8a/     Node for Android (libnode.so, and libc++_shared.so when it needs it),
 *                      from the pre-release scripts/android-node-build.sh's build is kept as, each file's
 *                      SHA-256 as scripts/android-node.json pins it (--node-dir: a folder with them)
 *
 * A release build is signed with the key in SIMONSAYS_ANDROID_KEYSTORE, its
 * passwords in SIMONSAYS_ANDROID_STORE_PASSWORD (and _KEY_PASSWORD when it
 * differs; the alias in _KEY_ALIAS, "simonsays" by default): the streamer's,
 * never in the repo. --debug builds one signed with the debug key instead,
 * to try on a phone. Written to <out>/SimonSays-Android.apk with its SHA-256.
 *
 * Gradle runs on Android Studio's own Java unless JAVA_HOME says another,
 * with the SDK in ANDROID_HOME or Local AppData's Android\Sdk.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appVersion } from './app-files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..');
const args = process.argv.slice(2);
const valued = ['--out', '--node-dir', '--package', '--node-repo'];
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const flag = (name) => args.includes(name);
const folder = path.resolve(args.find((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1])) || repo);
const debug = flag('--debug');

const fail = (why) => { console.error(`android: ${why}`); process.exit(1); };
const say = (...words) => console.log('android:', ...words);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const run = (cmd, argv, options = {}) => {
  const r = spawnSync(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (r.status !== 0) fail(`${path.basename(cmd)} ${argv.slice(0, 3).join(' ')} failed: ${(r.stderr || r.stdout || r.error?.message || '').trim().slice(-1500)}`);
  return r;
};

const version = appVersion(folder);
if (!version) fail(`${folder} has no shared/version.js`);
const project = path.join(repo, 'android');
if (!fs.existsSync(path.join(project, 'settings.gradle.kts'))) fail(`${project} is not the Android app`);
const inputs = path.join(project, 'app', 'simonsays-inputs');
const out = path.resolve(opt('--out', path.join(os.tmpdir(), `simonsays-android-${version}`)));
fs.mkdirSync(out, { recursive: true });
const started = Date.now();

// ---------------------------------------------------------------- the signing key, before anything slow

const keystore = process.env.SIMONSAYS_ANDROID_KEYSTORE;
if (!debug) {
  if (!keystore) fail('a release APK is signed with your key: set SIMONSAYS_ANDROID_KEYSTORE and SIMONSAYS_ANDROID_STORE_PASSWORD (or --debug, to try one)');
  if (!fs.existsSync(keystore)) fail(`SIMONSAYS_ANDROID_KEYSTORE names ${keystore}, which is not there`);
  if (!process.env.SIMONSAYS_ANDROID_STORE_PASSWORD) fail('SIMONSAYS_ANDROID_STORE_PASSWORD is not set');
}

// ---------------------------------------------------------------- Node for Android

const pin = JSON.parse(fs.readFileSync(path.join(here, 'android-node.json'), 'utf8'));
const files = Object.keys(pin.sha256 || {});
if (!pin.version || !files.includes('libnode.so')) fail('scripts/android-node.json pins no libnode.so yet: build it with scripts/android-node-build.sh, keep it as a pre-release and put its sums there');
let nodeDir = opt('--node-dir', '');
if (!nodeDir) {
  nodeDir = path.join(os.tmpdir(), 'simonsays-android-node', pin.version);
  const have = files.every((f) => fs.existsSync(path.join(nodeDir, f)) && sha256(path.join(nodeDir, f)) === pin.sha256[f]);
  if (!have) {
    fs.rmSync(nodeDir, { recursive: true, force: true });
    fs.mkdirSync(nodeDir, { recursive: true });
    // The repo this script is in keeps it as a pre-release (or --node-repo owner/name).
    const origin = run('git', ['remote', 'get-url', 'origin'], { cwd: repo }).stdout.trim();
    const nodeRepo = opt('--node-repo', /github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(origin)?.[1] || '');
    if (!nodeRepo) fail(`cannot tell which GitHub repo holds Node for Android from origin ${origin}: pass --node-repo owner/name`);
    say(`downloading Node ${pin.version} for Android from ${nodeRepo}`);
    const gh = process.platform === 'win32' && fs.existsSync('C:\\Program Files\\GitHub CLI\\gh.exe') ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : 'gh';
    run(gh, ['release', 'download', `node-android-v${pin.version}`, '--repo', nodeRepo, '--dir', nodeDir, ...files.flatMap((f) => ['--pattern', f])]);
  }
}
const jni = path.join(inputs, 'jniLibs', 'arm64-v8a');
fs.rmSync(path.join(inputs, 'jniLibs'), { recursive: true, force: true });
fs.mkdirSync(jni, { recursive: true });
for (const f of files) {
  const from = path.join(nodeDir, f);
  if (!fs.existsSync(from)) fail(`${nodeDir} has no ${f}`);
  const got = sha256(from);
  if (got !== pin.sha256[f]) fail(`${f} is not the one pinned: its SHA-256 is ${got}, not ${pin.sha256[f]}`);
  fs.copyFileSync(from, path.join(jni, f));
}
say(`Node ${pin.version} for Android, its SHA-256 as pinned`);

// ---------------------------------------------------------------- the app, for android-arm64

let pkg = opt('--package', '');
if (pkg) {
  pkg = path.resolve(pkg);
} else {
  const built = path.join(out, 'package');
  run(process.execPath, [path.join(here, 'portable.mjs'), folder, '--platform', 'android', '--arch', 'arm64', '--out', built], { stdio: ['ignore', 'inherit', 'pipe'] });
  pkg = path.join(built, 'SimonSays');
}
let made;
try { made = JSON.parse(fs.readFileSync(path.join(pkg, 'portable.json'), 'utf8')); } catch { fail(`${pkg} is not a portable build (no portable.json)`); }
if (`${made.platform}-${made.arch}` !== 'android-arm64') fail(`${pkg} is built for ${made.platform}-${made.arch}, not android-arm64`);
if (made.version !== version) fail(`${pkg} is version ${made.version}, not ${version}`);

// The zip the phone unpacks: the folder's contents at its top, as start.js expects to find itself.
const assets = path.join(inputs, 'assets');
fs.rmSync(assets, { recursive: true, force: true });
fs.mkdirSync(assets, { recursive: true });
const zip = path.join(assets, 'app.zip');
const top = fs.readdirSync(pkg);
if (process.platform === 'win32') {
  // Windows' own tar writes zips (-a); the one Git Bash puts first does not.
  run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', pkg, ...top]);
} else {
  run('zip', ['-qry', zip, ...top], { cwd: pkg });
}
say(`packed the app (${(fs.statSync(zip).size / 1024 / 1024).toFixed(1)} MB)`);

// ---------------------------------------------------------------- Gradle

const javaHome = process.env.JAVA_HOME || ['C:\\Program Files\\Android\\Android Studio\\jbr', 'C:\\Program Files\\Android\\Android Studio1\\jbr'].find((d) => fs.existsSync(path.join(d, 'bin', 'java.exe'))) || '';
const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
if (!fs.existsSync(androidHome)) fail(`no Android SDK at ${androidHome}: set ANDROID_HOME`);
// Java's sockets on Windows are made in the temp folder, and a short (8.3) one there refuses them: a folder of its own.
const sockets = path.join(os.homedir(), '.gradle', 'simonsays-sockets');
fs.mkdirSync(sockets, { recursive: true });
const env = {
  ...process.env,
  ...(javaHome ? { JAVA_HOME: javaHome } : {}),
  ANDROID_HOME: androidHome,
  JAVA_TOOL_OPTIONS: `${process.env.JAVA_TOOL_OPTIONS || ''} -Djdk.net.unixdomain.tmpdir=${sockets}`.trim(),
};
const task = debug ? 'assembleDebug' : 'assembleRelease';
const flavour = debug ? 'debug' : 'release';
// Gradle packs an APK into the last one where it can, and an app.zip that changed leaves its old
// bytes behind as a hole (60 MB became 84): packed afresh each time.
for (const made of [['outputs', 'apk', flavour], ['intermediates', 'apk', flavour]]) fs.rmSync(path.join(project, 'app', 'build', ...made), { recursive: true, force: true });
say(`building the APK (${task})`);
// By its full path: Windows' shell does not look in the folder it was started in for it. Quoted there, for the space in it.
const gradlew = path.join(project, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(process.platform === 'win32' ? `"${gradlew}"` : gradlew, [task, `-PsimonsaysVersion=${version}`, '--console=plain', '-q'], { cwd: project, env, shell: process.platform === 'win32' });

const apk =path.join(project, 'app', 'build', 'outputs', 'apk', flavour, `app-${flavour}.apk`);
if (!fs.existsSync(apk)) fail(`Gradle made no ${apk}`);
const final = path.join(out, 'SimonSays-Android.apk');
fs.copyFileSync(apk, final);
const sum = sha256(final);
fs.writeFileSync(`${final}.sha256`, `${sum}  SimonSays-Android.apk\n`);
say(`built ${final} (${(fs.statSync(final).size / 1024 / 1024).toFixed(1)} MB), SimonSays ${version}${debug ? ', debug-signed' : ''}`);
say(`SHA-256 ${sum}`);
say(`done in ${Math.round((Date.now() - started) / 1000)} s`);
