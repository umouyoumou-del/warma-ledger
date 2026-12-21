package com.warma.ledger;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;

import java.net.HttpURLConnection;

public class AndroidBridge {
    private final MainActivity act;

    public AndroidBridge(MainActivity act) {
        this.act = act;
    }

    @JavascriptInterface
    public boolean isNativeAndroid() {
        return true;
    }

    @JavascriptInterface
    public String getAppVersionName() {
        return act.getAppVersionName();
    }

    @JavascriptInterface
    public String getCacheStatsJson() {
        return act.getCacheStatsJson();
    }

    @JavascriptInterface
    public String clearAppCacheJson() {
        return act.clearAppCacheJson();
    }

    @JavascriptInterface
    public String getDeviceSummaryJson() {
        return act.getDeviceSummaryJson();
    }

    @JavascriptInterface
    public void openUrl(String url) {
        act.openExternalUrl(url);
    }

    @JavascriptInterface
    public void installUpdateApk(String url, String fileName) {
        act.installApkUpdate(url, fileName);
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            Vibrator v = (Vibrator) act.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                int dur = Math.max(5, Math.min(ms, 100));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(dur);
                }
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void setSystemBars(String statusHex, String navHex, boolean darkIcons) {
        act.mainHandler.post(new SystemBarsTask(act, statusHex, navHex, darkIcons));
    }

    @JavascriptInterface
    public void exportFile(String filename, String mimeType, String content) {
        act.mainHandler.post(new ExportTask(act, filename, mimeType, content));
    }

    @JavascriptInterface
    public void shareText(String title, String content) {
        act.mainHandler.post(new ShareTask(act, title, content));
    }

    @JavascriptInterface
    public void abortStream(String reqId) {
        HttpURLConnection conn = act.activeStreams.remove(reqId);
        if (conn != null) {
            act.httpPool.execute(new DisconnectTask(conn));
        }
    }

    @JavascriptInterface
    public void httpRequestAsync(String reqId, String method, String urlStr, String headersJson, String bodyStr, int timeoutMs) {
        act.httpPool.execute(new HttpRequestTask(act, reqId, method, urlStr, headersJson, bodyStr, timeoutMs));
    }

    @JavascriptInterface
    public void httpStreamAsync(String reqId, String urlStr, String headersJson, String bodyStr, int timeoutMs) {
        act.httpPool.execute(new HttpStreamTask(act, reqId, urlStr, headersJson, bodyStr, timeoutMs));
    }
}
