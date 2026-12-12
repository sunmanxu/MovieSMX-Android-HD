# MovieSMX 安卓平板版

MovieSMX 影视的安卓平板端，基于桌面版（Electron + React + TypeScript）改造，
用 Capacitor 8 打包成原生 App。目标是一块横屏平板上的沉浸式播放器：海报墙、聚合搜索、
多片源自动换源、HLS 播放。

## 和桌面版的关系

| 层 | 做法 |
| --- | --- |
| 渲染层 `src/renderer` | 原样复用桌面版的 React 页面，只补触摸/尺寸适配（`styles/tablet.css`） |
| 契约层 | 沿用桌面版 `window.api` 的形状，页面代码基本不用改 |
| 数据层 `src/native` | 重写：网络走 CapacitorHttp（原生 OkHttp，绕开 WebView 的 CORS 和防盗链），存储走 Filesystem 私有目录 |
| 桌面专属能力 | 窗口控制、应用内更新、本地文件订阅等已移除或降级 |

## 环境

- Node 20+、JDK 21、Android SDK（compileSdk 36、minSdk 24）
- 平板开启 USB 调试

路径按本机习惯写在环境变量里即可：

```powershell
$env:ANDROID_HOME = "E:\AI相关\工具\android-sdk"
$env:JAVA_HOME    = "E:\AI相关\工具\jdk-21"
$env:Path         = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
```

## 构建与安装

```powershell
npm install
npx vite build                 # 产物在 www/
npx cap sync android           # 同步到 android/app/src/main/assets/public
cd android
.\gradlew.bat assembleDebug    # 产物 android/app/build/outputs/apk/debug/app-debug.apk
adb install -r app\build\outputs\apk\debug\app-debug.apk
adb shell pm clear cn.sunmanxu.moviesmx.tablet   # 界面没更新时清一次 WebView 缓存
```

包名 `cn.sunmanxu.moviesmx.tablet`，应用名「MovieSMX 平板版」。

## 系统栏与横竖屏

约定：**系统状态栏 / 任务栏透明沉浸覆盖在内容上，背景一路铺到屏幕最边上，只在可交互容器内部留白**
（参照 MusicSMX 安卓版，以后所有安卓项目都按这套来）。这样不会出现一条纯色的白条 / 灰条。

具体做法（`MainActivity.java`）：

1. **真 edge-to-edge**：`setDecorFitsSystemWindows(false)`，状态栏和导航栏都设 `TRANSPARENT`，
   并关掉系统的对比度遮罩（`setNavigationBarContrastEnforced(false)`、`setNavigationBarDividerColor(TRANSPARENT)`）——
   那条灰带就是这层系统遮罩垫出来的；DecorView 和 WebView 背景也设透明，露出网页自己的底色。
2. **让位交给网页**：DecorView 的 padding 清零（原生加 padding 就是色条的来源），
   只把真实 insets 换算成 CSS 变量 `--inset-top / -bottom / -left / -right` 推给渲染层。
3. **CSS 只在容器内部留白**：`.app` 不加 padding（背景铺满），insets 加在
   `.topbar`（高度 + padding-top）、`.sidebar`（上下 padding）、`.app-content`（padding-bottom）上。
4. **播放页收起系统栏**：`Player` 页挂载时调 `Shell.setImmersive(true)`，
   原生 `hide(systemBars())` + `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`，离开时 `show()` 恢复。
   收起后 insets 归零，播放页自然全屏；顶栏保留 `max(--inset-top, 20px)` 避开竖屏摄像头挖孔。

横竖屏都跟随系统（`android:screenOrientation="fullUser"`）。竖屏时侧栏收成 72px 图标条，
海报墙自动减列，分类/排序/片源这些横排行允许换行。

## 版本检查与发版

顶栏版本号左边固定显示更新状态，**每次启动自动查**（`src/native/update.ts`）：

- 有更新 → 橙色「有更新版本」，点一下去 GitHub Release 页
- 已最新 → 绿色「已最新版本」
- 查不到（断网）→ 灰色「检查更新」，点一下重试

数据源是公开仓库的 GitHub API（不用 token、不限速到 60 次/小时）：
优先取最新 Release 的 tag，没有 Release 就退回最新 tag，跟本地 `APP_VERSION` 做语义版本比较。

发版步骤（三处版本号必须一致）：

1. 改 `src/native/version.ts` 的 `APP_VERSION`、`package.json`、`android/app/build.gradle`（`versionName`）
2. `git tag vX.Y.Z` 并推送
3. GitHub 建 Release，正文写本版改动，附件传 APK（`MovieSMX-Android-HD-vX.Y.Z.apk`）
4. 装老版本的平板下次打开就会显示橙色「有更新版本」

## 片源可达性

采集站背后的播放 CDN 会按出口 IP / 区域限制，同一个站不同片子可能挂在不同域名上。
所以播放前会实测一次播放列表（`src/native/mediaCheck.ts`），
播放不了就并发挑一个能播的源（`src/native/pickSource.ts`），而不是让用户对着黑屏等。

`src/native/siteRank.ts` 记录了一轮实测结论，只用来排先后顺序，不做过滤。

## 当前进度（v0.1.0）

已完成：首页海报墙、分类、详情页、聚合搜索、多片源列表、播放页、HLS 播放、
自动换源、继续观看、收藏、设置里的订阅管理、启动自动检查新版本、横竖屏适配。

未做：豆瓣登录与评分同步、弹幕、电视直播、平板双栏布局、屏幕常亮、返回键逐层退。
