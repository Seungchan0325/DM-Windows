import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppLanguage,
  AttachmentKind,
  BoundsRect,
  InboxUIState,
  InstagramDMAPI,
  MessageAttachment,
  MessageQuote,
  StickerOption,
} from '../shared/types';

const api: InstagramDMAPI = {
  getState: () => ipcRenderer.invoke('dm:getState'),
  onStateChange: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: InboxUIState) => listener(state);
    ipcRenderer.on('dm:state', handler);
    return () => ipcRenderer.removeListener('dm:state', handler);
  },
  setLanguage: (choice: AppLanguage) => ipcRenderer.invoke('dm:setLanguage', choice),
  chooseBrowser: () => ipcRenderer.invoke('dm:chooseBrowser'),
  useBundledChromium: () => ipcRenderer.invoke('dm:useBundledChromium'),
  reload: () => ipcRenderer.invoke('dm:reload'),
  selectConversation: (id: string | null) => ipcRenderer.invoke('dm:selectConversation', id),
  loadMore: () => ipcRenderer.invoke('dm:loadMore'),
  loadOlderMessages: () => ipcRenderer.invoke('dm:loadOlderMessages'),
  send: (text: string, thread: string, replyingTo: string | null, quote: MessageQuote | null) =>
    ipcRenderer.invoke('dm:send', text, thread, replyingTo, quote),
  sendMedia: (filePath: string, kind: AttachmentKind, thread: string) =>
    ipcRenderer.invoke('dm:sendMedia', filePath, kind, thread),
  pickMediaFile: () => ipcRenderer.invoke('dm:pickMediaFile'),
  react: (emoji: string, messageId: string) => ipcRenderer.invoke('dm:react', emoji, messageId),
  resolveAttachment: (attachment: MessageAttachment, messageId: string) =>
    ipcRenderer.invoke('dm:resolveAttachment', attachment, messageId),
  openExternal: (url: string) => ipcRenderer.invoke('dm:openExternal', url),
  copyText: (text: string) => ipcRenderer.invoke('dm:copyText', text),
  stickers: (query: string, thread: string) => ipcRenderer.invoke('dm:stickers', query, thread),
  closeStickers: (thread: string) => ipcRenderer.invoke('dm:closeStickers', thread),
  sendSticker: (option: StickerOption, thread: string) =>
    ipcRenderer.invoke('dm:sendSticker', option, thread),
  openMessageOptions: (messageId: string, thread: string) =>
    ipcRenderer.invoke('dm:openMessageOptions', messageId, thread),
  chooseMessageOption: (id: string, thread: string) =>
    ipcRenderer.invoke('dm:chooseMessageOption', id, thread),
  updateMessageOptionField: (id: string, value: string, thread: string) =>
    ipcRenderer.invoke('dm:updateMessageOptionField', id, value, thread),
  closeMessageOptions: (thread: string) => ipcRenderer.invoke('dm:closeMessageOptions', thread),
  login: () => ipcRenderer.invoke('dm:login'),
  cancelLogin: () => ipcRenderer.invoke('dm:cancelLogin'),
  beginChromiumLogin: () => ipcRenderer.invoke('dm:beginChromiumLogin'),
  reloadLoginPage: () => ipcRenderer.invoke('dm:reloadLoginPage'),
  setLoginViewBounds: (bounds: BoundsRect | null) =>
    ipcRenderer.invoke('dm:setLoginViewBounds', bounds),
  clearActionError: () => ipcRenderer.invoke('dm:clearActionError'),
  quit: () => ipcRenderer.invoke('dm:quit'),
};

contextBridge.exposeInMainWorld('instagramDM', api);
