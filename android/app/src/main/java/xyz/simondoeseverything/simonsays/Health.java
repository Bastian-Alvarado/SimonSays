/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Asking the server on this phone whether it is up, and which version it is. Never on the main thread. */
final class Health {
    private Health() {}

    static boolean ok(int port) { return version(port) != null; }

    /** Whether a SimonSays answers at this address (http://host:port or https://host): its /api/health needs no sign-in. */
    static boolean answers(String base) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/health").openConnection();
            c.setConnectTimeout(2500);
            c.setReadTimeout(3000);
            if (c.getResponseCode() != 200) return false;
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[512];
                int n = in.read(buf);
                return n > 0 && new String(buf, 0, n, StandardCharsets.UTF_8).contains("\"ok\"");
            }
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** The version /api/health says, or null when it does not answer. */
    static String version(int port) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("http://127.0.0.1:" + port + "/api/health").openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(1500);
            if (c.getResponseCode() != 200) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) > 0 && out.size() < 65536) out.write(buf, 0, n);
            }
            String body = out.toString(StandardCharsets.UTF_8.name());
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"version\"\s*:\s*\"([^\"]*)\"").matcher(body);
            return m.find() ? m.group(1) : "";
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
