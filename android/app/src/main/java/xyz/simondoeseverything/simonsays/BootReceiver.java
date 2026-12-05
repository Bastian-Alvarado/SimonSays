/*
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */
package xyz.simondoeseverything.simonsays;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Starts SimonSays again when the phone turns on ("Start when the phone turns
 * on"), and after the app is updated: each only if it was running before.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (!Home.wanted(c)) return;
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) && !Home.startOnBoot(c)) return;
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            try {
                ServerService.start(c);
            } catch (Exception ignored) {
                // Android refused a start from here: it starts when the app is opened.
            }
        }
    }
}
