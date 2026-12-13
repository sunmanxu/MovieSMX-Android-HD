package cn.sunmanxu.moviesmx.tablet;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** 极小的系统壳层插件：播放页沉浸全屏 + App 内更新（下载 APK、拉起系统安装器） */
@CapacitorPlugin(name = "Shell")
public class ShellPlugin extends Plugin {

    private Thread dlThread;
    private volatile boolean dlCancel;

    @PluginMethod
    public void setImmersive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).setImmersive(on);
        }
        call.resolve();
    }

    /** 是否允许本应用安装 APK（Android 8+ 需要用户授权一次） */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ok = getContext().getPackageManager().canRequestPackageInstalls();
        }
        r.put("granted", ok);
        call.resolve(r);
    }

    /** 跳系统「安装未知应用」授权页 */
    @PluginMethod
    public void requestInstallPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception e) {
                // 个别 ROM 没有这个页面，退回应用详情页
                Intent i2 = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getContext().getPackageName()));
                i2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i2);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        dlCancel = true;
        call.resolve();
    }

    /**
     * 在 App 内下载 APK 到私有缓存目录。支持断点续传（.part 文件），进度通过 progress 事件推送。
     * resolve: { path, size }
     */
    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url");
        final String fileName = call.getString("fileName", "update.apk");
        if (url == null || url.isEmpty()) {
            call.reject("缺少下载地址");
            return;
        }
        if (dlThread != null && dlThread.isAlive()) {
            call.reject("已有下载在进行");
            return;
        }

        final File dir = new File(getContext().getCacheDir(), "update");
        if (!dir.exists() && !dir.mkdirs()) {
            call.reject("无法创建缓存目录");
            return;
        }
        final File out = new File(dir, fileName);
        final File part = new File(dir, fileName + ".part");
        dlCancel = false;

        dlThread = new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                FileOutputStream fos = null;
                try {
                    long startAt = part.exists() ? part.length() : 0L;
                    conn = open(url, startAt);
                    int code = conn.getResponseCode();
                    if (startAt > 0 && code == HttpURLConnection.HTTP_OK) {
                        // 服务端不支持续传，从头来
                        startAt = 0L;
                    } else if (startAt > 0 && code != HttpURLConnection.HTTP_PARTIAL) {
                        startAt = 0L;
                        conn.disconnect();
                        conn = open(url, 0L);
                    }
                    long total = conn.getContentLengthLong();
                    if (total > 0) total += startAt;

                    InputStream in = conn.getInputStream();
                    fos = new FileOutputStream(part, startAt > 0);

                    byte[] buf = new byte[64 * 1024];
                    long got = startAt;
                    long lastTick = 0L;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (dlCancel) throw new IOException("cancelled");
                        fos.write(buf, 0, n);
                        got += n;
                        long now = System.currentTimeMillis();
                        int percent = total > 0 ? (int) (got * 100 / total) : 0;
                        if (now - lastTick > 180 || (total > 0 && percent == 100)) {
                            lastTick = now;
                            JSObject p = new JSObject();
                            p.put("received", got);
                            p.put("total", total);
                            p.put("percent", percent);
                            notifyListeners("progress", p);
                        }
                    }
                    fos.flush();
                    fos.close();
                    fos = null;
                    in.close();

                    if (out.exists() && !out.delete()) throw new IOException("旧文件删不掉");
                    if (!part.renameTo(out)) throw new IOException("改名失败");

                    JSObject r = new JSObject();
                    r.put("path", out.getAbsolutePath());
                    r.put("size", out.length());
                    call.resolve(r);
                } catch (Exception e) {
                    String msg = e.getMessage() == null ? "下载失败" : e.getMessage();
                    if ("cancelled".equals(msg)) {
                        call.reject("已取消");
                    } else {
                        call.reject(msg);
                    }
                } finally {
                    try {
                        if (fos != null) fos.close();
                    } catch (IOException ignored) {
                    }
                    if (conn != null) conn.disconnect();
                }
            }
        }, "smx-apk-download");
        dlThread.start();
    }

    /** 拉起系统安装器（FileProvider 授权读） */
    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null) {
            call.reject("缺少文件路径");
            return;
        }
        File f = new File(path);
        if (!f.exists() || f.length() <= 0) {
            call.reject("安装包不存在");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(),
                    getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("拉起安装器失败：" + e.getMessage());
        }
    }

    /** 已下载好的安装包（用于重进 App 后续装） */
    @PluginMethod
    public void cachedApk(PluginCall call) {
        File dir = new File(getContext().getCacheDir(), "update");
        JSObject r = new JSObject();
        r.put("path", "");
        r.put("size", 0);
        File[] fs = dir.listFiles();
        if (fs != null) {
            for (File f : fs) {
                if (f.getName().endsWith(".apk") && f.length() > 0) {
                    r.put("path", f.getAbsolutePath());
                    r.put("size", f.length());
                    r.put("name", f.getName());
                    break;
                }
            }
        }
        call.resolve(r);
    }

    private HttpURLConnection open(String urlStr, long startAt) throws IOException {
        String cur = urlStr;
        for (int hop = 0; hop < 8; hop++) {
            URL u = new URL(cur);
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "MovieSMX-Android");
            c.setRequestProperty("Accept", "*/*");
            if (startAt > 0) c.setRequestProperty("Range", "bytes=" + startAt + "-");
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new IOException("重定向无地址");
                cur = loc.startsWith("http") ? loc : new URL(u, loc).toString();
                continue;
            }
            return c;
        }
        throw new IOException("重定向过多");
    }
}
