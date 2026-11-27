[README.md](https://github.com/user-attachments/files/35533089/README.md)
# JZZ GameLibrary

**A PlayStation-style game library and launcher for Windows, built by one Indonesian developer.**

Keep your games, music, screenshots, trophies, and friends in one console-like interface. Plug in a gamepad and use the whole app from the couch, or use the keyboard, mouse, and voice commands at your desk.

Built with **Electron** and plain JavaScript. No heavy frameworks, and the music, VDF, and network code use no extra libraries.

> **Note:** This is a desktop application for Windows (Electron). It is not an Android APK.

---

## Table of contents

- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Chat with friends](#chat-with-friends)
- [Voice commands](#voice-commands)
- [Keyboard and gamepad controls](#keyboard-and-gamepad-controls)
- [Settings overview](#settings-overview)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)
- [Privacy and data](#privacy-and-data)
- [About the author](#about-the-author)
- [License](#license)

---

## Features

### Game library
- **Automatic import** of installed games from **Steam** and **Epic Games Launcher**. The app only reads launcher files and never modifies them.
- **Add any game manually** (`.exe`), or drag and drop. Set custom names, logos, and covers.
- **Home screen** with a large hero background for the selected game and a "Continue playing" row.
- **Library view** with filters, search, favorites, and grid or list layout.
- **Game page** for each title: store info, DLC, trailers, screenshots, news, patch notes, and activity, using the public Steam API. Results are cached so they still show offline. Non-Steam games are matched by name.
- **Automatic backgrounds**: finds background images and **video wallpapers** (trailer-style) for each game.
- **Screenshot gallery** per game, with a global hotkey to capture straight into the gallery of the game you are playing.
- **Per-game launch options**: run as administrator, compatibility mode, disable fullscreen optimizations, disable high-DPI scaling, 640×480 resolution.
- **Price and discount alerts** for Steam games.
- **"What should I play?"** picker based on how much free time you have.
- **Daily game recommendations** and **break reminders** while you play.
- **Trophies** with tiers and a level ring, including hidden trophies.
- **Statistics** with charts for play time and activity.
- **Console-style intro** when a game opens, with animation and sound.

### Music player
- Plays **MP3, FLAC, M4A, WAV, OGG, Opus, and AAC**.
- Reads **title, artist, album, and cover art** from ID3v1, ID3v2 (2.2/2.3/2.4), FLAC, and MP4 tags with no external library.
- **Playlists**, liked songs, shuffle, queue, and editable song info.
- **Synced lyrics** (`.lrc`), loaded from local files or found automatically online.
- **Video or photo wallpaper** for the Music tab, plus a music card on the Home screen.
- **Global hotkeys** for pause/play, next, and previous that work from any app.
- Music keeps playing while you use other apps or play games, and can lower its volume while you play.

### Media tab
- Quick access to **YouTube, YouTube Music, TikTok, Twitch, Spotify, Netflix, Instagram**, and more inside the app.
- Save videos as cards, with selectable download quality.
- Press `F10` to go back from embedded sites.

### Chat with friends
- **Same Wi-Fi mode**: no server and no code. Apps find each other automatically through UDP broadcast, and one laptop becomes the chat host.
- **Internet mode**: connect through your own small Node.js relay server (included in `ChatServer/`).
- Friend requests, friend codes, profile photos, offline message queue (up to 14 days), and local chat history.

### Voice commands
- Press `V` or `Ctrl+Alt+V` and speak, or type the command in the box.
- A live microphone ring shows whether your voice is being picked up, and the app explains how to fix microphone problems.
- See [Voice commands](#voice-commands).

### JZZ Performance
- A system monitor panel with live gauges and graphs, event log, session reports, baselines, a temperature warning threshold, and keyboard shortcuts.
- Optional **Game Mode** that switches the Windows power plan to High Performance while you play, and pauses video wallpapers and animations during gameplay.

### Gamepad support
- Navigate the **entire app** with a controller: D-pad or stick, A/B/X/Y, bumpers, triggers, and Start/Select.
- Gentle haptic feedback when selecting, plus a notification when a controller is connected.

### Personalization
- **Themes** including AMOLED and Dusk, accent colors, and per-game highlight colors.
- Steam-style poster covers (2:3), 3D tilt and shine effect, subtle film grain, parallax backgrounds.
- Adjustable tile size, UI scale, background brightness, and Home layout.
- Idle relaxed mode, battery saver (no video when unplugged), and a smoothness guard that switches video to images when the system is under load.

### System integration
- **System tray** icon, minimize to tray, and close-to-tray option.
- **Global hotkey** `Ctrl+Alt+J` brings the launcher to the front from anywhere.
- Launch automatically when Windows starts, open fullscreen on launch, and create desktop shortcuts.
- Optional laptop notifications for low battery, charger, and Wi-Fi changes, including Windows notifications when the window is hidden.

### Backup and data
- **Automatic backups** on open, every 30 minutes, and on exit.
- **Cloud backup** to any OneDrive or Google Drive synced folder.
- **Export and import** your library as a backup file.

---

## Installation

### Requirements

| Requirement | Details |
|---|---|
| Operating system | Windows 10 or 11 |
| Node.js | Version 18 or newer ([download](https://nodejs.org)) |
| Internet | Needed on first run to download Electron, and for optional features (store info, lyrics, video wallpapers) |

### Option 1: One-click start (easiest)

1. Download this repository as a ZIP (**Code > Download ZIP**) and extract it, or clone it:
   ```bash
   git clone https://github.com/YOUR_GITHUB_USERNAME/JZZ-GameLibrary.git
   ```
2. Install [Node.js](https://nodejs.org) if you do not have it yet.
3. Double-click **`MULAI-SEMUA.bat`**.
4. Wait while Electron is downloaded. The first launch takes a while, and later launches are fast.

### Option 2: Run from the command line

```bash
cd GameLibrary
npm install
npm start
```

You can also double-click `GameLibrary/Mulai.bat`, which installs dependencies if needed and then starts the app.

---

## Quick start

1. **Import your games**: open the app and use the import option for Steam and Epic, or click **Add game** (`N`) to add an `.exe`.
2. **Pick a game** on the Home screen to see its background, then press **Play**.
3. **Add music** in the **Music** tab with the **+** button (files or whole folders).
4. **Optional**: turn on chat, voice commands, and cloud backup in **Settings**.

---

## Chat with friends

### Same Wi-Fi (no server needed)

1. Click the chat button in the top bar and choose **Enable chat**.
2. Select **Same Wi-Fi (automatic)**, enter a name (a profile photo is optional), and click **Save & connect**.
3. Do the same on your friend's laptop (same Wi-Fi, same app version).
4. Click **+**. Your friend appears under "Players on this Wi-Fi". Click **Add**.
5. Your friend clicks **Accept**, and you can chat.

Notes:
- One laptop automatically becomes the chat host. If it closes the app, another laptop takes over and chats reconnect on their own.
- When Windows asks about the firewall, choose **Allow access** (private network).
- Public Wi-Fi (cafes, schools, hotspots) often blocks devices from talking to each other, so discovery may fail there. Home Wi-Fi usually works.

### Over the internet (optional)

Choose **Own server (internet)** in chat settings. You need a small online server, see [`ChatServer/README.md`](ChatServer/README.md). It runs on Render (free tier), Railway, Fly.io, or any VPS with `node server.js`.

> Everyone chatting must use the **same app version**.

---

## Voice commands

Press `V` or `Ctrl+Alt+V`, then say one of these (English and Indonesian are supported):

| Say | Action |
|---|---|
| "open YouTube" | Opens a site in the Media tab |
| "open Library" / "open Media" / "open Music" / "open Trophies" / "open Statistics" / "open Settings" | Switches tab |
| "open *game title*" | Finds and opens a game (also works with abbreviations such as "GTA") |
| "play music" / "pause music" / "resume music" | Controls playback |
| "next song" / "previous song" | Changes track |
| "volume up" / "volume down" | Changes music volume |
| "full screen" | Toggles fullscreen |
| "search game" / "add game" | Opens search or the add-game dialog |

Windows requires **Settings > Privacy > Microphone** to allow desktop apps.

---

## Keyboard and gamepad controls

### Keyboard

| Key | Action |
|---|---|
| `N` | Add game |
| `/` | Search games |
| `F2` | Edit name and logo (Music tab: edit song info) |
| `O` | Open game folder |
| `I` | Game page (info, related content, activity, updates) |
| `Delete` | Remove from library |
| `M` | Sound on or off |
| `F11` | Fullscreen |
| `Esc` | Close or go back |
| `F10` | Back from Media (YouTube, TikTok) |
| `C` | Control Center |
| `1` to `5` | Switch tab |
| `Ctrl+←` / `Ctrl+→` | Previous or next tab |
| `Home` / `End` | First or last game |
| `PageUp` / `PageDown` | Jump 5 games |
| `Space` | Play or pause (Music tab) |
| `V` or `Ctrl+Alt+V` | Voice commands |

### Global hotkeys (work from any app)

| Key | Action |
|---|---|
| `Ctrl+Alt+J` | Bring the launcher to the front |
| `Ctrl+Alt+P` | Music pause or play |
| `Ctrl+Alt+N` | Next song |
| `Ctrl+Alt+B` | Previous song |
| `Ctrl+Alt+S` | Screenshot into the current game's gallery |

### Gamepad

| Button | Action |
|---|---|
| D-pad / left stick | Navigate |
| A | Play, open, or play song |
| B | Back or close |
| X | Search |
| Y | Favorite a game or like a song |
| LB / RB | Switch tab |
| LT / RT | Change filter (Library) or playlist (Music) |
| Select | Toggle grid or list (Library) |
| Start | Play or pause (Music) |
| ← / → in Music | Previous or next song |
| Right stick | Scroll |

---

## Settings overview

| Section | What you can change |
|---|---|
| Sound | Sound effects, gamepad haptics, intro music, JZZ Performance welcome sound |
| Appearance | Theme, accent, tile size, UI scale, background brightness, poster covers, 3D tilt, film grain, parallax |
| Home | Section order, highlight color mode, media dock, summary, on-screen button hints |
| Performance | Video wallpapers, battery saver, smoothness guard, idle relaxed mode |
| Startup | Intro screen, fullscreen on launch, launch with Windows, tray options |
| Gaming | Game Mode, High Performance power plan, music volume while playing, pause animations while playing, break reminders, daily recommendations |
| Music | Automatic lyrics search, pause music when the app is inactive, global music hotkeys |
| Chat and voice | Enable chat, enable voice commands, per-game intro |
| Data | Export and import library, automatic backup folder, cloud backup |

---

## Project structure

```
JZZ-GameLibrary/
├── MULAI-SEMUA.bat        One-click launcher
├── BACA-DULU.txt          Quick start notes (Indonesian)
├── GameLibrary/           The Electron app
│   ├── main.js            Main process (IPC, files, settings, backups)
│   ├── preload.js         Secure bridge to the UI
│   ├── index.html         The full interface
│   ├── splash.html        Opening screen
│   ├── launchers.js       Steam and Epic game detection (VDF parser, registry)
│   ├── hub.js             Game page data (store, DLC, news, cache)
│   ├── music.js           Audio metadata reader (ID3, FLAC, M4A)
│   ├── chat.js            Chat client logic
│   ├── chatserver.js      Built-in chat host for same-Wi-Fi mode
│   ├── lan.js             UDP discovery for same-Wi-Fi chat
│   ├── package.json
│   └── Mulai.bat
└── ChatServer/            Optional standalone chat relay (Node.js only)
    ├── server.js
    └── README.md
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Node.js belum terpasang` | Install Node.js 18+ from [nodejs.org](https://nodejs.org), then run the `.bat` again. |
| First launch is slow | Electron is being downloaded. This happens only once. |
| Friends do not appear in chat | Check that both laptops use the same Wi-Fi and the same app version, and allow the Windows firewall prompt. Avoid public Wi-Fi. |
| Voice commands do not hear me | Allow desktop apps in Windows **Privacy > Microphone**, and set the correct input device in **Sound** settings. |
| Video wallpapers stutter | Turn on battery saver or the smoothness guard in Settings, or use image backgrounds. |
| A game is not detected | Use **Add game** to add its `.exe`, or run the Steam/Epic import again. |

---

## Privacy and data

- Your library, friends, and chat history are stored **locally on your computer**.
- The app only **reads** Steam and Epic files and never writes to them.
- Store information comes from the public Steam API and is cached locally. Lyrics lookup and video wallpaper search use online services only if you enable them.
- Chat messages are **not end-to-end encrypted**. In internet mode, the server owner can technically see queued messages. Do not send passwords or sensitive information.

---

## About the author

JZZ GameLibrary is designed and built by **one Indonesian developer**, a student who loves games and wanted a console-style home for his own library.

Made in Indonesia 🇮🇩

- GitHub: [@YOUR_GITHUB_USERNAME](https://github.com/YOUR_GITHUB_USERNAME)

Suggestions, bug reports, and ideas are welcome. Please open an [issue](../../issues).

---

## License

Add a license of your choice (for example [MIT](https://choosealicense.com/licenses/mit/)) as a `LICENSE` file.

---

*JZZ GameLibrary is a fan-made project and is not affiliated with Sony, Valve, or Epic Games. PlayStation, Steam, and Epic Games are trademarks of their respective owners.*
