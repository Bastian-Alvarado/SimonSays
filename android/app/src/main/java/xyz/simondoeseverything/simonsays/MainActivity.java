/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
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
 * The app's one screen, in the dashboard's SS-APP look (Look). What it shows
 * depends on what the phone is for (Home.mode):
 *
 *   - not chosen yet: the question, run SimonSays here or just the dock;
 *   - server: whether SimonSays is running, the address for the computer,
 *     Start/Stop, the dock and the dashboard inside the app, and what keeps
 *     Android from stopping it;
 *   - dock: the addresses of a SimonSays that runs elsewhere, and the dock
 *     and the dashboard inside the app (WebActivity).
 */
public class MainActivity extends Activity {
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    private Look look;
    private ScrollView scroll;
    private String shown = null;
    private TextView status;
    private TextView detail;
    private TextView address;
    private LinearLayout addressWindow;
    private Button startStop;
    private boolean startStopIsStart = true;
    private TextView battery;
    private Button batteryButton;
    private String version = "";
    private String url = "";
    private volatile String running = null;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Look.GROUND);
        getWindow().setNavigationBarColor(Look.GROUND);
        look = new Look(this);
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception ignored) { /* none */ }
        scroll = new ScrollView(this);
        scroll.setBackgroundColor(Look.GROUND);
        scroll.setFillViewport(true);
        Look.clearOfBars(scroll);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        render();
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

    /** Builds the screen for what the phone is for, when that changed. */
    private void render() {
        String mode = Home.mode(this);
        ui.removeCallbacks(tick);
        if (!mode.equals(shown)) {
            shown = mode;
            LinearLayout col = new LinearLayout(this);
            col.setOrientation(LinearLayout.VERTICAL);
            col.setPadding(look.dp(20), look.dp(24), look.dp(20), look.dp(28));
            col.addView(look.wordmark());
            TextView model = look.label("SS-APP · " + getString(R.string.version, version), Look.STONE);
            model.setPadding(0, look.dp(2), 0, 0);
            col.addView(model);
            if (mode.equals("server")) buildServer(col);
            else if (mode.equals("dock")) buildDock(col);
            else buildChoice(col);
            scroll.removeAllViews();
            scroll.addView(col);
            scroll.scrollTo(0, 0);
        }
        if (mode.equals("server")) {
            // It should be running but is not: Android would not let an update or a restart start it in the
            // background (BootReceiver), so it starts now that the app is open. Not after it stopped on its own.
            if (Home.wanted(this) && ServerService.state == ServerService.State.STOPPED) {
                try { ServerService.start(this); } catch (Exception ignored) { /* Start is still there */ }
            }
            tick.run();
        }
    }

    // ------------------------------------------------------------------ the first question

    private void buildChoice(LinearLayout col) {
        LinearLayout w = look.window(getString(R.string.window_setup));
        LinearLayout body = look.body(w);
        body.addView(look.text(Look.upper(getString(R.string.choose_title)), 22, Look.CREAM, look.display));
        body.addView(look.choice("RUN", getString(R.string.choose_server_title), getString(R.string.choose_server_body), v -> {
            Home.setMode(this, "server");
            render();
        }), look.full(16));
        body.addView(look.choice("DOCK", getString(R.string.choose_dock_title), getString(R.string.choose_dock_body), v -> {
            Home.setMode(this, "dock");
            render();
        }), look.full(14));
        TextView later = look.sentence(getString(R.string.choose_later), 13, Look.STONE);
        body.addView(later, look.full(14));
        col.addView(w, look.full(22));
    }

    // ------------------------------------------------------------------ a phone that runs SimonSays

    private void buildServer(LinearLayout col) {
        // The server: its state on the LCD, and Start/Stop.
        LinearLayout server = look.window(getString(R.string.window_server));
        LinearLayout serverBody = look.body(server);
        serverBody.addView(look.label(getString(R.string.status_label), Look.STONE));
        status = look.text("", 24, Look.LCD_INK, look.display);
        status.setPadding(look.dp(14), look.dp(10), look.dp(14), look.dp(10));
        status.setLetterSpacing(0.04f);
        serverBody.addView(status, look.full(8));
        detail = look.sentence("", 14, Look.STONE);
        serverBody.addView(detail, look.full(10));
        startStop = look.key(getString(R.string.start), true, v -> toggle());
        startStopIsStart = true;
        serverBody.addView(startStop, look.full(14));
        col.addView(server, look.full(22));

        // The dashboard: here, inside the app, and the address for the computer, once the server answers.
        addressWindow = look.window(getString(R.string.window_dashboard));
        LinearLayout addrBody = look.body(addressWindow);
        LinearLayout here = new LinearLayout(this);
        here.addView(look.key(getString(R.string.open_dock), true, v -> openWeb(WebActivity.PAGE_DOCK)), Look.weight());
        here.addView(look.space(12));
        here.addView(look.key(getString(R.string.open_dashboard), false, v -> openWeb(WebActivity.PAGE_DASHBOARD)), Look.weight());
        addrBody.addView(here);
        addrBody.addView(look.sentence(getString(R.string.open_on_computer), 14, Look.STONE), look.full(18));
        address = look.text("", 19, Look.CREAM, look.monoBold);
        address.setTextIsSelectable(true);
        address.setPadding(look.dp(12), look.dp(12), look.dp(12), look.dp(12));
        address.setBackgroundColor(Look.WELL);
        addrBody.addView(address, look.full(10));
        LinearLayout row = new LinearLayout(this);
        row.addView(look.key(getString(R.string.copy), false, v -> copy()), Look.weight());
        row.addView(look.space(12));
        row.addView(look.key(getString(R.string.share), false, v -> share()), Look.weight());
        addrBody.addView(row, look.full(12));
        addrBody.addView(look.link(getString(R.string.open_browser), v -> openHere()));
        col.addView(addressWindow, look.full(22));

        // What keeps Android from stopping it.
        LinearLayout keep = look.window(getString(R.string.keep_running));
        LinearLayout keepBody = look.body(keep);
        battery = look.sentence("", 14, Look.STONE);
        keepBody.addView(battery);
        batteryButton = look.key(getString(R.string.battery_button), true, v -> askBattery());
        keepBody.addView(batteryButton, look.full(12));
        keepBody.addView(look.link(getString(R.string.app_settings), v -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))));
        Switch boot = new Switch(this);
        boot.setText(getString(R.string.start_on_boot));
        boot.setTextColor(Look.CREAM);
        boot.setTypeface(look.bodyBold);
        boot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        int[][] states = { { android.R.attr.state_checked }, {} };
        boot.setThumbTintList(new ColorStateList(states, new int[] { Look.CREAM, Look.STONE }));
        boot.setTrackTintList(new ColorStateList(states, new int[] { Look.ROSE, Look.KEY }));
        boot.setChecked(Home.startOnBoot(this));
        boot.setPadding(0, look.dp(16), 0, look.dp(4));
        boot.setOnCheckedChangeListener((b, on) -> Home.setStartOnBoot(this, on));
        keepBody.addView(boot);
        keepBody.addView(look.sentence(getString(R.string.tip_charger), 13, Look.STONE));
        col.addView(keep, look.full(22));

        TextView log = look.link(getString(R.string.share_log), v -> shareLog());
        log.setPadding(0, look.dp(18), 0, look.dp(4));
        col.addView(log);
        col.addView(look.link(getString(R.string.switch_to_dock), v -> new AlertDialog.Builder(this)
            .setTitle(getString(R.string.switch_to_dock))
            .setMessage(getString(R.string.switch_to_dock_confirm))
            .setPositiveButton(getString(R.string.switch_yes), (d, i) -> {
                ServerService.stop(this);
                Home.setMode(this, "dock");
                render();
            })
            .setNegativeButton(getString(R.string.cancel), null)
            .show()));
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            int port = Home.port(MainActivity.this);
            bg.execute(() -> { running = Health.version(port); ui.post(MainActivity.this::show); });
            ui.postDelayed(this, 1500);
        }
    };

    /** The server screen as things are: the service's state, and whether the server really answers. */
    private void show() {
        if (!"server".equals(shown) || status == null) return;
        ServerService.State s = ServerService.state;
        boolean up = running != null;
        int port = Home.port(this);
        List<String> at = Home.addresses();
        url = at.isEmpty() ? "" : "http://" + at.get(0) + ":" + port;

        // The LCD: mint and lit when it runs, amber while it gets there, rose when it stopped on its own, dark when off.
        if (up) {
            lcd(getString(R.string.state_running), Look.MINT, Look.LCD_INK);
            detail.setText(running.isEmpty() || running.equals(version) ? "" : getString(R.string.running_version, running));
        } else if (s == ServerService.State.FAILED) {
            lcd(getString(R.string.state_failed), Look.ROSE, Look.CREAM);
            detail.setText(ServerService.problem);
        } else if (s == ServerService.State.PREPARING) {
            lcd(getString(R.string.state_preparing), Look.MARIGOLD, Look.VOID);
            detail.setText(getString(R.string.preparing_detail));
        } else if (s == ServerService.State.STARTING || s == ServerService.State.RUNNING) {
            lcd(getString(R.string.state_starting), Look.MARIGOLD, Look.VOID);
            detail.setText("");
        } else if (s == ServerService.State.STOPPING) {
            lcd(getString(R.string.state_stopping), Look.MARIGOLD, Look.VOID);
            detail.setText("");
        } else {
            lcd(getString(R.string.state_stopped), Look.WELL, Look.STONE);
            detail.setText("");
        }
        detail.setVisibility(detail.getText().length() == 0 ? View.GONE : View.VISIBLE);

        addressWindow.setVisibility(up ? View.VISIBLE : View.GONE);
        address.setText(url.isEmpty() ? getString(R.string.no_wifi) : url);
        boolean busy = s == ServerService.State.PREPARING || s == ServerService.State.STARTING || s == ServerService.State.STOPPING;
        boolean on = up || busy || (s == ServerService.State.RUNNING);
        boolean showStart = !(on && s != ServerService.State.STOPPING);
        startStop.setText(Look.upper(getString(showStart ? R.string.start : R.string.stop)));
        // Start is the rose key; Stop is a plain one, so it is not pressed by habit.
        if (showStart != startStopIsStart) {
            startStopIsStart = showStart;
            look.dress(startStop, showStart);
        }
        startStop.setEnabled(s != ServerService.State.STOPPING);
        startStop.setAlpha(startStop.isEnabled() ? 1f : 0.5f);

        boolean unlimited = ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        battery.setText(getString(unlimited ? R.string.battery_ok : R.string.battery_limited));
        battery.setTextColor(unlimited ? Look.MINT : Look.STONE);
        batteryButton.setVisibility(unlimited ? View.GONE : View.VISIBLE);
    }

    private void lcd(String words, int lit, int ink) {
        status.setText(Look.upper(words));
        status.setTextColor(ink);
        status.setBackgroundColor(lit);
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

    // ------------------------------------------------------------------ a phone that is only a dock

    private void buildDock(LinearLayout col) {
        LinearLayout w = look.window(getString(R.string.window_dock));
        LinearLayout body = look.body(w);
        body.addView(look.sentence(getString(R.string.dock_addresses_help), 14, Look.STONE));

        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        body.addView(list, look.full(6));

        LinearLayout add = new LinearLayout(this);
        add.setGravity(Gravity.CENTER_VERTICAL);
        EditText field = new EditText(this);
        field.setHint("http://192.168.1.20:8080");
        field.setHintTextColor(0xFF6E6862);
        field.setTextColor(Look.CREAM);
        field.setTypeface(look.mono);
        field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_DONE);
        field.setBackgroundColor(Look.WELL);
        field.setPadding(look.dp(12), look.dp(12), look.dp(12), look.dp(12));
        add.addView(field, Look.weight());
        add.addView(look.space(12));
        Runnable adding = () -> {
            // Enter reaches here twice (down and up), the second time with the field already emptied.
            if (field.getText().toString().trim().isEmpty()) return;
            String clean = Home.cleanAddress(field.getText().toString());
            if (clean == null) { Toast.makeText(this, getString(R.string.dock_address_bad), Toast.LENGTH_LONG).show(); return; }
            List<String> all = Home.dockAddresses(this);
            if (!all.contains(clean)) all.add(clean);
            Home.setDockAddresses(this, all);
            field.setText("");
            fillAddresses(list);
        };
        add.addView(look.key(getString(R.string.add), false, v -> adding.run()));
        field.setOnEditorActionListener((v, action, e) -> { adding.run(); return true; });
        body.addView(add, look.full(12));
        fillAddresses(list);

        LinearLayout open = new LinearLayout(this);
        open.addView(look.key(getString(R.string.open_dock), true, v -> openWeb(WebActivity.PAGE_DOCK)), Look.weight());
        open.addView(look.space(12));
        open.addView(look.key(getString(R.string.open_dashboard), false, v -> openWeb(WebActivity.PAGE_DASHBOARD)), Look.weight());
        body.addView(open, look.full(18));
        col.addView(w, look.full(22));

        col.addView(look.link(getString(R.string.switch_to_server), v -> {
            Home.setMode(this, "server");
            render();
        }));
    }

    /** The saved addresses, each with its remove key. */
    private void fillAddresses(LinearLayout list) {
        list.removeAllViews();
        for (String at : Home.dockAddresses(this)) {
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setBackgroundColor(Look.WELL);
            row.setPadding(look.dp(12), look.dp(4), look.dp(4), look.dp(4));
            TextView t = look.text(at, 15, Look.CREAM, look.monoBold);
            t.setSingleLine(true);
            row.addView(t, Look.weight());
            TextView x = look.text("×", 22, Look.ROSE, look.monoBold);
            x.setGravity(Gravity.CENTER);
            x.setContentDescription(getString(R.string.remove) + " " + at);
            x.setPadding(look.dp(12), look.dp(4), look.dp(12), look.dp(6));
            x.setOnClickListener(v -> {
                List<String> all = Home.dockAddresses(this);
                all.remove(at);
                Home.setDockAddresses(this, all);
                fillAddresses(list);
            });
            row.addView(x);
            list.addView(row, look.full(8));
        }
    }

    private void openWeb(String page) {
        if ("dock".equals(Home.mode(this)) && Home.dockAddresses(this).isEmpty()) {
            Toast.makeText(this, getString(R.string.dock_no_addresses), Toast.LENGTH_LONG).show();
            return;
        }
        startActivity(new Intent(this, WebActivity.class).putExtra(WebActivity.PAGE, page));
    }
}
