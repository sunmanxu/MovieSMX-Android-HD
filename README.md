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
npm run nodejs:deps            # 第一次构建必跑：装内置弹幕服务的运行时依赖（不进 git）
npx vite build                 # 产物在 www/
npx cap sync android           # 同步到 android/app/src/main/assets/public
cd android
.\gradlew.bat assembleRelease  # 产物 android/app/build/outputs/apk/release/app-release-unsigned.apk
# 用 debug keystore 对齐签名后再装（release 包体积比 debug 小一半）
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

顶栏版本号自己就是更新状态，**每次启动自动查**（`src/native/update.ts`），一枚纯文字、无底色无边框：

- 已最新 → 绿色 `V1.0.2`；点一下会先变灰显示「检查中…」，查完弹「已是最新」再收回版本号
- 有更新 → 橙色「有更新版本」，点一下走 App 内下载安装
- 查不到（断网）→ 点一下会显示「没连上」，2 秒后收回版本号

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

## 漫威 / DC 分类（片池与封面）

漫威、DC 这两个分类不是固定作品表，而是按作品名去各采集站扫片子（`src/native/ipfeed.ts`，
移植自桌面版同名文件，逻辑保持一致：12 小时缓存、每次扫 4 站、每站取前 6 条、
按站权重排先后、站点拉黑、去重后按系列名归类）。所以新增片子不用改代码，扫到就出现。

封面走「内置封面池」：`src/renderer/public/ipcovers/` 里放着缓存过的海报，
`manifest.json` 记 `sha1(原图 URL) → 扩展名`。运行时算出 pa 图 URL 的 sha1 去查表，
命中就直接用本地文件，不走网络、也不受图站挂掉影响。没命中的才回落到线上图，
线上也没图时由 `lib/picFix.ts` 去别站捞一张，最后都没有才显示首字占位。

要补封面：把图按 `sha1(URL)` 命名丢进 `public/ipcovers/`，重跑一次 manifest 生成即可。

## 播放器控制条与桌面版对齐

控制条右下角只有两个弹幕按钮，跟桌面版同一套画法：都是「弹」字，靠右下角一枚小圆徽章区分身份。

- 开关（蓝渐变圆 `#5FA0FF→#3B82F6` + 白色对勾）：开启才挂徽章；关掉时**整个徽章不渲染**，只把按钮整体压到 42% 不透明度，仍然点得动，不出现灰勾或斜杠。
- 设置（`#3A4150` 圆底 + `#EEF3FB` 实心齿轮）：徽章 13.5px，压在字右下角 `right -4 / bottom -3`，外面一圈 1.5px `rgba(12,13,16,0.85)` 描边不能省，否则深色画面上会糊成一坨。齿轮按下转 90°，320ms。
- 桌面版原来第三个「搜弹幕」按钮不单独占位，功能并进设置面板「播放」标签底部的「片名对不上？手动搜一次弹幕」，点开是独立小面板，改片名重搜一次。
- 两个弹幕按钮左边还有一行小字：`本集共有 1284 条弹幕（来源为 B站）`。字号 11.5px、不透明度 0.66，没有底色边框；点它等于打开弹幕设置。取不到时显示具体原因（弹幕库里没这部 / 连不上弹幕服务），弹幕开关关掉时降到 0.36 提示"现在没在飘"。

收起动效：顶部标题栏向上滑出画面、底部控制条向下滑出画面，位移和淡出同一条曲线（240ms，只有 `translateY`，不带任何缩放）。Artplayer 原生是「控件自己下移 49.5px + 整层淡出」两段各走各的计时，收的瞬间会看着抽一下，所以平板这边把两段接管成一条，靠 `body.mx-idle` 统一控制。

竖屏时左侧导航保留完整文字（首页 / 继续观看 / 电视直播 / 收藏 / 豆瓣 / 设置），
不退化成图标条；只把搜索框收窄，海报墙走 4 列。

### 平板上删掉的按钮和布局

- **小窗**：Electron 的窗口缩小置顶，安卓没有对应动作，连挂载一起删了。
- **全屏**：WebView 的 `requestFullscreen` 不生效，播放页本来就铺满整屏；`fullscreen: false` 关掉之后，Artplayer 双击画面也不会再切全屏（它原本双击就是切全屏，一进全屏控制条图标会按 `--art-control-icon-scale: 1.3` 整体变大，看着像「按钮缩放」，这是之前那个现象的根因）。
- 左右两组按钮默认带 `-10px` 负 margin 让 hover 底色贴边，会把第一个/最后一个按钮顶出屏幕，这里归零，控制条左右各留 30px。
- 进度条轨道 4px、端点半圆；`.art-progress` 原来的 `overflow: hidden` 会把播放位置的指示点裁成一条，改成 `overflow: visible`。
- 按压缩放全部去掉（含 Artplayer 图标自带的 `scale(.8)`）：平板点一下按钮整排缩一下，观感很差。

## 弹幕从哪来

**默认走 App 内置的弹幕服务，不用开电脑，带出门也能用。**

做法是把 danmu-api 整个塞进 APK，由 `@capawesome/capacitor-nodejs` 提供的 Node 24 运行时在 App 里跑：

1. 源码放在 `src/renderer/public/nodejs/`（`danmu_api/` + `config/` + 运行时 `node_modules`），构建时随 assets 打进包；
2. `capacitor.config.json` 里 `plugins.Nodejs = { nodeDir: 'nodejs', startMode: 'auto' }`，进 App 就由插件在后台线程启动 `danmu_api/server.js`，监听 `127.0.0.1:9321`；
3. 渲染层 `src/native/danmaku.ts` 默认取 `http://127.0.0.1:9321/smx_local_only`（`TOKEN` 改成非默认值后必须带路径）；
4. 取不到（Node 还没起完、或个别设备起不来）就退回家里 PC 的局域网地址 `http://192.168.31.144:9322`，两个地址按顺序自动试，成功过的会记住；
5. 「设置 → 弹幕服务」留空＝自动；想强制用 PC 就填 PC 地址。

内置那套依赖是精简过的：删掉 `@electric-sql/pglite`（26MB）和 `drizzle-orm`（16MB）这两个用不到的数据库包，`esbuild` 是构建期工具也不打包。`node_modules` 从 76.7MB 降到 34MB。

体积代价：`libnode.so` 未压缩 117MB、strip + 压缩后约 38MB，APK 从 9MB 涨到 58MB。`build.gradle` 里用 `abiFilters 'arm64-v8a'` 只打一种架构、`useLegacyPackaging true` 让 so 参与压缩，否则会是 142MB。

> 构建这套需要 NDK。NDK 放在含中文的路径（`E:\AI相关\工具\android-sdk`）下时 clang 会报 `unable to execute command: unspecified system_category error`，解法是建一个纯英文 junction 指过去，并把 `android/local.properties` 的 `sdk.dir` 指到 junction：
> ```
> New-Item -ItemType Junction -Path "E:\AndroidSDK\sdk" -Target "E:\AI相关\工具\android-sdk"
> sdk.dir=E\:\\AndroidSDK\\sdk
> ```

### 兜底：PC 上的 danmu-api

内置服务起不来时才会用到。PC 上的 MovieSMX 启动时会拉起 `resources/danmu/danmu-api/danmu_api/server.js`，只监听 `127.0.0.1:9321`，所以要在 PC 上用 netsh 把局域网 9322 转过去：

```bat
netsh interface portproxy add v4tov4 listenport=9322 listenaddress=0.0.0.0 connectport=9321 connectaddress=127.0.0.1
```

同时放行入站 9322（防火墙 `MovieSMX 弹幕服务（任意网络 9322）`）。

### 弹幕太少时跨站补齐

danmu-api 搜一集的时候会同时给出 B站 / 爱奇艺 / 腾讯 / 360 / 人人 / aiyifan / animeko / 弹弹play 等站的同名条目。平板这边的取数规则：

- **先等第一个有内容的源**，够 500 条就直接用（热门片这一步就结束了，不用陪慢站等）。
- 不到 500 条就把其它站的**同一季同一集**都拉过来，按时间轴合并去重（0.5 秒 + 文字相同算同一条），弹幕才不至于冷清。
- 只收「同一季」：季号不同直接排除，季号相同再比剧名主干（容一个字的译名差，比如「哥谭镇 第一季」能并进「哥谭 第一季」，「哥谭 第二季」「哥谭骑士」不会串进来）。
- 控制条那行字会写清来源：单源是「（来源为 B站）」，合并了多站就是「（来源为 B站 + 爱奇艺 等 4 个站）」。
- 首次请求要走上游，冷门集可能要几秒；danmu-api 有 12 小时缓存，同一集再看基本是秒开。

弹幕只需要外网（抓 B站/爱奇艺这些站），不需要和 PC 在同一个 Wi-Fi。只有退回 PC 兜底时才要求同网、且 PC 开着 MovieSMX。

## v1.0.2

- **点版本号现在有反馈**：按下立即变灰显示「检查中…」，查完显示「已是最新」（2 秒后收回版本号）或「没连上」（网络不通）
- **检查更新改走原生通道**：原先用的是 WebView 的 `fetch` 打 `api.github.com`，在平板 / 鸿蒙的 WebView 里会被 CORS 与证书链两头卡住，表现就是点了毫无反应；现在走 CapacitorHttp（OkHttp），和采集站同一条路
- 去掉顶栏与分类栏之间的分界线（`topbar` 的下边框 + `cat-bar` 的 1px 亮阴影叠加），滚动吸顶时不再有线闪出来
- 去掉侧栏左下角「自研版 · 只做搜片 / 播片 / 续播」，连带清掉 `.sidebar-foot` 样式
- GitHub 限速（403）不再被误判成断网

## v1.0.1

- 顶栏的版本号与更新按钮合并成一枚纯文字：已最新是绿色 `V1.0.1`，有更新变橙色「有更新版本」，没有底色、没有边框，只变字和颜色
- 漫威 / DC 首次切进来就有加载提示：转圈 +「正在从片源里搜「漫威」（6/46）」+ 骨架卡片，扫完确实没片才显示空态
- 片池第一次取不再憋一整批（原来 6 组关键词 × 4 个站，最长七八秒），先把「正在扫 0/46」交出去，扫描转后台跑
- 空片池不再缓存 12 小时，改成 10 分钟：上次网络抽风扫到 0，不会接下来一整天都显示空

## v1.0.0（首个正式版）

原来的 0.1.0–0.4.2 六个内测版本全部合并为这一版，GitHub 上旧的 Release 与 tag 已清理，只留 v1.0.0。

- 首页海报墙、分类、详情页、聚合搜索、多片源列表、播放页、HLS 播放、自动换源
- 继续观看、收藏、订阅管理、启动自动查新版本、横竖屏适配
- 漫威 / DC 分类：按系列名实时扫站的片池 + 133 张内置封面，认片规则在包里
- 播放器控制条与桌面版对齐：去掉平板上无功能的键、进度端点半圆不被裁切、收起时位移淡出而不是缩放、选集在设置右边
- 弹幕：App 内置 danmu-api + Node 24 运行时，出门不依赖电脑；单源不足 500 条自动跨站补齐；控制条显示条数与来源
- 弹幕按钮对齐桌面版：一个「弹」字 + 右下角小圆徽章，关闭态不渲染角标、整体 42% 仍可点
- 应用内更新：App 里下载 APK 并拉起系统安装器，支持断点续传，不跳浏览器
- 下载多线路：GitHub 直连 + 4 个加速镜像，10 秒内下不到 200KB 自动换线，不挂代理也能装
- 下载进度常驻通知栏，退出更新窗口也能看到进度和剩余大小，下完点通知直接安装
- 封面改走原生通道取图，修复鸿蒙 / 部分机型的海报空白
- 左上角 logo 与「关于 → 项目主页」指向本仓库

## 当前进度（v1.0.2）

已完成：首页海报墙、分类、详情页、聚合搜索、多片源列表、播放页、HLS 播放、
自动换源、继续观看、收藏、设置里的订阅管理、启动自动检查新版本、横竖屏适配、
漫威 / DC 分类与内置封面池（首次进入有加载进度）、播放器控制条与桌面版对齐、
弹幕接入（含控制条统计与手动搜弹幕）、弹幕跨站补齐、弹幕参数默认值调优、
应用内更新、鸿蒙封面兼容、顶栏纯文字版本号。

未做：豆瓣登录与评分同步、电视直播、平板双栏布局、屏幕常亮、返回键逐层退。