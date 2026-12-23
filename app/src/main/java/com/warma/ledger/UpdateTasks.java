package com.warma.ledger;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class UpdateInstallManager {
    private final MainActivity act;

    UpdateInstallManager(MainActivity act) {
        this.act = act;
    }

    void installApkUpdate(String urlStr, String fileName) {
        startDownload(urlStr, fileName);
    }

    void startDownload(String urlStr, String fileName) {
        if (!act.updateDownloadInFlight.compareAndSet(false, true)) {
            act.emitUpdateStatus("downloading", "已有更新包正在下载");
            return;
        }
        act.emitUpdateStatus("downloading", "开始下载更新安装包");
        try {
            act.httpPool.execute(new DownloadUpdateTask(act, urlStr, fileName));
        } catch (Exception e) {
            act.updateDownloadInFlight.set(false);
            act.emitUpdateStatus("error", "无法启动下载任务: " + safeMessage(e));
        }
    }

    void installDownloadedApk(File apkFile) {
        PackageInstaller.Session session = null;
        boolean committed = false;
        try {
            if (!apkFile.isFile() || apkFile.length() <= 0) {
                throw new IOException("安装包文件不存在");
            }
            PackageInstaller installer = act.getPackageManager().getPackageInstaller();
            if (installer == null) throw new IOException("系统包管理器不可用");

            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                    PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setSize(apkFile.length());
            if (Build.VERSION.SDK_INT >= 31) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            }

            int sessionId = installer.createSession(params);
            session = installer.openSession(sessionId);
            try (InputStream in = new FileInputStream(apkFile);
                 OutputStream out = session.openWrite("base.apk", 0, apkFile.length())) {
                byte[] buf = new byte[16384];
                long copied = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    copied += n;
                }
                if (copied != apkFile.length()) throw new IOException("读取安装包不完整");
                session.fsync(out);
            }

            Intent resultIntent = new Intent(act, InstallResultReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pendingResult = PendingIntent.getBroadcast(act, sessionId, resultIntent, flags);
            session.commit(pendingResult.getIntentSender());
            committed = true;
            act.emitUpdateStatus("installing", "已交给系统包管理器，请按系统提示确认安装");
        } catch (Exception e) {
            if (session != null && !committed) {
                try { session.abandon(); } catch (Exception ignored) {}
            }
            act.emitUpdateStatus("error", "无法调用系统包管理器: " + safeMessage(e));
        } finally {
            if (session != null) {
                try { session.close(); } catch (Exception ignored) {}
            }
        }
    }

    static void handleInstallResult(Context context, Intent intent) {
        if (intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                } catch (Exception e) {
                    MainActivity current = MainActivity.sCurrent;
                    if (current != null) {
                        current.emitUpdateStatus("error", "无法打开系统安装界面: " + safeMessage(e));
                    }
                }
            } else {
                MainActivity current = MainActivity.sCurrent;
                if (current != null) {
                    current.emitUpdateStatus("error", "系统未返回安装确认界面");
                }
            }
            return;
        }
        MainActivity current = MainActivity.sCurrent;
        if (current != null) current.onPackageInstallerResult(status, message);
    }

    static String safeMessage(Throwable e) {
        if (e == null) return "未知错误";
        String msg = e.getMessage();
        return (msg == null || msg.trim().isEmpty()) ? e.getClass().getSimpleName() : msg;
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
            act.updateInstallManager.installDownloadedApk(targetFile);
        } catch (Exception e) {
            act.emitUpdateStatus("error", UpdateInstallManager.safeMessage(e));
        } finally {
            act.updateDownloadInFlight.set(false);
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
