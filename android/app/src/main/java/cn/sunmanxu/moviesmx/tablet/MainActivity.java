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
 * 系统栏处理约定（所有安卓项目都按这套来）：
 *
 * 不去全屏沉浸，系统状态栏 / 任务栏保持常驻可见，界面主动让出它们占的位置 ——
 * 这样任务栏永远压在空白区里，不会盖住内容。
 *
 * Android 15+ 强制 edge-to-edge，WebView 会铺到最边上，所以要做两件事：
 * 1) 显式把系统栏显示出来（有些 launch 主题会把它们设成隐藏）；
 * 2) 把系统栏实际占的高度写成 CSS 变量（--inset-*），渲染层据此留白。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final WebView web = getBridge().getWebView();
        final View decor = getWindow().getDecorView();

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), decor);
        // 状态栏和导航栏/任务栏都常驻，不做沉浸式隐藏
        ctrl.show(WindowInsetsCompat.Type.systemBars());
        ctrl.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_DEFAULT);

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
        // 输入法弹出时也把它算进底部，输入框不会被挡
        int bottom = Math.max(bars.bottom, ime.bottom);

        final String js =
                "document.documentElement.style.setProperty('--inset-top', (" + bars.top + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-bottom', (" + bottom + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-left', (" + bars.left + " / (window.devicePixelRatio || 1)) + 'px');"
                        + "document.documentElement.style.setProperty('--inset-right', (" + bars.right + " / (window.devicePixelRatio || 1)) + 'px');";

        web.post(() -> web.evaluateJavascript(js, null));
    }
}
