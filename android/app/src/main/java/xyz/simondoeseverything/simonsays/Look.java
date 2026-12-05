/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.app.Activity;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Locale;

/**
 * The SS-APP look, as the dashboard draws it (web/ss-ui.css): windows with a
 * cream title bar and a hard shadow, rose keys for the one thing to do, mono
 * labels, Chakra Petch titles. Every screen of the app is built from these.
 */
final class Look {
    static final int GROUND = 0xFF292929;
    static final int WELL = 0xFF1D1C1C;
    static final int KEY = 0xFF323030;
    static final int CREAM = 0xFFF2EEE9;
    static final int STONE = 0xFFB5AEA6;
    static final int VOID = 0xFF050505;
    static final int ROSE = 0xFFF43F5E;
    static final int MINT = 0xFFBFE3CC;
    static final int LCD_INK = 0xFF1E2B23;
    static final int MARIGOLD = 0xFFF8B82A;

    final Activity a;
    final Typeface display;   // Chakra Petch: titles and the state
    final Typeface mono;      // JetBrains Mono: labels, keys, addresses
    final Typeface monoBold;
    final Typeface body;      // Montserrat: sentences
    final Typeface bodyBold;

    Look(Activity a) {
        this.a = a;
        display = font(R.font.chakra_petch_bold);
        mono = font(R.font.jetbrains_mono_regular);
        monoBold = font(R.font.jetbrains_mono_bold);
        body = font(R.font.montserrat_medium);
        bodyBold = font(R.font.montserrat_bold);
    }

    private Typeface font(int id) {
        try { return a.getResources().getFont(id); } catch (Exception e) { return Typeface.DEFAULT; }
    }

    int dp(int v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, a.getResources().getDisplayMetrics())); }

    static String upper(String s) { return s.toUpperCase(Locale.getDefault()); }

    TextView text(String s, int sp, int color, Typeface face) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setTypeface(face);
        return t;
    }

    /** A sentence in Montserrat, a little looser than the default. */
    TextView sentence(String s, int sp, int color) {
        TextView t = text(s, sp, color, body);
        t.setLineSpacing(0, 1.2f);
        return t;
    }

    /** A small spaced-out mono label, as the dashboard writes them. */
    TextView label(String s, int color) {
        TextView t = text(upper(s), 11, color, mono);
        t.setLetterSpacing(0.16f);
        return t;
    }

    /** SIMON in cream, SAYS in rose, as the wordmark is drawn everywhere else. */
    TextView wordmark() {
        SpannableStringBuilder mark = new SpannableStringBuilder("SIMONSAYS");
        mark.setSpan(new ForegroundColorSpan(ROSE), 5, 9, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        TextView title = text("", 34, CREAM, display);
        title.setText(mark);
        title.setLetterSpacing(0.02f);
        return title;
    }

    /** A box with a border and a hard shadow down and to the right: the look of every window and key. */
    Drawable boxed(int fill, int border, int borderDp, int shadowDp, int pressDp) {
        GradientDrawable shadow = new GradientDrawable();
        shadow.setColor(VOID);
        GradientDrawable face = new GradientDrawable();
        face.setColor(fill);
        if (borderDp > 0) face.setStroke(dp(borderDp), border);
        LayerDrawable box = new LayerDrawable(new Drawable[] { shadow, face });
        int sh = dp(shadowDp), p = dp(pressDp);
        box.setLayerInset(0, sh, sh, 0, 0);
        box.setLayerInset(1, p, p, sh - p, sh - p);
        return box;
    }

    /** A window: a cream title bar (SS-APP // TITLE and its close box) over a body, cream border, hard shadow. */
    LinearLayout window(String title) {
        LinearLayout w = new LinearLayout(a);
        w.setOrientation(LinearLayout.VERTICAL);
        w.setBackground(boxed(GROUND, CREAM, 3, 8, 0));
        w.setPadding(dp(3), dp(3), dp(3 + 8), dp(3 + 8));

        LinearLayout bar = new LinearLayout(a);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(CREAM);
        bar.setPadding(dp(14), dp(9), dp(10), dp(9));
        TextView name = text("SS-APP // " + upper(title), 12, GROUND, monoBold);
        name.setLetterSpacing(0.14f);
        name.setSingleLine(true);
        bar.addView(name, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        TextView x = text("×", 14, GROUND, monoBold);
        x.setGravity(Gravity.CENTER);
        GradientDrawable xb = new GradientDrawable();
        xb.setStroke(dp(2), GROUND);
        x.setBackground(xb);
        x.setIncludeFontPadding(false);
        x.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        bar.addView(x, new LinearLayout.LayoutParams(dp(20), dp(20)));
        w.addView(bar);
        return w;
    }

    LinearLayout body(LinearLayout window) {
        LinearLayout b = new LinearLayout(a);
        b.setOrientation(LinearLayout.VERTICAL);
        b.setPadding(dp(16), dp(16), dp(16), dp(18));
        window.addView(b);
        return b;
    }

    /** A key: rose for the one thing to do (primary), plain with a cream border for the rest. */
    Button key(String s, boolean primary, View.OnClickListener click) {
        Button b = new Button(a);
        b.setText(upper(s));
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, primary ? 16 : 13);
        b.setTypeface(monoBold);
        b.setLetterSpacing(0.08f);
        b.setStateListAnimator(null);
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        dress(b, primary);
        b.setOnClickListener(click);
        return b;
    }

    void dress(Button b, boolean primary) {
        int fill = primary ? ROSE : KEY, border = primary ? VOID : CREAM, sh = primary ? 6 : 4;
        StateListDrawable look = new StateListDrawable();
        look.addState(new int[] { android.R.attr.state_pressed }, boxed(fill, border, 3, sh, sh / 2));
        look.addState(new int[] {}, boxed(fill, border, 3, sh, 0));
        b.setBackground(look);
        b.setTextColor(CREAM);
        int v = primary ? 15 : 11;
        b.setPadding(dp(14), dp(v), dp(14 + sh), dp(v + sh));
    }

    /** A big choice: a title and a sentence on a key, as the website's download picker draws them. */
    LinearLayout choice(String tag, String title, String about, View.OnClickListener click) {
        LinearLayout c = new LinearLayout(a);
        c.setOrientation(LinearLayout.HORIZONTAL);
        c.setGravity(Gravity.CENTER_VERTICAL);
        StateListDrawable look = new StateListDrawable();
        look.addState(new int[] { android.R.attr.state_pressed }, boxed(WELL, CREAM, 3, 6, 3));
        look.addState(new int[] {}, boxed(WELL, STONE, 3, 6, 0));
        c.setBackground(look);
        c.setPadding(dp(14), dp(14), dp(14 + 6), dp(14 + 6));
        c.setClickable(true);
        c.setFocusable(true);
        c.setOnClickListener(click);
        TextView t = text(tag, 14, LCD_INK, monoBold);
        t.setGravity(Gravity.CENTER);
        t.setBackgroundColor(MINT);
        t.setPadding(dp(8), dp(9), dp(8), dp(9));
        t.setMinWidth(dp(56));
        c.addView(t);
        LinearLayout words = new LinearLayout(a);
        words.setOrientation(LinearLayout.VERTICAL);
        words.setPadding(dp(14), 0, 0, 0);
        words.addView(text(upper(title), 17, CREAM, display));
        TextView s = sentence(about, 13, STONE);
        s.setPadding(0, dp(3), 0, 0);
        words.addView(s);
        c.addView(words, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        return c;
    }

    TextView link(String s, View.OnClickListener click) {
        TextView t = text(s, 13, CREAM, mono);
        t.setPaintFlags(t.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
        t.setLineSpacing(0, 1.2f);
        t.setPadding(0, dp(14), 0, dp(4));
        t.setGravity(Gravity.START);
        t.setOnClickListener(click);
        return t;
    }

    LinearLayout.LayoutParams full(int top) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(top);
        return lp;
    }

    static LinearLayout.LayoutParams weight() { return new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1); }

    View space(int w) {
        View v = new View(a);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(w), 1));
        return v;
    }

    /** Android 15 draws apps under the status and navigation bars: a view that keeps its content clear of them. */
    static void clearOfBars(View v) {
        v.setOnApplyWindowInsetsListener((view, in) -> {
            int top, bottom, left, right;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                top = bars.top; bottom = bars.bottom; left = bars.left; right = bars.right;
            } else {
                top = in.getSystemWindowInsetTop(); bottom = in.getSystemWindowInsetBottom();
                left = in.getSystemWindowInsetLeft(); right = in.getSystemWindowInsetRight();
            }
            view.setPadding(left, top, right, bottom);
            return in;
        });
    }
}
