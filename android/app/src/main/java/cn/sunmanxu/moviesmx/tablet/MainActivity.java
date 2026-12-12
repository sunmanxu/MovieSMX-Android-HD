package cn.sunmanxu.moviesmx.tablet;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * targetSdk 36 在 Android 15+ 上强制 edge-to-edge：WebView 会铺满整块屏幕，
 * 顶部状态栏、底部导航条 / 平板任务栏都会压在界面上。
 *
 * 这里做两件事：
 * 1) 隐藏系统栏（BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE：需要时从边缘上滑还能唤出），
 *    平板任务栏就不会浮在界面上挡操作；
 * 2) 把系统栏实际占的高度写成 CSS 变量（--inset-*），渲染层再留一道安全余量，
 *    系统栏被唤出时也不会压住内容。
 *
 * 注意：手势导航模式下 systemBars 的底部 inset 常常是 0（手势条是浮层），
 * 所以样式里对底部另留了固定余量，不单纯依赖这两个变量。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final WebView web = getBridge().getWebView();
        final View decor = getWindow().getDecorView();

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), decor);
        ctrl.hide(WindowInsetsCompat.Type.systemBars());
        ctrl.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);

        // 看片时别自动息屏（@capacitor/keep-awake 在 8.x 已经没有可用版本，直接走原生 flag）
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // 页面这时可能还没加载完，多推几次，最后几次落在页面就绪之后
        for (int i = 0; i < 6; i++) {
            decor.postDelayed(() -> pushInsets(web, decor), 300L * (i + 1));
        }
    }

    /** 横竖屏切换 Activity 不重建（configChanges 接管了），insets 会变，重新推一遍 */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        final WebView web = getBridge().getWebView();
        final View decor = getWindow().getDecorView();
        decor.postDelayed(() -> pushInsets(web, decor), 200);
        decor.postDelayed(() -> pushInsets(web, decor), 900);
    }

    /** 把系统栏尺寸换成 CSS 像素写进根元素，单位换算交给 WebView 自己的 devicePixelRatio */
    private void pushInsets(final WebView web, final View decor) {
        WindowInsetsCompat wi = ViewCompat.getRootWindowInsets(decor);
        if (wi == null || web == null) return;

        Insets bars = wi.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
        );
        Insets ime = wi.getInsets(WindowInsetsCompat.Type.ime());
        int bottom = Math.max(bars.bottom, ime.bottom);

        final String js =
                "document.documentElement.style.setProperty('--inset-top', (" + bars.top + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-bottom', (" + bottom + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-left', (" + bars.left + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-right', (" + bars.right + " / (window.devicePixelRatio || 1)) + 'px');";

        web.post(() -> web.evaluateJavascript(js, null));
    }
}
