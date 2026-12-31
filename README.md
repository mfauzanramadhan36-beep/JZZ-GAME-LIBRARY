JZZ Game Library

A PlayStation-style game library for Windows. All your games in one place, with player chat, a music player, and voice commands.

Version 2.27.0 · Windows 10/11 · Built with Electron 33

Features
Game library: Steam/Epic import, automatic covers and title logos, play time statistics and history
Controls: gamepad support with a gamepad tester, command palette (Ctrl+K), typed and voice commands
Music and media: built-in music player and a media tab for sites such as YouTube and Discord
Code tab: save and organize code snippets, auto-typing mode, AI code generation (needs your own API key)
Chat: friend chat through your own small Node.js server (see ChatServer/)
Installation
Download the latest version from Releases and extract it.
Run Pasang.bat. It installs Node.js (via winget) if needed, downloads Electron, and creates shortcuts.

An internet connection is required the first time. To uninstall, run Hapus.bat.

Run from source
bash
cd app
npm install
npm start

To build the Windows installer, run Bangun-Setup.bat. The output goes to Hasil/.

Project structure
Folder	Contents
app/	Electron app (JavaScript, HTML, CSS)
ts/	TypeScript sources for some modules
rust/	jzz-core, game size counting and other helpers
cpp/	jzz-proc source
ChatServer/	Chat relay server
Online features

Cover art, song artwork, AI code generation and chat need internet. Song titles and artists are sent to the iTunes search service to find artwork.

Author

Fauzan Ramadhan
