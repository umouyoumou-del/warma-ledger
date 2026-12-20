package com.warma.ledger;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class UpdateInstallManager {
    private final MainActivity act;

    UpdateInstallManager(MainActivity act) {
        this.act = act;
    }

    void installApkUpdate(String urlStr, String fileName) {
        if (Build.VERSION.SDK_INT >= 26 && !act.getPackageManager().canRequestPackageInstalls()) {
            act.pendingUpdateUrl = urlStr;
            act.pendingUpdateFileName = fileName;
            act.pendingUpdatePermission = true;
            act.emitUpdateStatus("permission_required", "需要允许安装未知来源应用");
            act.requestInstallPermissionScreen();
            return;
        }
        startDownload(urlStr, fileName);
    }

    void startDownload(String urlStr, String fileName) {
        act.emitUpdateStatus("downloading", "开始下载更新安装包");
        act.httpPool.execute(new DownloadUpdateTask(act, urlStr, fileName));
    }

    void launchInstaller(File apkFile) {
        try {
            Uri uri = Uri.parse("content://" + ApkFileProvider.AUTHORITY + "/" + Uri.encode(apkFile.getName()));
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            act.startActivity(intent);
            act.emitUpdateStatus("installing", "已调起系统安装器");
        } catch (Exception e) {
            act.emitUpdateStatus("error", "无法调起安装器: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }
}

final class DownloadUpdateTask implements Runnable {
    private final MainActivity act;
    private final String urlStr;
    private final String fileName;

    DownloadUpdateTask(MainActivity act, String urlStr, String fileName) {
        this.act = act;
        this.urlStr = urlStr;
        this.fileName = fileName;
    }

    static String sanitizeName(String name) {
        String base = (name == null || name.trim().isEmpty()) ? "warma-ledger-update.apk" : name.trim();
        base = base.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!base.toLowerCase().endsWith(".apk")) base += ".apk";
        return base;
    }

    @Override
    public void run() {
        HttpURLConnection conn = null;
        InputStream in = null;
        FileOutputStream out = null;
        File partFile = null;
        File targetFile = null;
        try {
            File dir = new File(act.getCacheDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建更新目录");
            File[] oldFiles = dir.listFiles();
            if (oldFiles != null) {
                for (File f : oldFiles) {
                    if (f.isFile() && f.getName().endsWith(".apk")) f.delete();
                }
            }
            targetFile = new File(dir, sanitizeName(fileName));
            partFile = new File(dir, targetFile.getName() + ".part");

            String currentUrl = urlStr;
            HttpURLConnection finalConn = null;
            for (int redirect = 0; redirect < 6; redirect++) {
                URL u = new URL(currentUrl);
                conn = (HttpURLConnection) u.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("User-Agent", "WarmaLedger-Android");
                conn.setRequestProperty("Accept", "application/octet-stream");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.isEmpty()) throw new IOException("下载重定向缺少地址");
                    currentUrl = new URL(u, loc).toString();
                    continue;
                }
                if (code < 200 || code >= 300) throw new IOException("下载失败 HTTP " + code);
                finalConn = conn;
                break;
            }
            if (finalConn == null) throw new IOException("下载重定向次数过多");
            conn = finalConn;

            long total = conn.getContentLengthLong();
            if (total <= 0) {
                String cl = conn.getHeaderField("Content-Length");
                if (cl != null) {
                    try { total = Long.parseLong(cl); } catch (Exception ignored) {}
                }
            }

            in = new BufferedInputStream(conn.getInputStream());
            out = new FileOutputStream(partFile);
            byte[] buf = new byte[16384];
            long downloaded = 0;
            long lastEmit = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                downloaded += n;
                long now = System.currentTimeMillis();
                if (now - lastEmit >= 120 || (total > 0 && downloaded >= total)) {
                    lastEmit = now;
                    double pct = total > 0 ? Math.min(100.0, (downloaded * 100.0) / total) : 0.0;
                    act.emitUpdateProgress(pct, downloaded, total, "downloading");
                }
            }
            out.flush();
            out.close();
            out = null;
            in.close();
            in = null;
            conn.disconnect();
            conn = null;

            if (downloaded < 1024) throw new IOException("安装包文件大小异常");
            if (total > 0 && downloaded != total) throw new IOException("安装包下载不完整");

            FileInputStream fis = new FileInputStream(partFile);
            byte[] magic = new byte[2];
            int mr;
            try {
                mr = fis.read(magic);
            } finally {
                fis.close();
            }
            if (mr < 2 || magic[0] != 'P' || magic[1] != 'K') {
                throw new IOException("下载文件不是有效的 APK");
            }

            if (targetFile.exists()) targetFile.delete();
            if (!partFile.renameTo(targetFile)) throw new IOException("保存安装包失败");
            partFile = null;

            act.emitUpdateProgress(100.0, downloaded, downloaded, "downloaded");
            act.emitUpdateStatus("downloaded", "下载完成");
            new UpdateInstallManager(act).launchInstaller(targetFile);
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            act.emitUpdateStatus("error", msg);
        } finally {
            if (out != null) {
                try { out.close(); } catch (Exception ignored) {}
            }
            if (in != null) {
                try { in.close(); } catch (Exception ignored) {}
            }
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
            if (partFile != null && partFile.exists()) partFile.delete();
        }
    }
}
