[README.md](https://github.com/user-attachments/files/35558811/README.md)
# JZZ Game Library

A PlayStation-style game library for Windows. All your games in one place, with player chat, a music player, and voice commands.

Version 2.6.0 · Windows 10/11 · Built with Electron 33

## Features

- **Main menu**: Home, Library, Media, Music, Trophies, and Statistics, with keyboard shortcuts (arrow keys, `Enter`, `/` to search, `F` to favorite).
- **Game library** with a console-style look: favorites, sorting by last played, and automatic covers taken from game icons.
- **Steam and Epic Games**: installed games are read from the launcher and started through the original launcher. The app only reads launcher files and never writes to them.
- **Game page**: store info, DLC, trailers, screenshots, news, and patch notes from the public Steam API. Results are cached so they still show offline.
- **Player chat**: on the same Wi-Fi with no server and no code, or over the internet with your own server.
- **Media**: quick access to YouTube, TikTok, Google, Twitch, YouTube Music, Discord, WhatsApp, Instagram, and SoundCloud, with a search box and recently opened history.
- **Music player**: reads title, artist, album, and cover art from MP3, FLAC, and M4A files.
- **Voice commands**: press `V` or `Ctrl+Alt+V`.
- **Intro screen** in console style with animation and music. It can be turned off in Settings.
- **Safe data**: the library is written atomically, with a `.bak` copy and daily backups for automatic recovery if a file gets corrupted.

## Installation

Requires Windows 10/11 and an internet connection for the first install. **Node.js is not required.**

1. Download this repository (**Code > Download ZIP**) and extract it.
2. Double-click `Pasang.bat`. Electron (about 100 MB) is downloaded once.
3. Open the app from the **JZZ Game Library** shortcut on your Desktop or Start menu.

To update, run `Pasang.bat` again. Your library is kept.

To uninstall, run `Hapus.bat` in `%LOCALAPPDATA%\JZZGameLibrary`. Your library data stays in `%APPDATA%\game-library`.

> Windows may show a SmartScreen warning because the installer is not digitally signed. Choose **More info > Run anyway**.

## Running from source (for developers)

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
cd app
npm install
npm start
```

## Chat

**Same Wi-Fi (automatic)**

1. In the app, click the chat button in the top bar, then **Enable chat**.
2. Choose **Same Wi-Fi (automatic)**, enter your name, then **Save & connect**.
3. Repeat on your friend's laptop (same Wi-Fi, same app version).
4. Click **+**, pick their name under **Players on this Wi-Fi**, then **Add**. Your friend clicks **Accept**.

One laptop automatically becomes the chat host. If that laptop closes the app, another one takes over. When Windows asks about the firewall, choose **Allow access** for private networks. Public Wi-Fi often blocks devices from talking to each other, so discovery may fail there.

**Over the internet**

Choose **Own server (internet)** in the chat settings. A guide for hosting a free server is in [`ChatServer/README.md`](ChatServer/README.md).

All players must use the **same app version**.

## Project structure

```
app/          Electron app (main.js, index.html, chat, music, and launcher modules)
ChatServer/   Optional chat server for chat over the internet (Node.js only)
Pasang.bat    Installer: copies the app, downloads Electron, creates shortcuts
Hapus.bat     Removes the app and shortcuts
```

## Privacy

Your library and chat history are stored on each player's own computer. Chat through a server is not end-to-end encrypted, so do not send passwords or sensitive data.

## License

Not set yet. Add a `LICENSE` file before making the repository public.
