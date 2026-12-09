# InstagramDM (Windows)

[한국어](README.md)

> Forked and ported to Windows from [yeonfish6040/DM](https://github.com/yeonfish6040/DM) (macOS SwiftUI app).

A Windows desktop client for Instagram Web DMs built with Electron, TypeScript, and React. Preserves the original app's local-pipe Chrome DevTools Protocol architecture, isolated browser profile, focus-aware read-receipt protection, and DM page parser (`resources/DMPage.js`).

## Download & Running

### Windows Binaries (v0.1.0)
- [Installer (NSIS, x64)](https://github.com/Seungchan0325/DM-Windows/releases/download/v0.1.0/InstagramDM-0.1.0-Windows-x64-setup.exe)
- [Portable (.exe, x64)](https://github.com/Seungchan0325/DM-Windows/releases/download/v0.1.0/InstagramDM-0.1.0-Windows-x64-portable.exe)

## Building & Running

Requires Node.js 20+.

```powershell
npm install
npm run start
```

Development mode (Vite HMR + Electron):

```powershell
npm run dev
```

Build Windows NSIS installer and portable `.exe`:

```powershell
npm run dist:win
```

### Bundling Chromium (Optional)
Out of the box, InstagramDM automatically detects installed **Google Chrome**, **Microsoft Edge**, **Brave**, or **Chromium** on Windows. To bundle a standalone Windows Chromium build into `resources/chromium`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/embed-chromium.ps1 -ZipPath C:\path\to\ungoogled-chromium-win64.zip
```

## First Launch & Sign-In

1. Choose the app language on first launch (**System Language**, **한국어**, or **English**). You can change it later from the top-left menu under **Language…**.
2. Click **Log In to Instagram**. To use a phone passkey, click **Use a Passkey…** to open a visible Chromium login window and scan Instagram's QR code.
3. To use a specific browser executable, choose **Choose Chromium…** in the app menu or pass `--chromium <path>` on launch.

Browser profiles are stored separately under `%APPDATA%\InstagramDM\Profiles`. Communication with Chromium uses `--remote-debugging-pipe` (Windows CRT stdio fd 3/4) with no TCP debugging port exposed.

## Features

- Inbox list, conversation search, infinite scroll pagination, and message transcript view
- Sender grouping, typing indicator, upward history pagination with scroll anchor preservation
- Read receipts from DOM and `/api/v1/direct_v2/` JSON responses plus WebSocket frame counting
- Focus-aware tab freezing (`Page.setWebLifecycleState`) with background Windows Toast notifications via an isolated inbox tab
- Photo/video preview & in-app playback, photo/video/sticker sending, quoted replies, emoji reactions, right-click menu, and Instagram message options modal
- Automatic Windows light/dark theme adaptation and English/Korean localization
