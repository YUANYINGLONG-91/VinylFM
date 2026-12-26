<div align="center">

<img src="./build/icon.png" alt="VinylFM Icon" width="96" height="96" />

# VinylFM — 3D Vinyl Record Player & Spatial Listening Room

**English** | [简体中文](./README.zh-CN.md)

[![Live Web Showcase](https://img.shields.io/badge/Live%20Web%20Showcase-GitHub%20Pages-e09f3e?style=for-the-badge)](https://yuanyinglong-91.github.io/VinylFM/)
[![Download Desktop](https://img.shields.io/badge/Download%20Desktop-Win%20%7C%20macOS%20%7C%20Linux-1f8b4c?style=for-the-badge)](https://github.com/YUANYINGLONG-91/VinylFM/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-d8a249?style=for-the-badge)](./LICENSE)

[![Three.js](https://img.shields.io/badge/Three.js-0.176-000000?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![GLSL Shaders](https://img.shields.io/badge/GLSL-3D%20Dreamworlds%20%2B%20Spatial%20Lyrics-e09f3e?style=flat-square)](https://threejs.org/)
[![Electron](https://img.shields.io/badge/Electron-Desktop-47848F?style=flat-square&logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)

*A tactile Three.js + GLSL 3D vinyl record player and personal Hi-Fi listening room. Browse your music library on a crafted walnut record credenza inside a cozy window room, then drop the needle to dissolve the walls into a 360° 3D Spatial Dreamworld matching your window scenery — complete with a monumental spinning vinyl stage, 5-layer spatial floating lyrics, real-time PMREM reflections, and direct integration with NetEase Cloud Music, QQ Music, Spotify, and local audio.*

### Quick Links
- **Live Web App (GitHub Pages)**: https://yuanyinglong-91.github.io/VinylFM/
- **Desktop Client Downloads (Windows `.exe` / macOS `.dmg` / Linux `.AppImage`)**: https://github.com/YUANYINGLONG-91/VinylFM/releases/latest

<br />

<img src="./docs/assets/dreamworld-malibu.png" alt="VinylFM 3D Spatial Dreamworld Stage, WaterThreeJS Ocean & Floating Lyrics" width="100%" />

</div>

---

## Core Experience

### 1. Tactile 3D Vinyl Shelf & Hi-Fi Listening Room
- **Crafted Mid-Century Credenza**: Store and browse your albums and playlists across a high-precision 3D walnut & brushed-brass listening room complete with a direct-drive turntable, openable smoked dust cover, glowing vacuum-tube amplifier with live VU meters, real-time Nixie tube clock, studio monitors, and warm ambient lighting.
- **Unlimited Multi-Page Collection**: Sync hundreds of playlists and saved albums with smooth 15-per-page 3D shelf paging (`[` / `]`), pin up to 3 favorites to the Top Wall Hero Ledge, and manage, search, or jump to any record from the Library Drawer.
- **Natural Record Handling**: Click any record to pull it out and inspect the sleeve, slide the 180g colored/black LP out of its inner paper sleeve, or flip to the back tracklist. Right-clicking immediately returns the inspected record to its slot without interrupting playback.
- **Per-Song Real Artwork**: Playing tracks inside any playlist dynamically displays each individual song's real album artwork on the spinning vinyl disc, tabletop easel stand, and player bar while keeping the playlist cover intact on the shelf.

### 2. 3D Spatial Dreamworlds, Playing Vinyl Stage & Floating Lyrics
- **Seamless Room-to-Dreamworld Morph**: Stay inside your warm Hi-Fi listening room while browsing, inspecting sleeves, or paused. The moment playback starts, the room's walls, floor, and window frame dissolve away — keeping only the core walnut credenza, turntable, glowing vacuum-tube amp, Nixie clock, coffee mug, and speakers anchored directly inside a full **360° 3D Dreamworld** matching your active window scene (with an instant one-click switch back to the classic dark *Obsidian Stage* anytime).
- **5+1 Handcrafted 3D Dreamworld Spaces**:
  - **Malibu Golden Sunset**: Real-time 3D spectral Gerstner ocean waves (`WaterThreeJS`) with golden sun glints, subsurface wave-crest glow, drifting twilight sea mist, and a basalt-and-brass floating sanctuary dock.
  - **Kyoto Arashiyama Bamboo Grove**: GPU-instanced towering swaying Moso bamboo cathedral (`Long Wind`) framing a Rurikō-in black-jade mirror pond with animated Komorebi dappled sunlight, golden Tyndall sunbeams, spiraling 3D falling bamboo leaves, mossy shoreline rocks, and glowing Kasuga stone lanterns.
  - **Cyber NEON//DISTRICT Alley**: Procedural Kowloon cyberpunk facades (`NEON//DISTRICT`) featuring raymarched **3D parallax interior rooms**, glowing vertical Kanji blade signs, scrolling matrix LED tickers, animated glitch ad screens, overhead catenary cables, wet street kiosks, rain-rippled mirror asphalt, and two luminous **holographic swimming Koi** shedding drifting sparks.
  - **Nordic 360° Aurora Fjord**: Seamless 360° volumetric aurora borealis curtains reflecting onto obsidian glacial mirror ice, flanked by snow-capped carved Nordic trail lanterns, frosted fjord rocks, misty Arctic spruce silhouettes, and gentle snowfall.
  - **Tokyo Rain Penthouse**: Rain-slicked honed granite rooftop deck with ripple reflections, frameless glass infinity balustrade with warm cove lighting, matte-bronze bollard lamps, slanting midnight rain, and creamy 50mm f/1.4 Tokyo Tower bokeh.
  - **Custom Media Dream Sanctuary**: Surrounds your listening credenza in a glowing mirror-water sanctuary synced to your own imported photo or `.mp4/.webm` video.
- **Cinema Lighting & Physical Reflections**: Each Dreamworld bakes a live **PMREM HDRI environment probe** onto the walnut wood, brushed brass, and vinyl grooves, paired with 50mm f/1.4 optical bokeh sky domes, a Pre-Bloom HDR firefly sanitizer, and a subtle 35mm film grain & anamorphic vignette grading pass.
- **Monumental Spinning Vinyl & 5-Layer Spatial Lyrics**: Above the credenza rises a 192-segment 3D spinning vinyl disc displaying the playing song's large circular HD cover art, stroboscope rim, breathing resonance ring, and articulated chrome S-tonearm. In front of it float crisp 5-layer optical 3D lyrics with feathered readability shadows, multi-tier Gaussian halation, syllable wave-lift, prismatic frontier glint, depth-of-field bokeh, and a flowing 3D Star River.
- **Lyrics Studio (Full Customization)**: Open the 4-tab Lyrics Studio right from the player bar to pick from **5 one-click presets** (*Starlight Float*, *Radiant Shine*, *Liquid Glass*, *Cyber Glitch*, *Cinema Poetry*), switch among **6 motion styles** (including horizontal slice-tear & RGB-split **Cyber Glitch**), configure display lines (`1–7`), bilingual translation strategies, 3D position/scale/curve/DOF blur, tri-channel colors, **8 built-in fonts or local `.ttf/.otf/.woff2` uploads**, per-song timing calibration (`±5.0s`), and custom `.lrc` import.
- **Universal Lyrics & Transparent Desktop Overlay**: Supports NetEase & QQ official bilingual lyrics, local `.lrc` files in dropped folders, and automatic LRCLIB synced fallback. The Electron desktop client adds an always-on-top transparent floating lyrics window with live style & custom font sync, particle cinema FX, 3D line transitions, smooth auto-marquee scrolling, remembered window position, and global `Ctrl+Alt+L` click-through lock.

### 3. Living Panoramic Window Worlds & Ambient Mixer
- **5 Real-Video Window Scenes**: Switch between *Rainy Tokyo Jazz Loft*, *Malibu Golden Sunset*, *Nordic Snow Cabin*, *Kyoto Sunny Courtyard*, and *Cyber Vinyl Bar* — featuring live looping window footage, optical GLSL rain-on-glass refraction, and HDR selective cinema bloom.
- **Custom Window Backgrounds**: Import your own photos, `.mp4`, or `.webm` videos as the window view, with adjustable tint and optional rain glass overlay.
- **4-Track Ambient Sound Mixer**: Layer gentle vinyl crackle, rain, fireplace warmth, and cafe murmur independently alongside your music.

### 4. Multi-Platform Music & Local Library
- **Direct In-App QR Login (Desktop)**: Sign in directly inside the desktop app via QR code to **NetEase Cloud Music** and **QQ Music** with zero manual API setup, syncing your Liked Songs and playlists automatically.
- **Spotify, Online Search & Local Audio**: Connect Spotify (OAuth PKCE), search global songs and albums directly online (`/`), drag-and-drop local audio folders (`.mp3` / `.flac` / `.wav` + `.lrc`), or upload custom album artwork and vinyl finishes.
- **Editorial Shelf Poster**: Export a high-resolution `1600×1260` editorial poster of your 3D vinyl shelf in one click.

---

## Visual Showcase

### 3D Spatial Dreamworlds (Playing Mode)

| 🌅 Malibu Sunset · WaterThreeJS 3D Ocean | 🌿 Kyoto Bamboo · Long-Wind Grove & Mirror Pond |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-malibu.png" alt="Malibu Sunset 3D Ocean Dreamworld" width="100%" /> | <img src="./docs/assets/dreamworld-kyoto.png" alt="Kyoto Bamboo Grove Dreamworld" width="100%" /> |

| 🌆 Cyber NEON//DISTRICT · Parallax Rooms & Holographic Koi | ❄️ Nordic 360° Aurora · Glacial Mirror Fjord |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-cyber.png" alt="Cyber NEON//DISTRICT Dreamworld" width="100%" /> | <img src="./docs/assets/dreamworld-nordic.png" alt="Nordic 360 Aurora Fjord Dreamworld" width="100%" /> |

| 🌃 Tokyo Rain Penthouse · f/1.4 Skyline Bokeh | ✨ Classic Obsidian Vinyl Stage & Spatial Lyrics |
| :---: | :---: |
| <img src="./docs/assets/dreamworld-tokyo.png" alt="Tokyo Rain Penthouse Dreamworld" width="100%" /> | <img src="./docs/assets/vinyl-stage-v5.png" alt="Classic Obsidian Vinyl Stage & Spatial Lyrics" width="100%" /> |

### Cozy Hi-Fi Listening Room (Browsing Mode)

| 🌃 Rainy Tokyo Jazz Loft (GLSL Rain-on-Glass) | 🌅 Malibu Golden Sunset (Live Window View) |
| :---: | :---: |
| <img src="./docs/assets/tokyo-rain.png" alt="Rainy Tokyo Jazz Loft" width="100%" /> | <img src="./docs/assets/hero-overview.png" alt="Malibu Golden Sunset" width="100%" /> |

| 💿 Turntable, Tube Amp, Nixie Clock & Coffee | 🖼️ Editorial 3D Shelf Poster (`1600×1260`) |
| :---: | :---: |
| <img src="./docs/assets/turntable-closeup.png" alt="Turntable, Tube Amp & Nixie Clock Closeup" width="100%" /> | <img src="./docs/assets/share-poster.png" alt="Share 3D Vinyl Shelf Poster" width="100%" /> |

---

## Web Showcase vs. Desktop App

| Capability | Web Showcase (GitHub Pages) | Desktop App (Win / macOS / Linux) |
| --- | :---: | :---: |
| 3D Vinyl Listening Room, **360° Spatial Dreamworlds** & 5-Layer Spatial Lyrics | ✅ | ✅ |
| Real-Time PMREM Reflections, WaterThreeJS Ocean, Parallax Cyber Alley & Bamboo Grove | ✅ | ✅ |
| 5 Living Panoramic Window Worlds + Custom Video Import + GLSL Rain + HDR Bloom | ✅ | ✅ |
| 4-Track Ambient Sound Mixer + Dust Cover + Nixie Clock + Tube Amp VU Meters | ✅ | ✅ |
| Multi-Page 3D Shelf + Library Manager + Pin Top 3 + Real Per-Song Covers | ✅ | ✅ |
| Global Online Search + Spotify OAuth + Local Folder Drop + Shareable Poster | ✅ | ✅ |
| **NetEase Cloud Music Direct QR Login + Lossless Streaming + Official Lyrics** | — | ✅ |
| **QQ Music Direct QR / WeChat Login + Streaming + Official Lyrics** | — | ✅ |
| **Transparent Always-On-Top Floating Desktop Lyrics + Click-Through Lock** | — | ✅ |
| **System Tray Background Playback & Global Hardware Media Keys** | — | ✅ |

---

## Local Development

```bash
# Install dependencies
npm install

# Run Web Dev Server (with embedded NetEase, QQ Music & iTunes proxy middleware)
npm run dev

# Build Web Production Bundle
npm run build

# Launch Electron Desktop App locally
npm run desktop

# Package portable Windows .exe into release/
npm run desktop:build
```

---

## Keyboard & Mouse Controls

| Input | Action |
| --- | --- |
| `/` | Open Online Song & Album Search |
| `[` / `]` | Flip 3D Shelf to Previous / Next Page |
| `Space` | Play / Pause Turntable |
| `Esc` | Close drawers or return inspected record |
| `←` / `→` | Step through records while inspecting |
| `Right-Click` while inspecting | Return inspected record to shelf without interrupting playback |
| `Ctrl+Alt+L` (Desktop) | Lock / unlock transparent desktop lyrics click-through globally |
| `Drag / Scroll` | Orbit & zoom the 3D listening room |

---

## Open-Source Credits

Spatial Dreamworld shaders and procedural scene systems incorporate adapted MIT-licensed techniques from:
- [WaterThreeJS](https://github.com/achrefelouafi/WaterThreeJS) & [NEON//DISTRICT](https://github.com/achrefelouafi/CyberPunkProceduralBuildingsThreeJS) by Achref El Ouafi
- [threejs-neon-street](https://github.com/iamtechartist/threejs-neon-street) (Holographic Swimming Koi)
- [Long Wind](https://github.com/jbang2004/long-wind) (GPU-Instanced Moso Bamboo Grove)

---

## License

MIT © [YUANYINGLONG-91](https://github.com/YUANYINGLONG-91)
