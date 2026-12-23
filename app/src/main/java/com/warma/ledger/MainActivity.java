package com.warma.ledger;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
    static volatile MainActivity sCurrent;

    static final int REQ_FILE_CHOOSER = 1001;
    static final int REQ_SAVE_DOCUMENT = 1002;

    WebView webView;
    ValueCallback<Uri[]> filePathCallback;
    String pendingSaveContent = null;
    final Handler mainHandler = new Handler(Looper.getMainLooper());
    final ExecutorService httpPool = Executors.newCachedThreadPool();
    final ConcurrentHashMap<String, HttpURLConnection> activeStreams = new ConcurrentHashMap<>();
    final AtomicBoolean updateDownloadInFlight = new AtomicBoolean(false);

    final UpdateInstallManager updateInstallManager = new UpdateInstallManager(this);

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sCurrent = this;
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#FFF8F5"));
        window.setNavigationBarColor(Color.parseColor("#FFFFFF"));
        applySystemBarIcons(true);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#FFF8F5"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(this), "AndroidBridge");
        webView.setWebViewClient(new LocalWebViewClient(this));
        webView.setWebChromeClient(new LocalChromeClient(this));
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    void applySystemBarIcons(boolean darkIcons) {
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (darkIcons) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        } else {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
    }

    void evalJs(String script) {
        mainHandler.post(new EvalJsTask(this, script));
    }

    void superBackPressed() {
        super.onBackPressed();
    }

    String getAppVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (info != null && info.versionName != null) return info.versionName;
        } catch (Exception ignored) {
        }
        return "2.1.2";
    }

    private void accumDirStats(File dir, long[] acc) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if (f.isDirectory()) {
                accumDirStats(f, acc);
            } else if (f.isFile()) {
                acc[0] += 1;
                acc[1] += f.length();
            }
        }
    }

    private void deleteDirContents(File dir, long[] acc) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if (f.isDirectory()) {
                deleteDirContents(f, acc);
                try { f.delete(); } catch (Exception ignored) {}
            } else if (f.isFile()) {
                long len = f.length();
                try {
                    if (f.delete()) {
                        acc[0] += 1;
                        acc[1] += len;
                    }
                } catch (Exception ignored) {}
            }
        }
    }

    String getCacheStatsJson() {
        long[] acc = new long[]{0L, 0L};
        try {
            accumDirStats(getCacheDir(), acc);
            File ext = getExternalCacheDir();
            if (ext != null) accumDirStats(ext, acc);
            JSONObject obj = new JSONObject();
            obj.put("files", acc[0]);
            obj.put("bytes", acc[1]);
            return obj.toString();
        } catch (Exception ignored) {
            return "{\"files\":0,\"bytes\":0}";
        }
    }

    String clearAppCacheJson() {
        long[] acc = new long[]{0L, 0L};
        try {
            deleteDirContents(getCacheDir(), acc);
            File ext = getExternalCacheDir();
            if (ext != null) deleteDirContents(ext, acc);
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        try { webView.clearCache(false); } catch (Exception ignored) {}
                    }
                }
            });
            JSONObject obj = new JSONObject();
            obj.put("clearedFiles", acc[0]);
            obj.put("clearedBytes", acc[1]);
            return obj.toString();
        } catch (Exception ignored) {
            return "{\"clearedFiles\":0,\"clearedBytes\":0}";
        }
    }

    String getDeviceSummaryJson() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            JSONObject obj = new JSONObject();
            obj.put("versionName", info != null && info.versionName != null ? info.versionName : "2.1.2");
            obj.put("versionCode", info != null ? info.versionCode : 5);
            obj.put("sdkInt", Build.VERSION.SDK_INT);
            obj.put("release", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
            obj.put("brand", Build.BRAND != null ? Build.BRAND : "");
            obj.put("model", Build.MODEL != null ? Build.MODEL : "");
            return obj.toString();
        } catch (Exception ignored) {
            return "{}";
        }
    }

    void openExternalUrl(String url) {
        if (url == null) return;
        final String trimmed = url.trim();
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    void installApkUpdate(String url, String fileName) {
        if (url == null) return;
        final String trimmed = url.trim();
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return;
        updateInstallManager.installApkUpdate(trimmed, fileName);
    }

    void onPackageInstallerResult(int status, String message) {
        String detail = (message == null || message.trim().isEmpty()) ? "" : "：" + message;
        switch (status) {
            case PackageInstaller.STATUS_SUCCESS:
                emitUpdateStatus("installed", "安装完成，请重新打开应用");
                break;
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                emitUpdateStatus("install_cancelled", "已取消安装");
                break;
            case PackageInstaller.STATUS_FAILURE_BLOCKED:
                emitUpdateStatus("error", "系统阻止了安装" + detail);
                break;
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
                emitUpdateStatus("error", "安装包签名或版本与已安装应用冲突" + detail);
                break;
            case PackageInstaller.STATUS_FAILURE_INVALID:
                emitUpdateStatus("error", "安装包无效或已损坏" + detail);
                break;
            case PackageInstaller.STATUS_FAILURE_STORAGE:
                emitUpdateStatus("error", "存储空间不足或存储异常" + detail);
                break;
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                emitUpdateStatus("error", "安装包与当前系统或设备不兼容" + detail);
                break;
            case PackageInstaller.STATUS_FAILURE:
            default:
                emitUpdateStatus("error", "系统包管理器安装失败" + detail);
                break;
        }
    }

    void emitUpdateStatus(String code, String message) {
        evalJs("window.__onNativeUpdateStatus && window.__onNativeUpdateStatus(" +
                JSONObject.quote(code) + "," + JSONObject.quote(message) + ")");
    }

    void emitUpdateProgress(double pct, long downloaded, long total, String stage) {
        String safePct = String.format(java.util.Locale.US, "%.1f", pct);
        evalJs("window.__onNativeUpdateProgress && window.__onNativeUpdateProgress(" +
                safePct + "," + downloaded + "," + total + "," + JSONObject.quote(stage) + ")");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
        } else if (requestCode == REQ_SAVE_DOCUMENT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSaveContent != null) {
                Uri uri = data.getData();
                OutputStream os = null;
                try {
                    os = getContentResolver().openOutputStream(uri, "wt");
                    if (os != null) {
                        os.write(pendingSaveContent.getBytes(StandardCharsets.UTF_8));
                        os.flush();
                    }
                    evalJs("window.__onNativeToast && window.__onNativeToast('文件已保存成功')");
                } catch (Exception e) {
                    evalJs("window.__onNativeToast && window.__onNativeToast('保存失败: " + escapeSingle(e.getMessage()) + "')");
                } finally {
                    if (os != null) {
                        try { os.close(); } catch (Exception ignored) {}
                    }
                }
            }
            pendingSaveContent = null;
        }
    }

    private String escapeSingle(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(window.__handleAndroidBack ? window.__handleAndroidBack() : false)", new BackCallback(this));
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        for (HttpURLConnection conn : activeStreams.values()) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
            }
        }
        activeStreams.clear();
        httpPool.shutdownNow();
        if (sCurrent == this) sCurrent = null;
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}

final class LocalWebViewClient extends WebViewClient {
    private final MainActivity act;
    LocalWebViewClient(MainActivity act) {
        this.act = act;
    }
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String scheme = uri.getScheme();
        if ("file".equalsIgnoreCase(scheme) || "about".equalsIgnoreCase(scheme) || "data".equalsIgnoreCase(scheme)) {
            return false;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            act.startActivity(intent);
        } catch (Exception ignored) {
        }
        return true;
    }
}

final class LocalChromeClient extends WebChromeClient {
    private final MainActivity act;
    LocalChromeClient(MainActivity act) {
        this.act = act;
    }
    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (act.filePathCallback != null) {
            act.filePathCallback.onReceiveValue(null);
        }
        act.filePathCallback = callback;
        try {
            Intent intent = params.createIntent();
            act.startActivityForResult(intent, MainActivity.REQ_FILE_CHOOSER);
        } catch (Exception e) {
            act.filePathCallback = null;
            return false;
        }
        return true;
    }
}

final class EvalJsTask implements Runnable {
    private final MainActivity act;
    private final String script;
    EvalJsTask(MainActivity act, String script) {
        this.act = act;
        this.script = script;
    }
    @Override
    public void run() {
        if (act.webView != null) {
            act.webView.evaluateJavascript(script, null);
        }
    }
}

final class BackCallback implements ValueCallback<String> {
    private final MainActivity act;
    BackCallback(MainActivity act) {
        this.act = act;
    }
    @Override
    public void onReceiveValue(String value) {
        if (!"true".equals(value)) {
            if (act.webView != null && act.webView.canGoBack()) {
                act.webView.goBack();
            } else {
                act.superBackPressed();
            }
        }
    }
}

final class SystemBarsTask implements Runnable {
    private final MainActivity act;
    private final String statusHex;
    private final String navHex;
    private final boolean darkIcons;
    SystemBarsTask(MainActivity act, String statusHex, String navHex, boolean darkIcons) {
        this.act = act;
        this.statusHex = statusHex;
        this.navHex = navHex;
        this.darkIcons = darkIcons;
    }
    @Override
    public void run() {
        try {
            Window w = act.getWindow();
            w.setStatusBarColor(Color.parseColor(statusHex));
            w.setNavigationBarColor(Color.parseColor(navHex));
            act.applySystemBarIcons(darkIcons);
        } catch (Exception ignored) {
        }
    }
}

final class ShareTask implements Runnable {
    private final MainActivity act;
    private final String title;
    private final String content;
    ShareTask(MainActivity act, String title, String content) {
        this.act = act;
        this.title = title;
        this.content = content;
    }
    @Override
    public void run() {
        try {
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.putExtra(Intent.EXTRA_TITLE, title);
            sendIntent.putExtra(Intent.EXTRA_TEXT, content);
            sendIntent.setType("text/plain");
            act.startActivity(Intent.createChooser(sendIntent, title));
        } catch (Exception ignored) {
        }
    }
}

final class ExportTask implements Runnable {
    private final MainActivity act;
    private final String filename;
    private final String mimeType;
    private final String content;
    ExportTask(MainActivity act, String filename, String mimeType, String content) {
        this.act = act;
        this.filename = filename;
        this.mimeType = mimeType;
        this.content = content;
    }
    @Override
    public void run() {
        try {
            act.pendingSaveContent = content;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mimeType != null && !mimeType.isEmpty() ? mimeType : "application/octet-stream");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            act.startActivityForResult(intent, MainActivity.REQ_SAVE_DOCUMENT);
        } catch (Exception e) {
            act.mainHandler.post(new ShareTask(act, filename, content));
        }
    }
}

final class DisconnectTask implements Runnable {
    private final HttpURLConnection conn;
    DisconnectTask(HttpURLConnection conn) {
        this.conn = conn;
    }
    @Override
    public void run() {
        try {
            conn.disconnect();
        } catch (Exception ignored) {
        }
    }
}

final class HttpRequestTask implements Runnable {
    private final MainActivity act;
    private final String reqId;
    private final String method;
    private final String urlStr;
    private final String headersJson;
    private final String bodyStr;
    private final int timeoutMs;

    HttpRequestTask(MainActivity act, String reqId, String method, String urlStr, String headersJson, String bodyStr, int timeoutMs) {
        this.act = act;
        this.reqId = reqId;
        this.method = method;
        this.urlStr = urlStr;
        this.headersJson = headersJson;
        this.bodyStr = bodyStr;
        this.timeoutMs = timeoutMs;
    }

    @Override
    public void run() {
        HttpURLConnection conn = null;
        int status = 0;
        String respBody = "";
        String errMsg = "";
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method != null ? method : "GET");
            int to = timeoutMs > 0 ? timeoutMs : 60000;
            conn.setConnectTimeout(Math.min(to, 20000));
            conn.setReadTimeout(to);
            conn.setInstanceFollowRedirects(true);

            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject hdrs = new JSONObject(headersJson);
                Iterator<String> keys = hdrs.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    conn.setRequestProperty(k, hdrs.optString(k, ""));
                }
            }

            if (bodyStr != null && !bodyStr.isEmpty() && !"GET".equalsIgnoreCase(method)) {
                conn.setDoOutput(true);
                byte[] bytes = bodyStr.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bytes.length);
                OutputStream os = conn.getOutputStream();
                try {
                    os.write(bytes);
                    os.flush();
                } finally {
                    try { os.close(); } catch (Exception ignored) {}
                }
            }

            status = conn.getResponseCode();
            InputStream is = (status >= 200 && status < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (is != null) {
                StringBuilder sb = new StringBuilder();
                BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                try {
                    char[] buf = new char[4096];
                    int n;
                    while ((n = br.read(buf)) != -1) {
                        sb.append(buf, 0, n);
                    }
                } finally {
                    try { br.close(); } catch (Exception ignored) {}
                }
                respBody = sb.toString();
            }
        } catch (Exception e) {
            errMsg = e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "request failed");
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        act.evalJs("window.__onNativeHttpResult(" +
                JSONObject.quote(reqId) + "," +
                status + "," +
                JSONObject.quote(respBody) + "," +
                JSONObject.quote(errMsg) + ")");
    }
}

final class HttpStreamTask implements Runnable {
    private final MainActivity act;
    private final String reqId;
    private final String urlStr;
    private final String headersJson;
    private final String bodyStr;
    private final int timeoutMs;

    HttpStreamTask(MainActivity act, String reqId, String urlStr, String headersJson, String bodyStr, int timeoutMs) {
        this.act = act;
        this.reqId = reqId;
        this.urlStr = urlStr;
        this.headersJson = headersJson;
        this.bodyStr = bodyStr;
        this.timeoutMs = timeoutMs;
    }

    @Override
    public void run() {
        HttpURLConnection conn = null;
        int status = 0;
        String errMsg = "";
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            act.activeStreams.put(reqId, conn);
            conn.setRequestMethod("POST");
            int to = timeoutMs > 0 ? timeoutMs : 120000;
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(to);
            conn.setInstanceFollowRedirects(true);

            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject hdrs = new JSONObject(headersJson);
                Iterator<String> keys = hdrs.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    conn.setRequestProperty(k, hdrs.optString(k, ""));
                }
            }

            if (bodyStr != null && !bodyStr.isEmpty()) {
                conn.setDoOutput(true);
                byte[] bytes = bodyStr.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bytes.length);
                OutputStream os = conn.getOutputStream();
                try {
                    os.write(bytes);
                    os.flush();
                } finally {
                    try { os.close(); } catch (Exception ignored) {}
                }
            }

            status = conn.getResponseCode();
            InputStream is = (status >= 200 && status < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (status < 200 || status >= 400) {
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                    try {
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line).append('\n');
                        }
                    } finally {
                        try { br.close(); } catch (Exception ignored) {}
                    }
                }
                errMsg = sb.toString();
            } else if (is != null) {
                BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                try {
                    String line;
                    while ((line = br.readLine()) != null) {
                        act.evalJs("window.__onNativeStreamLine(" +
                                JSONObject.quote(reqId) + "," +
                                JSONObject.quote(line) + ")");
                    }
                } finally {
                    try { br.close(); } catch (Exception ignored) {}
                }
            }
        } catch (Exception e) {
            errMsg = e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "stream ended");
        } finally {
            act.activeStreams.remove(reqId);
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        act.evalJs("window.__onNativeStreamDone(" +
                JSONObject.quote(reqId) + "," +
                status + "," +
                JSONObject.quote(errMsg) + ")");
    }
}
