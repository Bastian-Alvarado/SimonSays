/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Where things are, and the few settings the app keeps.
 *
 * The program (start.js, server/, web/ and node_modules) lives in files/app,
 * unpacked from the APK and replaced whenever the APK is. Everything that is
 * the streamer's lives in files/home, which an APK update never touches. That
 * folder is the launcher's home (SIMONSAYS_HOME): data/, assets/, backups/,
 * the versions updated to from Settings → About, and the .env, as on a PC.
 */
final class Home {
    private Home() {}

    static final int FIRST_PORT = 8081;

    static File app(Context c) { return new File(c.getFilesDir(), "app"); }
    static File home(Context c) { return new File(c.getFilesDir(), "home"); }
    static File log(Context c) { return new File(home(c), "simonsays.log"); }
    static File node(Context c) { return new File(c.getApplicationInfo().nativeLibraryDir, "libnode.so"); }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("simonsays", Context.MODE_PRIVATE); }
    /** Whether it should be running: set by Start, cleared by Stop. A reboot or an update starts it again only if it was. */
    static boolean wanted(Context c) { return prefs(c).getBoolean("wanted", false); }
    static void setWanted(Context c, boolean on) { prefs(c).edit().putBoolean("wanted", on).apply(); }
    static boolean startOnBoot(Context c) { return prefs(c).getBoolean("boot", true); }
    static void setStartOnBoot(Context c, boolean on) { prefs(c).edit().putBoolean("boot", on).apply(); }

    /**
     * What this phone is for: "server" (it runs SimonSays) or "dock" (it only
     * shows the dock of a SimonSays that runs elsewhere). Asked on the first
     * start; a phone that has already run the server is a server without asking.
     */
    static String mode(Context c) {
        String m = prefs(c).getString("mode", "");
        if (m.isEmpty() && (wanted(c) || new File(home(c), "data").isDirectory())) return "server";
        return m;
    }
    static void setMode(Context c, String m) { prefs(c).edit().putString("mode", m).apply(); }

    /** The addresses a dock-only phone tries, in order: home first, the https one for away. */
    static List<String> dockAddresses(Context c) {
        List<String> out = new ArrayList<>();
        for (String s : prefs(c).getString("dock_addresses", "").split("\n")) if (!s.trim().isEmpty()) out.add(s.trim());
        return out;
    }
    static void setDockAddresses(Context c, List<String> list) { prefs(c).edit().putString("dock_addresses", String.join("\n", list)).apply(); }

    /**
     * An address as typed, made whole: http:// when it says no scheme, and
     * nothing after the host and port. Null when it is not an address.
     */
    static String cleanAddress(String typed) {
        String s = typed == null ? "" : typed.trim();
        if (s.isEmpty() || s.contains(" ")) return null;
        if (!s.matches("(?i)^https?://.*")) s = "http://" + s;
        try {
            java.net.URI u = new java.net.URI(s);
            if (u.getHost() == null || u.getHost().isEmpty()) return null;
            return u.getScheme().toLowerCase() + "://" + u.getHost().toLowerCase() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * The streamer's owner key, which the server keeps in data/auth_secrets.json.
     * Only this app can read its own files, so the app signs its own dock in
     * with it and the streamer never types it on this phone.
     */
    static String ownerKey(Context c) {
        try {
            String text = new String(Files.readAllBytes(new File(new File(home(c), "data"), "auth_secrets.json").toPath()), StandardCharsets.UTF_8);
            return new org.json.JSONObject(text).optString("ownerKey", "");
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * The .env, made the first time: the first free port from 8081, and
     * listening on the Wi-Fi as well, since the dashboard is opened from the
     * computer. Made once and then the streamer's, as on a PC.
     */
    static void ensureEnv(Context c) throws IOException {
        File home = home(c);
        if (!home.isDirectory() && !home.mkdirs()) throw new IOException("cannot make " + home);
        File env = new File(home, ".env");
        if (env.exists()) return;
        int port = FIRST_PORT;
        for (int p = FIRST_PORT; p < FIRST_PORT + 19; p++) {
            if (free(p)) { port = p; break; }
        }
        String text = "# SimonSays settings (read at start). See the README for every one.\n"
                + "PORT=" + port + "\n"
                + "# The computer on the same Wi-Fi opens the dashboard here.\n"
                + "HOST=0.0.0.0\n";
        try (FileOutputStream out = new FileOutputStream(env)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static boolean free(int port) {
        try (ServerSocket s = new ServerSocket(port)) {
            s.setReuseAddress(true);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** The port in the .env, or the first one when it says none. */
    static int port(Context c) {
        try {
            for (String line : Files.readAllLines(new File(home(c), ".env").toPath(), StandardCharsets.UTF_8)) {
                String l = line.trim();
                if (l.startsWith("PORT=")) return Integer.parseInt(l.substring(5).trim().replace("\"", "").replace("'", ""));
            }
        } catch (IOException | NumberFormatException ignored) {
            // the first one
        }
        return FIRST_PORT;
    }

    /**
     * The phone's addresses on the local network (Wi-Fi, a cable, its own
     * hotspot): where the computer opens the dashboard. Not the mobile data
     * one, which nothing at home can reach.
     */
    static List<String> addresses() {
        List<String> found = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                String name = n.getName();
                if (!(name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("ap") || name.startsWith("swlan"))) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) found.add(a.getHostAddress());
                }
            }
        } catch (Exception ignored) {
            // none to show
        }
        return found;
    }
}
