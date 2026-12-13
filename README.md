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

## v0.4.2 更新内容（相对 v0.4.1）

- **修复鸿蒙 / 部分机型封面不显示**：WebView 直连图床被拦时（华为 ArkWeb 对明文 http 与第三方 CDN 更严），自动改用原生通道取图再交给页面渲染，海报不再只剩首字占位。
- 一张图直连失败后自动把整屏切到原生取图模式，并记住这个选择，后续开机直接走原生，不再一张张等 8 秒超时。
## v0.4.1 更新内容（相对 v0.4.0）

- 左上角 logo 与「关于 → 项目主页」原来指向桌面版仓库 MovieSMX，点进去是电脑版的页面；改为本仓库 MovieSMX-Android-HD。
## v0.4.0 更新内容（相对 v0.3.0）

- **应用内更新**：顶栏点「有更新版本」直接在 App 里下载 APK，下完自动拉起系统安装界面，点「安装」覆盖即可，不再跳浏览器。
- 下载带进度条与已下载/总大小，支持断点续传（中断后重下从断点继续，不重跑一遍流量）；已下好的包会被识别复用。
- 首次更新需要系统「允许安装未知应用」授权：点一下跳设置开启，回到 App 自动继续安装。
- 安装包缓存在 App 私有目录，安装完成后系统会自动清理旧包。
## v0.3.0 更新内容（相对 v0.2.0）

- **弹幕改为 App 内置**：把 danmu-api 和 Node 24 运行时一起打进包，进 App 就在本机 9321 起服务。带出门、不连电脑、不开 Wi-Fi 到 PC 也有弹幕。
- 取不到内置服务时自动退回 PC 的局域网地址；两个地址按顺序试，成功过的会记住。「设置 → 弹幕服务」留空即为自动。
- 依赖精简：去掉两个用不到的数据库包（42MB），只打 arm64，so 参与压缩，APK 由 142MB 控制在 58MB。
- 设置页弹幕服务文案改为「默认用内置、不用开电脑」。
## v0.2.0 更新内容（相对 v0.1.0）

- **弹幕真正接入**：直连 PC 上的 danmu-api（局域网 9322）。控制条弹幕键左边显示「本集共有 N 条弹幕（来源为 xx）」，弹幕关掉时这行字变淡；设置页新增「弹幕服务」地址与连通测试。
- **弹幕太少自动跨站补齐**：单源不足 500 条就把同一季其它站（B站 / 爱奇艺 / 腾讯 / 360 / 人人 / aiyifan…）的同一集拉回合并去重，按季号 + 剧名主干过滤防串季；文案写明多站来源。
- **弹幕按钮对齐桌面版**：开关与设置共用一个「弹」字，右下角一枚小圆徽章区分——开是蓝渐变圆底白勾，关是**不渲染角标**（不是灰勾）且整体降到 42% 仍可点；设置键齿轮按下转 90°。
- **播放页控制条重做**：删掉平板上没功能的小窗 / 全屏键，左右各留 30px；进度条 4px、端点半圆不再被裁；去掉所有按压缩放，双击画面不再触发全屏（之前「按钮放大一下」的根因）。
- **控制条与顶栏同步滑出屏幕**：收起时只用位移 + 透明，不再一先一后地抽动，也不会放大。
- **选集挪到设置右边**：右区顺序变成 弹幕统计 → 弹幕开关 → 弹幕设置 → 设置齿轮 → 选集。
- 竖屏侧栏恢复完整文字，不再缩成图标条。
- 漫威 / DC 分类接入按名扫片的片池与内置封面池。
- 弹幕默认值换成实际看着舒服的一套：不透明度 50%、占屏 25%、字号 20、行距 2.0、速度 150、防重叠开。

## 当前进度（v0.4.2）

已完成：首页海报墙、分类、详情页、聚合搜索、多片源列表、播放页、HLS 播放、
自动换源、继续观看、收藏、设置里的订阅管理、启动自动检查新版本、横竖屏适配、
漫威 / DC 分类与内置封面池、播放器控制条与桌面版对齐、弹幕接入（含控制条统计与手动搜弹幕）、
弹幕跨站补齐、弹幕参数默认值调优。

未做：豆瓣登录与评分同步、电视直播、平板双栏布局、屏幕常亮、返回键逐层退。
