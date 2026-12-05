/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The dock (or the whole dashboard) inside the app: the same pages a browser
 * shows, full screen, with what a browser tab cannot do. The phone's back
 * button, the screen kept on while docked, a "can't reach" panel that tries
 * again by itself, and, on a dock-only phone, the first of its saved
 * addresses that answers (home, then away). On a phone that runs SimonSays
 * the page is opened at localhost and signed in with the owner key, which
 * only this app can read; localhost is also a secure page, so the dock's
 * Twitch player plays.
 */
public class WebActivity extends Activity {
    static final String PAGE = "page";
    static final String PAGE_DOCK = "dock";
    static final String PAGE_DASHBOARD = "dashboard";
    private static final int PICK_FILE = 7;
    private static final int SAVE_FILE = 8;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    private Look look;
    private WebView web;
    private LinearLayout down;
    private TextView downDetail;
    private boolean dock;
    private boolean server;
    private String base = "";
    private boolean loaded;
    private ValueCallback<Uri[]> picking;
    private byte[] saving;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        look = new Look(this);
        dock = !PAGE_DASHBOARD.equals(getIntent().getStringExtra(PAGE));
        server = "server".equals(Home.mode(this));
        getWindow().setStatusBarColor(Look.GROUND);
        getWindow().setNavigationBarColor(Look.GROUND);
        if (dock) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(Look.GROUND);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);   // the dock's player starts muted by itself
        s.setSupportMultipleWindows(true);              // a page's new windows go to the browser (onCreateWindow)
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setUserAgentString(s.getUserAgentString() + " SimonSaysApp/" + version());
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);  // Twitch's player is a page of its own inside the dock
        web.addJavascriptInterface(new Bridge(), "SimonSaysApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, disposition, mime, length) -> download(url, disposition, mime));

        down = unreachable();
        down.setVisibility(View.GONE);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Look.GROUND);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(down, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        // Full screen: the page reaches every edge, the camera's corner included, and only the keyboard pushes it up.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, in) -> {
                v.setPadding(0, 0, 0, in.getInsets(WindowInsets.Type.ime()).bottom);
                return in;
            });
        } else {
            // Android 8 to 10 ignore adjustResize in full screen, so the keyboard would cover the field: measure what it hides.
            root.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
                android.graphics.Rect seen = new android.graphics.Rect();
                root.getWindowVisibleDisplayFrame(seen);
                int whole = root.getRootView().getHeight();
                int hidden = whole - seen.bottom;
                int keyboard = hidden > whole / 5 ? hidden : 0;   // a keyboard, not a bar coming back for a moment
                if (root.getPaddingBottom() != keyboard) root.setPadding(0, 0, 0, keyboard);
            });
        }
        setContentView(root);
        fullScreen();

        if (saved != null && web.restoreState(saved) != null) {
            base = saved.getString("base", "");
            loaded = true;
        } else {
            connect();
        }
    }

    /**
     * The status and navigation bars hidden while the page is up: a swipe in
     * from the edge shows them for a moment, and they hide again by themselves.
     */
    @SuppressWarnings("deprecation")
    private void fullScreen() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        // Back from a dialog, the share sheet or another app: hidden again.
        if (focused) fullScreen();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
        out.putString("base", base);
    }

    @Override
    public void onBackPressed() {
        if (down.getVisibility() != View.VISIBLE && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        bg.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    private String version() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    // ------------------------------------------------------------------ finding SimonSays

    private List<String> candidates() {
        List<String> list = new ArrayList<>();
        if (server) list.add("http://localhost:" + Home.port(this));
        else list.addAll(Home.dockAddresses(this));
        return list;
    }

    /** The first address that answers, signed in when it is this phone's own server; else the "can't reach" panel, and again soon. */
    private void connect() {
        ui.removeCallbacks(retry);
        List<String> list = candidates();
        bg.execute(() -> {
            String found = null;
            for (String at : list) {
                if (Health.answers(at)) { found = at; break; }
            }
            if (found != null && server) signIn(found);
            String use = found;
            ui.post(() -> {
                // isDestroyed too: a change of language or font size rebuilds the screen, and this is the old one.
                if (isFinishing() || isDestroyed()) return;
                if (use == null) { showDown(list); return; }
                base = use;
                loaded = false;
                // The live connection named outright (?server=): a SimonSays from before 3.5.0 guesses 8081 from any
                // other port (shared/server-url.js), and a dock-only phone may be pointed at one.
                String socket = "ws" + base.substring(4);
                web.loadUrl(base + "/?" + (dock ? "mode=dock&" : "") + "server=" + Uri.encode(socket));
            });
        });
    }

    private final Runnable retry = this::connect;

    private void showDown(List<String> tried) {
        downDetail.setText(getString(R.string.web_unreachable_detail, tried.isEmpty() ? "-" : String.join(", ", tried)));
        down.setVisibility(View.VISIBLE);
        ui.postDelayed(retry, 5000);
    }

    /**
     * Signs this app's pages in as the owner, unless they already are: the
     * owner key, read from the server's own files, posted from inside the
     * phone, and the session it gives handed to the WebView's cookies.
     */
    private void signIn(String at) {
        CookieManager cookies = CookieManager.getInstance();
        String have = cookies.getCookie(at);
        if (have != null && have.contains("ss_session=") && signedIn(at, have)) return;
        String key = Home.ownerKey(this);
        if (key.isEmpty()) return;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(at + "/auth/owner-key").openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(5000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            byte[] body = new org.json.JSONObject().put("key", key).toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = c.getOutputStream()) { out.write(body); }
            if (c.getResponseCode() != 200) return;
            List<String> set = c.getHeaderFields().get("Set-Cookie");
            if (set == null) return;
            for (String cookie : set) cookies.setCookie(at, cookie);
            cookies.flush();
        } catch (Exception ignored) {
            // the page's own sign-in is still there
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Whether the session in these cookies is still a sign-in (it lasts 30 days from its last use). */
    private static boolean signedIn(String at, String cookie) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(at + "/auth/me").openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(3000);
            c.setRequestProperty("Cookie", cookie);
            if (c.getResponseCode() != 200) return false;
            byte[] b = c.getInputStream().readAllBytes();
            return "owner".equals(new org.json.JSONObject(new String(b, StandardCharsets.UTF_8)).optString("role"));
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** The "can't reach SimonSays" panel, in the app's own look, over the page. */
    private LinearLayout unreachable() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setBackgroundColor(Look.GROUND);
        panel.setPadding(look.dp(20), look.dp(20), look.dp(20), look.dp(20));
        panel.setClickable(true);
        LinearLayout w = look.window(getString(R.string.window_server));
        LinearLayout body = look.body(w);
        TextView state = look.text(Look.upper(getString(R.string.web_unreachable)), 20, Look.CREAM, look.display);
        state.setBackgroundColor(Look.ROSE);
        state.setPadding(look.dp(14), look.dp(10), look.dp(14), look.dp(10));
        body.addView(state);
        downDetail = look.sentence("", 14, Look.STONE);
        body.addView(downDetail, look.full(10));
        body.addView(look.key(getString(R.string.retry), true, v -> { down.setVisibility(View.GONE); connect(); }), look.full(14));
        panel.addView(w, new LinearLayout.LayoutParams(Math.min(look.dp(520), getResources().getDisplayMetrics().widthPixels - look.dp(40)), LinearLayout.LayoutParams.WRAP_CONTENT));
        return panel;
    }

    // ------------------------------------------------------------------ the page

    private class Client extends WebViewClient {
        @Override
        public void onPageStarted(WebView v, String url, Bitmap icon) {
            down.setVisibility(View.GONE);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            loaded = true;
            // A download the page makes itself (a backup, a theme, a picture: a blob: link) is handed to the app to save.
            // Only on SimonSays's own page, which alone is given the token the app asks for.
            if (ours(url)) v.evaluateJavascript(SAVE_HOOK.replace("%TOKEN%", saveToken), null);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame()) showDown(candidates());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            String scheme = u.getScheme() == null ? "" : u.getScheme();
            // Mail, a store, another app: not a page.
            if (!scheme.equals("http") && !scheme.equals("https")) { external(u); return true; }
            return false;
        }
    }

    private class Chrome extends WebChromeClient {
        /** A page's new window (an overlay preview, a link to Twitch): the phone's browser, not a second dock. */
        @Override
        public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message result) {
            WebView catcher = new WebView(WebActivity.this);
            catcher.setWebViewClient(new WebViewClient() {
                private boolean sent;

                private void out(WebView w, Uri u) {
                    if (sent) return;
                    sent = true;
                    w.stopLoading();
                    external(u);
                    w.post(w::destroy);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest req) {
                    out(w, req.getUrl());
                    return true;
                }

                // window.open(url): a new window's first load often skips shouldOverrideUrlLoading, but it does start.
                @Override
                public void onPageStarted(WebView w, String url, Bitmap icon) {
                    if (url != null && (url.startsWith("http:") || url.startsWith("https:"))) out(w, Uri.parse(url));
                }
            });
            ((WebView.WebViewTransport) result.obj).setWebView(catcher);
            result.sendToTarget();
            return true;
        }

        /** A page's "choose a file" (a picture, a font, a layout to bring in). */
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = callback;
            try {
                startActivityForResult(params.createIntent(), PICK_FILE);
            } catch (ActivityNotFoundException e) {
                picking = null;
                return false;
            }
            return true;
        }
    }

    private void external(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { /* nothing opens it */ }
    }

    // ------------------------------------------------------------------ files out of the page

    /*
     * SimonSaysApp is put into every frame of every page the WebView shows, the Twitch player's included, and
     * Android does not say which frame called it. So a call has to carry a token that only the hook knows: the hook
     * is run in SimonSays's own top page alone, and keeps the token inside itself, where another site cannot read it.
     */
    private final String saveToken = java.util.UUID.randomUUID().toString();

    /** Whether a page is SimonSays's own: the same scheme, host and port the app connected to. */
    private boolean ours(String url) {
        if (url == null || base.isEmpty()) return false;
        Uri a = Uri.parse(url), b = Uri.parse(base);
        return a.getScheme() != null && a.getScheme().equals(b.getScheme())
            && a.getHost() != null && a.getHost().equalsIgnoreCase(b.getHost())
            && portOf(a) == portOf(b);
    }

    private static int portOf(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equals(u.getScheme()) ? 443 : 80;
    }

    /** Rewrites a page's download links to a blob: into a call to the app, which asks where to save it. */
    private static final String SAVE_HOOK =
        "(function(){if(window.__ssSave)return;window.__ssSave=1;var token='%TOKEN%';"
        + "var send=function(a){var h=a.href||'';if(!a.hasAttribute('download')||h.indexOf('blob:')!==0&&h.indexOf('data:')!==0)return false;"
        + "fetch(h).then(function(r){return r.blob()}).then(function(b){var f=new FileReader();f.onload=function(){"
        + "SimonSaysApp.save(token,a.getAttribute('download')||'download',b.type||'application/octet-stream',String(f.result).split(',')[1]||'')};f.readAsDataURL(b)});return true};"
        + "var click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!send(this))click.call(this)};"
        + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');if(a&&send(a))e.preventDefault()},true)})()";

    private class Bridge {
        @JavascriptInterface
        public void save(String token, String name, String mime, String base64) {
            if (!saveToken.equals(token)) return;
            byte[] bytes;
            try { bytes = Base64.decode(base64, Base64.DEFAULT); } catch (Exception e) { return; }
            ui.post(() -> {
                // And the top page is still SimonSays's own (getUrl answers only on this thread).
                if (!ours(web.getUrl())) return;
                saving = bytes;
                Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime)
                    .putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(pick, SAVE_FILE); } catch (ActivityNotFoundException e) { saving = null; }
            });
        }
    }

    /** A plain download (a link to a file on the server): Android's own downloads, with this page's sign-in. */
    private void download(String url, String disposition, String mime) {
        if (!url.startsWith("http")) return;
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url))
                .setMimeType(mime)
                .setTitle(name)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) r.addRequestHeader("Cookie", cookie);
            ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
        } catch (Exception e) {
            external(Uri.parse(url));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE) {
            if (picking != null) picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picking = null;
        } else if (request == SAVE_FILE) {
            byte[] bytes = saving;
            saving = null;
            if (result != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new java.io.IOException("no file");
                out.write(bytes);
                Toast.makeText(this, getString(R.string.web_saved), Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, getString(R.string.web_save_failed), Toast.LENGTH_LONG).show();
            }
        }
    }
}
