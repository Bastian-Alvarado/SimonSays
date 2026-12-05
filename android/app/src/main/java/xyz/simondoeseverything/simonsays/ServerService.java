/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Runs SimonSays: Node (libnode.so, from the APK's library folder) running
 * start.js, the launcher, which runs the server and keeps it updated, exactly
 * as on a computer. A foreground service, so Android lets it run all stream
 * long, with a notification that says so and can stop it.
 */
public class ServerService extends Service {
    static final String ACTION_START = "xyz.simondoeseverything.simonsays.START";
    static final String ACTION_STOP = "xyz.simondoeseverything.simonsays.STOP";
    private static final String TAG = "SimonSays";
    private static final String CHANNEL = "running";
    private static final int NOTE = 1;
    /** The launcher's own restarts cover a server that crashes; this covers the launcher, a few times. */
    private static final int MAX_RESTARTS = 5;
    private static final long RESTART_WINDOW_MS = 2 * 60_000;
    private static final long LOG_MAX = 5L * 1024 * 1024;

    /** What the screen shows: one of these, read from any thread. */
    enum State { STOPPED, PREPARING, STARTING, RUNNING, STOPPING, FAILED }
    static volatile State state = State.STOPPED;
    static volatile String problem = "";

    private Process process;
    private Thread worker;
    private volatile boolean stopping;
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;
    private final ArrayDeque<Long> restarts = new ArrayDeque<>();

    static void start(Context c) {
        Home.setWanted(c, true);
        Intent i = new Intent(c, ServerService.class).setAction(ACTION_START);
        c.startForegroundService(i);
    }

    static void stop(Context c) {
        Home.setWanted(c, false);
        c.startService(new Intent(c, ServerService.class).setAction(ACTION_STOP));
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Within seconds of being asked, whatever comes next: Android stops a service that is slow to say so.
        goForeground(getString(R.string.note_preparing));
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopServer();
            return START_NOT_STICKY;
        }
        // Started again by Android after it had to stop it (intent null): only if it was wanted.
        if (intent == null && !Home.wanted(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        Home.setWanted(this, true);
        if (worker == null || !worker.isAlive()) {
            stopping = false;
            worker = new Thread(this::run, "simonsays");
            worker.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopping = true;
        killProcess();
        release();
        if (state != State.FAILED) state = State.STOPPED;
        super.onDestroy();
    }

    // ------------------------------------------------------------------ running

    private void run() {
        holdAwake();
        try {
            state = State.PREPARING;
            problem = "";
            unpackIfNew();
            Home.ensureEnv(this);
        } catch (Exception e) {
            fail(getString(R.string.problem_unpack, String.valueOf(e.getMessage())));
            return;
        }
        while (!stopping) {
            long began = SystemClock.elapsedRealtime();
            int code;
            try {
                state = State.STARTING;
                goForeground(getString(R.string.note_starting));
                code = runOnce();
            } catch (Exception e) {
                Log.e(TAG, "could not start", e);
                fail(getString(R.string.problem_start, String.valueOf(e.getMessage())));
                return;
            }
            if (stopping) break;
            // 0: the server was stopped on purpose (from the dashboard): so is the app.
            if (code == 0) {
                Home.setWanted(this, false);
                break;
            }
            long now = SystemClock.elapsedRealtime();
            restarts.addLast(now);
            while (!restarts.isEmpty() && now - restarts.peekFirst() > RESTART_WINDOW_MS) restarts.removeFirst();
            if (restarts.size() > MAX_RESTARTS) {
                fail(getString(R.string.problem_crashing));
                return;
            }
            Log.w(TAG, "stopped with " + code + " after " + (now - began) + " ms; starting again");
            SystemClock.sleep(3000);
        }
        state = State.STOPPED;
        release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Node running start.js until it stops; its exit code. */
    private int runOnce() throws IOException, InterruptedException {
        File node = Home.node(this);
        if (!node.exists()) throw new IOException("Node is missing from the app (" + node + ")");
        // Real paths: Android shows the app's folder as /data/user/0/… and /data/data/… both, and the
        // launcher runs only when the path it is started with is its own.
        File app = Home.app(this).getCanonicalFile();
        File home = Home.home(this).getCanonicalFile();
        File tmp = new File(getCacheDir(), "tmp").getCanonicalFile();
        //noinspection ResultOfMethodCallIgnored
        tmp.mkdirs();
        rotateLog();
        note("starting SimonSays (app " + versionName() + ") with " + node);

        ProcessBuilder pb = new ProcessBuilder(node.getAbsolutePath(), new File(app, "start.js").getAbsolutePath());
        pb.directory(app);
        pb.redirectErrorStream(true);
        pb.redirectOutput(ProcessBuilder.Redirect.appendTo(Home.log(this)));
        Map<String, String> env = pb.environment();
        String libs = getApplicationInfo().nativeLibraryDir;
        env.put("HOME", home.getAbsolutePath());
        env.put("TMPDIR", tmp.getAbsolutePath());
        env.put("SIMONSAYS_HOME", home.getAbsolutePath());
        env.put("PATH", libs + ":/system/bin");
        env.put("LD_LIBRARY_PATH", libs);
        // Says it is this app, not Termux: what the diagnostics show, and the updater's package for it.
        env.put("SIMONSAYS_ANDROID_APP", versionName());

        process = pb.start();
        state = State.STARTING;
        Thread watch = new Thread(this::watchHealth, "simonsays-health");
        watch.setDaemon(true);
        watch.start();
        int code = process.waitFor();
        process = null;
        note(stopping ? "stopped" : "SimonSays stopped with code " + code);
        return code;
    }

    /** A line of the app's own in the log, beside SimonSays' lines: what "Share the log" shows of the app itself. */
    private void note(String line) {
        try (FileOutputStream out = new FileOutputStream(Home.log(this), true)) {
            out.write(("[app] " + new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(new java.util.Date()) + " " + line + "\n").getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // no log to write to
        }
    }

    /** Running once it answers /api/health; the notification then says where to open it. */
    private void watchHealth() {
        Process p = process;
        while (p != null && p.isAlive() && !stopping) {
            if (Health.ok(Home.port(this))) {
                if (state != State.RUNNING) {
                    state = State.RUNNING;
                    goForeground(runningText());
                }
            } else if (state == State.RUNNING) {
                state = State.STARTING;
            }
            SystemClock.sleep(state == State.RUNNING ? 10_000 : 1000);
        }
    }

    private String runningText() {
        List<String> at = Home.addresses();
        if (at.isEmpty()) return getString(R.string.note_running_no_wifi);
        return getString(R.string.note_running, "http://" + at.get(0) + ":" + Home.port(this));
    }

    private void stopServer() {
        stopping = true;
        state = State.STOPPING;
        goForeground(getString(R.string.note_stopping));
        new Thread(() -> {
            killProcess();
            state = State.STOPPED;
            release();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
        }, "simonsays-stop").start();
    }

    /** As Ctrl+C: the launcher asks the server to save and stop. After 20 seconds, stopped regardless. */
    private void killProcess() {
        Process p = process;
        if (p == null) return;
        p.destroy();
        try {
            if (!p.waitFor(20, TimeUnit.SECONDS)) p.destroyForcibly();
        } catch (InterruptedException e) {
            p.destroyForcibly();
        }
    }

    private void fail(String why) {
        Log.e(TAG, why);
        note("problem: " + why);
        problem = why;
        state = State.FAILED;
        release();
        goForeground(why);
        stopForeground(STOP_FOREGROUND_DETACH);
        stopSelf();
    }

    // ------------------------------------------------------------------ the program, from the APK

    /**
     * files/app from the APK's app.zip, when this APK has not unpacked it yet:
     * the first start, and the first after the APK is updated. Unpacked beside
     * it and then swapped in, so a half-done one never runs.
     */
    private void unpackIfNew() throws IOException {
        File app = Home.app(this);
        File marker = new File(app, ".from-apk");
        String stamp = stamp();
        if (marker.exists() && stamp.equals(new String(Files.readAllBytes(marker.toPath()), StandardCharsets.UTF_8))) return;
        goForeground(getString(R.string.note_unpacking));
        File next = new File(getFilesDir(), "app.new");
        deleteTree(next);
        if (!next.mkdirs()) throw new IOException("cannot make " + next);
        String root = next.getCanonicalPath() + File.separator;
        byte[] buf = new byte[64 * 1024];
        try (InputStream raw = getAssets().open("app.zip"); ZipInputStream zip = new ZipInputStream(new BufferedInputStream(raw, 64 * 1024))) {
            ZipEntry e;
            while ((e = zip.getNextEntry()) != null) {
                File to = new File(next, e.getName());
                // Nothing outside the folder.
                if (!to.getCanonicalPath().startsWith(root)) throw new IOException("the app package names a file outside it: " + e.getName());
                if (e.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    to.mkdirs();
                    continue;
                }
                //noinspection ResultOfMethodCallIgnored
                to.getParentFile().mkdirs();
                try (OutputStream out = new FileOutputStream(to)) {
                    int n;
                    while ((n = zip.read(buf)) > 0) out.write(buf, 0, n);
                }
            }
        }
        if (!new File(next, "start.js").exists()) throw new IOException("the app package has no start.js");
        try (FileOutputStream out = new FileOutputStream(new File(next, ".from-apk"))) {
            out.write(stamp.getBytes(StandardCharsets.UTF_8));
        }
        File old = new File(getFilesDir(), "app.old");
        deleteTree(old);
        if (app.exists() && !app.renameTo(old)) throw new IOException("cannot move the old app aside");
        if (!next.renameTo(app)) throw new IOException("cannot put the new app in place");
        deleteTree(old);
    }

    /** This APK: its version and when it was installed, so the same version installed again unpacks again too. */
    private String stamp() {
        try {
            PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0);
            return p.getLongVersionCode() + "@" + p.lastUpdateTime;
        } catch (Exception e) {
            return "unknown";
        }
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    private static void deleteTree(File f) {
        if (!f.exists()) return;
        File[] kids = f.isDirectory() && !Files.isSymbolicLink(f.toPath()) ? f.listFiles() : null;
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** The log kept to two files of 5 MB: this one and the one before. */
    private void rotateLog() {
        File log = Home.log(this);
        //noinspection ResultOfMethodCallIgnored
        log.getParentFile().mkdirs();
        if (log.length() > LOG_MAX) {
            File before = new File(log.getParentFile(), "simonsays.log.1");
            //noinspection ResultOfMethodCallIgnored
            before.delete();
            //noinspection ResultOfMethodCallIgnored
            log.renameTo(before);
        }
    }

    // ------------------------------------------------------------------ staying awake, and saying so

    private void holdAwake() {
        if (wake == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SimonSays:server");
            wake.setReferenceCounted(false);
        }
        if (!wake.isHeld()) wake.acquire();
        if (wifi == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifi = wm.createWifiLock(mode, "SimonSays:server");
                wifi.setReferenceCounted(false);
            }
        }
        if (wifi != null && !wifi.isHeld()) wifi.acquire();
    }

    private void release() {
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
    }

    private void goForeground(String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.channel_running), NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ServerService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(text)
                .setContentIntent(open)
                .setOngoing(state != State.FAILED)
                .setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(null, getString(R.string.stop), stop).build())
                .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTE, n);
    }
}
