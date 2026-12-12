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

约定：**系统任务栏常驻，界面主动让位，不做全屏沉浸**（所有安卓项目统一按这套来）。

Android 15+ 对 targetSdk 35+ 强制 edge-to-edge，WebView 会铺到屏幕最边上，
系统状态栏 / 任务栏会压在内容上。处理方式：

1. `MainActivity` 显式 `show(systemBars())` 把它们留住，再把实际占的高度写成
   CSS 变量 `--inset-top / -bottom / -left / -right`；
2. `styles/tablet.css` 里 `.app` 用这几个变量留白，底部再固定留 32px 空白带
   （手势导航下系统给的 bottom inset 常是 0，手势条是浮层）；
3. 播放页是 `position: fixed` 铺满视口的，单独让位（`.player-page` 与
   Artplayer 自己的 `.art-fullscreen` 都加了同样的 inset）。

横竖屏都跟随系统（`android:screenOrientation="fullUser"`）。竖屏时侧栏收成 72px 图标条，
海报墙自动减列，分类/排序/片源这些横排行允许换行。

## 片源可达性

采集站背后的播放 CDN 会按出口 IP / 区域限制，同一个站不同片子可能挂在不同域名上。
所以播放前会实测一次播放列表（`src/native/mediaCheck.ts`），
播放不了就并发挑一个能播的源（`src/native/pickSource.ts`），而不是让用户对着黑屏等。

`src/native/siteRank.ts` 记录了一轮实测结论，只用来排先后顺序，不做过滤。

## 当前进度（v0.1.0）

已完成：首页海报墙、分类、详情页、聚合搜索、多片源列表、播放页、HLS 播放、
自动换源、继续观看、收藏、设置里的订阅管理。

未做：豆瓣登录与评分同步、弹幕、电视直播、平板双栏布局、屏幕常亮、返回键逐层退。
