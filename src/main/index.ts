import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
} from 'electron';
import type {
  AppLanguage,
  AttachmentKind,
  BoundsRect,
  InboxUIState,
  MessageAttachment,
  MessageQuote,
  PickedMediaFile,
  StickerOption,
} from '../shared/types';
import { t } from '../shared/i18n';
import { getResourcesRoot } from './browserFinder';
import { InboxController } from './inboxController';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'avif'];
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

app.setAppUserModelId('dev.yeonfish.InstagramDM');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let controller: InboxController | null = null;
let isShuttingDown = false;

function titleBarColors(): { color: string; symbolColor: string } {
  const dark = nativeTheme.shouldUseDarkColors;
  return {
    color: dark ? '#151E1B' : '#F2F6F3',
    symbolColor: dark ? '#ECF4EF' : '#142821',
  };
}

function broadcastState(state: InboxUIState): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dm:state', state);
  }
}

function createWindow(): void {
  const iconPath = path.join(getResourcesRoot(), 'icons', 'icon.ico');
  const overlay = titleBarColors();

  const win = new BrowserWindow({
    title: 'InstagramDM',
    width: 900,
    height: 620,
    minWidth: 700,
    minHeight: 470,
    show: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#151E1B' : '#F2F6F3',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: overlay.color,
      symbolColor: overlay.symbolColor,
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = win;
  Menu.setApplicationMenu(null);

  controller?.attachWindow(win);

  nativeTheme.on('updated', () => {
    if (win.isDestroyed()) return;
    const next = titleBarColors();
    win.setTitleBarOverlay({
      color: next.color,
      symbolColor: next.symbolColor,
      height: 40,
    });
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  win.on('focus', () => controller?.updateFocus(true));
  win.on('blur', () => controller?.updateFocus(false));
  win.on('minimize', () => controller?.updateFocus(false));
  win.on('restore', () => controller?.updateFocus(win.isFocused()));
  win.once('ready-to-show', () => {
    if (!win.isVisible()) win.show();
    controller?.updateFocus(win.isFocused());
  });
  win.webContents.once('did-finish-load', () => {
    if (!win.isVisible()) win.show();
    controller?.updateFocus(win.isFocused());
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'));
  }
}

function registerIPC(ctrl: InboxController): void {
  ipcMain.handle('dm:getState', () => ctrl.getUIState());
  ipcMain.handle('dm:setLanguage', (_e, choice: AppLanguage) => ctrl.setLanguage(choice));
  ipcMain.handle('dm:chooseBrowser', () => ctrl.chooseBrowser());
  ipcMain.handle('dm:useBundledChromium', () => ctrl.useBundledChromium());
  ipcMain.handle('dm:reload', () => ctrl.reload());
  ipcMain.handle('dm:selectConversation', (_e, id: string | null) => ctrl.select(id));
  ipcMain.handle('dm:loadMore', () => ctrl.loadMore());
  ipcMain.handle('dm:loadOlderMessages', () => ctrl.loadOlderMessages());
  ipcMain.handle(
    'dm:send',
    (_e, text: string, thread: string, replyingTo: string | null, quote: MessageQuote | null) =>
      ctrl.send(text, thread, replyingTo, quote),
  );
  ipcMain.handle(
    'dm:sendMedia',
    (_e, filePath: string, kind: AttachmentKind, thread: string) =>
      ctrl.sendMedia(filePath, kind, thread),
  );
  ipcMain.handle('dm:pickMediaFile', async (): Promise<PickedMediaFile | null> => {
    if (!mainWindow) return null;
    const locale = ctrl.resolvedLocale;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: t(locale, 'Attach a Photo or Video'),
      properties: ['openFile'],
      filters: [
        {
          name: t(locale, 'Media'),
          extensions: [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS],
        },
        { name: t(locale, 'Photo'), extensions: IMAGE_EXTENSIONS },
        { name: t(locale, 'Video'), extensions: VIDEO_EXTENSIONS },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const chosen = result.filePaths[0];
    const ext = path.extname(chosen).slice(1).toLowerCase();
    const kind: 'image' | 'video' = VIDEO_EXTENSIONS.includes(ext) ? 'video' : 'image';
    return { path: chosen, name: path.basename(chosen), kind };
  });
  ipcMain.handle('dm:react', (_e, emoji: string, messageId: string) =>
    ctrl.react(emoji, messageId),
  );
  ipcMain.handle(
    'dm:resolveAttachment',
    (_e, attachment: MessageAttachment, messageId: string) =>
      ctrl.resolveAttachment(attachment, messageId),
  );
  ipcMain.handle('dm:openExternal', async (_e, rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore
    }
  });
  ipcMain.handle('dm:copyText', (_e, text: string) => {
    clipboard.writeText(text);
  });
  ipcMain.handle('dm:stickers', (_e, query: string, thread: string) =>
    ctrl.stickers(query, thread),
  );
  ipcMain.handle('dm:closeStickers', (_e, thread: string) => ctrl.closeStickers(thread));
  ipcMain.handle('dm:sendSticker', (_e, option: StickerOption, thread: string) =>
    ctrl.sendSticker(option, thread),
  );
  ipcMain.handle('dm:openMessageOptions', (_e, messageId: string, thread: string) =>
    ctrl.openMessageOptions(messageId, thread),
  );
  ipcMain.handle('dm:chooseMessageOption', (_e, id: string, thread: string) =>
    ctrl.chooseMessageOption(id, thread),
  );
  ipcMain.handle(
    'dm:updateMessageOptionField',
    (_e, id: string, value: string, thread: string) =>
      ctrl.updateMessageOptionField(id, value, thread),
  );
  ipcMain.handle('dm:closeMessageOptions', (_e, thread: string) =>
    ctrl.closeMessageOptions(thread),
  );
  ipcMain.handle('dm:login', () => ctrl.login());
  ipcMain.handle('dm:cancelLogin', () => ctrl.cancelLogin());
  ipcMain.handle('dm:beginChromiumLogin', () => ctrl.beginChromiumLogin());
  ipcMain.handle('dm:reloadLoginPage', () => ctrl.reloadLoginPage());
  ipcMain.handle('dm:setLoginViewBounds', (_e, bounds: BoundsRect | null) =>
    ctrl.setLoginViewBounds(bounds),
  );
  ipcMain.handle('dm:clearActionError', () => ctrl.clearActionError());
  ipcMain.handle('dm:quit', () => app.quit());
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  controller = new InboxController(process.argv, broadcastState);
  registerIPC(controller);
  createWindow();
});

app.on('before-quit', (event) => {
  if (isShuttingDown || !controller) return;
  event.preventDefault();
  isShuttingDown = true;
  void controller.shutDown().finally(() => {
    app.quit();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
