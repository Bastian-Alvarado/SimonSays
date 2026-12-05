/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The one screen: whether SimonSays is running, the address to open on the
 * computer, Start/Stop, and what keeps Android from stopping it.
 */
public class MainActivity extends Activity {
    private static final int BG = 0xFF0F1115;
    private static final int CARD = 0xFF191C23;
    private static final int TEXT = 0xFFECEEF2;
    private static final int DIM = 0xFF9AA0AC;
    private static final int ACCENT = 0xFF8B5CF6;
    private static final int GOOD = 0xFF22C55E;
    private static final int BAD = 0xFFEF4444;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    private TextView status;
    private TextView detail;
    private TextView address;
    private LinearLayout addressCard;
    private Button startStop;
    private Button openHere;
    private TextView battery;
    private Button batteryButton;
    private String version = "";
    private String url = "";
    private volatile String running = null;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(20), dp(28), dp(20), dp(28));

        TextView title = text(getString(R.string.app_name), 28, TEXT, true);
        col.addView(title);
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception ignored) { /* none */ }
        col.addView(text(getString(R.string.version, version), 13, DIM, false));

        status = text("", 20, TEXT, true);
        status.setPadding(0, dp(24), 0, dp(4));
        col.addView(status);
        detail = text("", 14, DIM, false);
        col.addView(detail);

        addressCard = card();
        addressCard.addView(text(getString(R.string.open_on_computer), 14, DIM, false));
        address = text("", 22, TEXT, true);
        address.setTextIsSelectable(true);
        address.setPadding(0, dp(6), 0, dp(10));
        addressCard.addView(address);
        LinearLayout row = new LinearLayout(this);
        row.addView(button(getString(R.string.copy), false, v -> copy()), weight());
        row.addView(space(10));
        row.addView(button(getString(R.string.share), false, v -> share()), weight());
        addressCard.addView(row);
        col.addView(addressCard);

        startStop = button("", true, v -> toggle());
        col.addView(startStop, full(16));
        openHere = button(getString(R.string.open_here), false, v -> openHere());
        col.addView(openHere, full(10));

        LinearLayout keep = card();
        keep.addView(text(getString(R.string.keep_running), 16, TEXT, true));
        battery = text("", 14, DIM, false);
        battery.setPadding(0, dp(6), 0, dp(8));
        keep.addView(battery);
        batteryButton = button(getString(R.string.battery_button), false, v -> askBattery());
        keep.addView(batteryButton);
        keep.addView(link(getString(R.string.app_settings), v -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))));
        Switch boot = new Switch(this);
        boot.setText(getString(R.string.start_on_boot));
        boot.setTextColor(TEXT);
        boot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        boot.setChecked(Home.startOnBoot(this));
        boot.setPadding(0, dp(14), 0, 0);
        boot.setOnCheckedChangeListener((b, on) -> Home.setStartOnBoot(this, on));
        keep.addView(boot);
        keep.addView(text(getString(R.string.tip_charger), 13, DIM, false));
        col.addView(keep);

        col.addView(link(getString(R.string.share_log), v -> shareLog()));

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        scroll.addView(col);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        tick.run();
    }

    @Override
    protected void onPause() {
        super.onPause();
        ui.removeCallbacks(tick);
    }

    @Override
    protected void onDestroy() {
        bg.shutdownNow();
        super.onDestroy();
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            int port = Home.port(MainActivity.this);
            bg.execute(() -> { running = Health.version(port); ui.post(MainActivity.this::show); });
            ui.postDelayed(this, 1500);
        }
    };

    /** The screen as things are: the service's state, and whether the server really answers. */
    private void show() {
        ServerService.State s = ServerService.state;
        boolean up = running != null;
        int port = Home.port(this);
        List<String> at = Home.addresses();
        url = at.isEmpty() ? "" : "http://" + at.get(0) + ":" + port;

        if (up) {
            status.setText(getString(R.string.state_running));
            status.setTextColor(GOOD);
            detail.setText(running.isEmpty() || running.equals(version) ? "" : getString(R.string.running_version, running));
        } else if (s == ServerService.State.FAILED) {
            status.setText(getString(R.string.state_failed));
            status.setTextColor(BAD);
            detail.setText(ServerService.problem);
        } else if (s == ServerService.State.PREPARING) {
            status.setText(getString(R.string.state_preparing));
            status.setTextColor(TEXT);
            detail.setText(getString(R.string.preparing_detail));
        } else if (s == ServerService.State.STARTING || s == ServerService.State.RUNNING) {
            status.setText(getString(R.string.state_starting));
            status.setTextColor(TEXT);
            detail.setText("");
        } else if (s == ServerService.State.STOPPING) {
            status.setText(getString(R.string.state_stopping));
            status.setTextColor(TEXT);
            detail.setText("");
        } else {
            status.setText(getString(R.string.state_stopped));
            status.setTextColor(DIM);
            detail.setText("");
        }

        addressCard.setVisibility(up ? View.VISIBLE : View.GONE);
        address.setText(url.isEmpty() ? getString(R.string.no_wifi) : url);
        boolean busy = s == ServerService.State.PREPARING || s == ServerService.State.STARTING || s == ServerService.State.STOPPING;
        boolean on = up || busy || (s == ServerService.State.RUNNING);
        startStop.setText(getString(on && s != ServerService.State.STOPPING ? R.string.stop : R.string.start));
        startStop.setEnabled(s != ServerService.State.STOPPING);
        openHere.setVisibility(up ? View.VISIBLE : View.GONE);

        boolean unlimited = ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        battery.setText(getString(unlimited ? R.string.battery_ok : R.string.battery_limited));
        battery.setTextColor(unlimited ? GOOD : DIM);
        batteryButton.setVisibility(unlimited ? View.GONE : View.VISIBLE);
    }

    private void toggle() {
        ServerService.State s = ServerService.state;
        boolean on = running != null || s == ServerService.State.PREPARING || s == ServerService.State.STARTING || s == ServerService.State.RUNNING;
        if (on) {
            ServerService.stop(this);
        } else {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
            }
            ServerService.start(this);
        }
        ui.postDelayed(this::show, 200);
    }

    private void askBattery() {
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
    }

    private void openHere() {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("http://127.0.0.1:" + Home.port(this) + "/")));
    }

    private void copy() {
        if (url.isEmpty()) return;
        ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("SimonSays", url));
        Toast.makeText(this, getString(R.string.copied), Toast.LENGTH_SHORT).show();
    }

    private void share() {
        if (url.isEmpty()) return;
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url);
        startActivity(Intent.createChooser(send, getString(R.string.share)));
    }

    /** The end of the log, as text: enough to see what went wrong, without a file to hand over. */
    private void shareLog() {
        File log = Home.log(this);
        String text;
        try (RandomAccessFile f = new RandomAccessFile(log, "r")) {
            long from = Math.max(0, f.length() - 100_000);
            byte[] b = new byte[(int) (f.length() - from)];
            f.seek(from);
            f.readFully(b);
            text = new String(b, StandardCharsets.UTF_8);
        } catch (Exception e) {
            Toast.makeText(this, getString(R.string.no_log), Toast.LENGTH_SHORT).show();
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, "SimonSays log")
                .putExtra(Intent.EXTRA_TEXT, text);
        startActivity(Intent.createChooser(send, getString(R.string.share_log)));
    }

    // ------------------------------------------------------------------ building the screen

    private int dp(int v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(16), dp(16), dp(16), dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(CARD);
        bg.setCornerRadius(dp(14));
        c.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(18);
        c.setLayoutParams(lp);
        return c;
    }

    private Button button(String s, boolean primary, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, primary ? 18 : 15);
        b.setTextColor(primary ? Color.WHITE : TEXT);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(primary ? ACCENT : 0xFF262A33);
        bg.setCornerRadius(dp(12));
        b.setBackground(bg);
        b.setPadding(dp(14), dp(primary ? 16 : 12), dp(14), dp(primary ? 16 : 12));
        b.setOnClickListener(click);
        return b;
    }

    private TextView link(String s, View.OnClickListener click) {
        TextView t = text(s, 14, ACCENT, true);
        t.setPadding(0, dp(14), 0, dp(4));
        t.setGravity(Gravity.START);
        t.setOnClickListener(click);
        return t;
    }

    private LinearLayout.LayoutParams full(int top) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(top);
        return lp;
    }

    private LinearLayout.LayoutParams weight() { return new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1); }

    private View space(int w) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(w), 1));
        return v;
    }
}
