<div align="center">

<img src="./build/icon.png" alt="VinylFM 图标" width="96" height="96" />

# VinylFM — 3D 黑胶唱片机 & 空间听音室

[English](./README.md) | **简体中文**

[![在线网页展示](https://img.shields.io/badge/在线网页展示-GitHub%20Pages-e09f3e?style=for-the-badge)](https://yuanyinglong-91.github.io/VinylFM/)
[![下载桌面客户端](https://img.shields.io/badge/下载桌面端-Win%20%7C%20macOS%20%7C%20Linux-1f8b4c?style=for-the-badge)](https://github.com/YUANYINGLONG-91/VinylFM/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-d8a249?style=for-the-badge)](./LICENSE)

[![Three.js](https://img.shields.io/badge/Three.js-0.176-000000?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![GLSL Shaders](https://img.shields.io/badge/GLSL-3D%20梦境空间%20%2B%20空间歌词-e09f3e?style=flat-square)](https://threejs.org/)
[![Electron](https://img.shields.io/badge/Electron-Desktop-47848F?style=flat-square&logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)

*基于 Three.js + GLSL + Electron 打造的私人 3D 黑胶唱片机与沉浸式 Hi-Fi 听音室。选碟浏览时置身精致的胡桃木窗景听音屋；落针播放瞬间，墙面与地板无缝消融，整座唱片柜、唱机与胆机直接步入与当前窗外风景同源的 **360° 3D 沉浸梦境空间**，伴随巨幅旋转黑胶、5 层光学空间悬浮歌词与实时实景 PMREM 反射，并支持桌面端直连网易云音乐、QQ 音乐、Spotify 与本地无损曲库。*

### 快速访问
- **在线网页版（GitHub Pages）**：https://yuanyinglong-91.github.io/VinylFM/
- **桌面客户端下载（Windows `.exe` / macOS `.dmg` / Linux `.AppImage`）**：https://github.com/YUANYINGLONG-91/VinylFM/releases/latest

<br />

<img src="./docs/assets/dreamworld-malibu.png" alt="VinylFM 3D 沉浸梦境空间、WaterThreeJS 实时海浪与悬浮歌词" width="100%" />

</div>

---

## 产品核心体验

### 1. 高精度 3D 黑胶唱片架 & 私人 Hi-Fi 听音室
- **匠心实体建模**：整座中世纪胡桃木黄铜唱片柜、直驱黑胶唱机、可开合烟熏防尘罩、带实时摆动 VU 表与发光电子管的真空管胆机、实时辉光管时钟、铜盆监听音箱与暖调落地灯全部在 WebGL 3D 空间内实时渲染。
- **无限扩容多页曲库**：支持同步上百张歌单与收藏专辑，每页 15 张无遮挡实体陈列，支持底部翻页与 `[` / `]` 快捷键丝滑翻页；可将最多 3 张挚爱歌单/专辑星标置顶到顶部英雄展台，并通过左侧「全部曲库」抽屉快速筛选、搜索与跳转定位。
- **实体黑胶把玩手感**：点击任意唱片即可抽出端详封面、滑动抽出内袋中的 180g 黑胶/彩胶盘片，或翻转查看背面曲目单；检视时轻点右键即可放回原槽位且不打断当前播放。
- **歌单单曲真实封面联动**：播放任意歌单内的歌曲时，旋转黑胶盘面、唱机旁展示架与底部播放栏都会实时呈现当前播放单曲自己的真实专辑封面，而架子上的歌单实体封套稳稳保留原封面不动。

### 2. 3D 沉浸梦境空间、旋转黑胶大舞台 & 光感空间悬浮歌词
- **选碟听音屋 ↔ 播放态 360° 梦境空间无缝变换**：浏览、抽碟检视与暂停时始终停留在温馨的胡桃木窗景听音室内；点击播放瞬间，室内墙面、窗框与地板平滑消融，仅保留核心胡桃木唱片柜、黑胶唱机、发光真空管胆机、辉光管时钟、手冲咖啡与监听音箱，直接置身于与当前窗外景色完全对应的 **360° 3D 梦境空间**（并可在界面内一键切回经典深曜石舞台）。
- **5+1 套专属定制 3D 梦境世界**：
  - **马里布海滨日落**：移植 `WaterThreeJS` 实时 3D 频谱 Gerstner 海浪着色器，呈现落日碎金反光、浪峰次表面透光、海面薄雾与暗玄武岩黄铜浮岛甲板。
  - **京都岚山晴日竹林**：融合 `Long Wind` GPU 实例化摇曳毛竹穹顶、琉璃光院黑玉镜池（实时倒影 + 摇曳竹影斑驳木漏日）、金色丁达尔光柱、70 片飘旋 3D 竹叶、岸边青苔礁石与双座春日石灯笼。
  - **赛博 NEON//DISTRICT 霓虹雨巷**：融合 `NEON//DISTRICT` 九龙赛博高楼立面、**真实 3D 视差室内房间着色器**、繁体/日文竖排霓虹招牌、滚动矩阵 LED 走马灯、故障全息广告屏、高空悬垂电缆、雨湿街角亭与雨滴涟漪镜面街道，更有移植自 `threejs-neon-street` 的**双尾发光全息游动锦鲤**伴尾鳍星火穿梭雨雾。
  - **北欧雪夜 360° 极光峡湾**：无极缝 360° 体积极光穹顶（任意角度自由拖拽 0 裁剪、0 折痕），倒映于幽蓝冰川镜面之上，搭配雕花雪顶北欧路灯、覆雪峡湾礁石、薄雾远岸云杉剪影与晶莹飘雪。
  - **东京雨夜天台**：雨湿花岗岩天台积水涟漪镜面、无框全景玻璃护栏与暖金灯带、暗青铜庭院柱灯、斜织午夜银雨，以及 50mm f/1.4 电影柔焦东京塔夜景。
  - **自定义媒体梦境圣殿**：将你导入的本地图片或 `.mp4/.webm` 动态视频延展为 360° 镜水环绕空间。
- **电影级物理光影管线**：每个梦境世界都会实时烘焙 **PMREM HDRI 实景反射探针** 映射到胡桃木、黄铜与黑胶纹路上，叠加 50mm f/1.4 螺旋散景天球、Pre-Bloom HDR 高光防溢保护与 35mm 电影颗粒暗角调色。
- **巨幅旋转黑胶与 5 层光学空间歌词**：唱片架上方升起 192 段高精度 3D 旋转黑胶唱盘（中央嵌入 64% 直径高清单曲圆封面，搭配黄铜细边、频闪测速点阵、节奏微光共振环与铬银 S 形唱臂）；正前方悬浮 5 层光学 3D 歌词，集成羽化防遮挡暗影、4 阶高斯与 8 向径向辉光、逐字 3D 波浪浮起与棱镜微光、电影级水平镜头光斑、前后行光学景深虚化以及流动 3D 星河微粒。
- **全能歌词工坊（自由定制）**：从底部播放栏即可呼出 4 分区毛玻璃「歌词工坊」，内置 **5 套一键大师预设**（星河悬浮 / 璀璨流光 / 液态玻璃 / 赛博故障 / 影院诗意）与 **6 大动效风格**（含水平切片撕裂与 RGB 色差分离的赛博故障特效），自由调节显示行数（`1–7 行`）、4 种双语译文策略、3D 位置/缩放/弧度/景深虚化、主色/高亮色/溢光色三路独立配色、**8 套精选字体或本地 `.ttf/.otf/.woff2` 字体导入**、单曲毫秒级时间轴校准（`±5.0s` 自动记忆）与自定义 `.lrc` 歌词导入。
- **全曲库歌词与透明桌面悬浮歌词**：支持网易云/QQ 官方双语歌词、本地拖入目录同名 `.lrc` 与 LRCLIB 同步歌词；Electron 桌面端提供始终置顶的透明悬浮桌面歌词窗，实时同步工坊字体与配色，支持微粒星尘电影动效、3D 立体切行、长句自动平滑滚屏、字号/透明度/单双行/对齐调节、窗口位置记忆，以及全局快捷键 `Ctrl+Alt+L` 一键锁定/解锁鼠标穿透。

### 3. 五大实拍动态全景窗景 & 氛围混音台
- **五大动态窗景世界**：内置 *东京雨夜爵士公寓*、*马里布海滨日落*、*北欧雪夜极光木屋*、*京都晴日庭院* 与 *赛博霓虹黑胶酒馆* 五套原生 1.0× 实拍无缝循环窗景，配合 GLSL 玻璃雨滴光学折射与真 HDR 选择性电影泛光。
- **自定义窗景导入**：支持导入自己的本地图片、`.mp4` 或 `.webm` 动态视频作为窗外风景，并可自由调节氛围色调与雨滴玻璃叠加。
- **4 轨环境白噪音混音台**：独立混合黑胶底噪、窗外雨声、壁炉柴火与咖啡馆低语，打造专属听歌氛围。

### 4. 多平台音乐接入 & 本地无损曲库
- **桌面端免配置直接扫码登录**：内置网易云音乐与 QQ 音乐扫码登录通道，无需手动部署第三方接口，扫码即自动同步「我喜欢的音乐」与全部歌单。
- **全网搜索、Spotify 与本地曲库**：支持 Spotify OAuth 登录、全网搜歌搜专辑（`/`）、直接拖拽本地音乐文件夹（`.mp3` / `.flac` / `.wav` + `.lrc`）成碟上架，或自定义上传封面与黑胶材质。
- **一键杂志海报导出**：随时生成 `1600×1260` 高清 3D 唱片架视觉海报用于分享。

---

## 实机画面展示

### 播放态 3D 沉浸梦境空间

| 🌅 马里布日落 · WaterThreeJS 3D 实时海浪 | 🌿 京都岚山竹林 · Long-Wind 毛竹林与镜池 |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-malibu.png" alt="马里布日落 3D 海浪梦境空间" width="100%" /> | <img src="./docs/assets/dreamworld-kyoto.png" alt="京都岚山竹林梦境空间" width="100%" /> |

| 🌆 赛博 NEON//DISTRICT · 视差室窗与全息锦鲤 | ❄️ 北欧 360° 极光 · 冰川镜面峡湾 |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-cyber.png" alt="赛博霓虹雨巷梦境空间" width="100%" /> | <img src="./docs/assets/dreamworld-nordic.png" alt="北欧极光峡湾梦境空间" width="100%" /> |

| 🌃 东京雨夜天台 · f/1.4 柔焦天际线 | ✨ 经典深曜石黑胶舞台 & 空间悬浮歌词 |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-tokyo.png" alt="东京雨夜天台梦境空间" width="100%" /> | <img src="./docs/assets/vinyl-stage-v5.png" alt="经典深曜石黑胶舞台与空间悬浮歌词" width="100%" /> |

### 浏览态私人 Hi-Fi 听音室

| 🌃 东京雨夜爵士公寓（GLSL 玻璃雨滴） | 🌅 马里布海滨日落（实时窗景） |
| :---: | :---: |
| <img src="./docs/assets/tokyo-rain.png" alt="东京雨夜爵士公寓" width="100%" /> | <img src="./docs/assets/hero-overview.png" alt="马里布海滨日落" width="100%" /> |

| 💿 唱机防尘罩 · 胆机 VU 表 · 辉光管时钟 · 手冲咖啡 | 🖼️ 3D 唱片架杂志分享海报（`1600×1260`） |
| :---: | :---: |
| <img src="./docs/assets/turntable-closeup.png" alt="唱机、胆机与辉光管时钟特写" width="100%" /> | <img src="./docs/assets/share-poster.png" alt="分享唱片架海报" width="100%" /> |

---

## 网页版 vs 桌面客户端

| 功能特性 | 在线网页展示 (GitHub Pages) | 桌面客户端 (Win / macOS / Linux) |
| --- | :---: | :---: |
| 3D 黑胶听音室、**360° 沉浸梦境空间**、巨幅旋转黑胶与 5 层光学歌词 | ✅ | ✅ |
| 实时 PMREM 实景反射、WaterThreeJS 3D 海浪、赛博视差雨巷与毛竹林 | ✅ | ✅ |
| 5 大实拍动态窗景 + 自定义视频导入 + GLSL 玻璃雨滴 + HDR Bloom | ✅ | ✅ |
| 4 轨白噪音混音台 + 防尘罩开合 + 辉光管时钟 + 胆机 VU 表 | ✅ | ✅ |
| 多页 3D 唱片架 + 全曲库抽屉 + 顶部 3 置顶位 + 单曲真实封面 | ✅ | ✅ |
| 全网搜索 + Spotify OAuth + 本地文件夹直拖 + 高清杂志海报 | ✅ | ✅ |
| **网易云音乐软件内直接扫码 + 无损播放 + 官方双语歌词** | — | ✅ |
| **QQ 音乐软件内直接扫码 / 微信登录 + 播放 + 官方歌词** | — | ✅ |
| **系统级透明置顶桌面悬浮歌词（支持锁定鼠标穿透）** | — | ✅ |
| **系统托盘后台常驻 + 全局多媒体快捷键切歌** | — | ✅ |

---

## 本地开发与打包

```bash
# 安装依赖
npm install

# 启动网页开发服务器（已内置网易云 / QQ 音乐 / iTunes 代理中间件）
npm run dev

# 构建网页生产版本
npm run build

# 本地运行 Electron 桌面端
npm run desktop

# 打包 Windows 便携版 .exe（输出到 release/ 目录）
npm run desktop:build
```

---

## 快捷键与鼠标操作

| 操作 | 功能 |
| --- | --- |
| `/` | 打开全网搜索（单曲 / 专辑 / 架上藏品） |
| `[` / `]` | 3D 唱片架翻到上一页 / 下一页 |
| `Space` | 播放 / 暂停黑胶唱机 |
| `Esc` | 关闭抽屉或放回正在检视的唱片 |
| `←` / `→` | 检视模式下切换上一张 / 下一张唱片 |
| `检视时点击右键` | 将抽出的唱片放回原位（不打断当前播放） |
| `Ctrl+Alt+L`（桌面端） | 全局一键锁定 / 解锁桌面悬浮歌词鼠标穿透 |
| `左键拖拽 / 滚轮` | 360° 自由旋转与缩放 3D 听音室 |

---

## 开源致谢

3D 沉浸梦境空间的着色器与程序化场景技术借鉴并移植自以下 MIT 开源项目：
- [WaterThreeJS](https://github.com/achrefelouafi/WaterThreeJS) & [NEON//DISTRICT](https://github.com/achrefelouafi/CyberPunkProceduralBuildingsThreeJS)（Achref El Ouafi）
- [threejs-neon-street](https://github.com/iamtechartist/threejs-neon-street)（全息游动锦鲤）
- [Long Wind](https://github.com/jbang2004/long-wind)（GPU 实例化毛竹林）

---

## 开源协议

MIT © [YUANYINGLONG-91](https://github.com/YUANYINGLONG-91)
