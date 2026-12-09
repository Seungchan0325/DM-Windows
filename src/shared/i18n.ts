import locales from './locales.json';
import type { AppLanguage, AttachmentKind } from './types';

export type ResolvedLocale = 'en' | 'ko';

const catalogs: Record<ResolvedLocale, Record<string, string>> = locales;

export function resolveLocale(choice: AppLanguage | null, systemLocale: string): ResolvedLocale {
  if (choice === 'ko') return 'ko';
  if (choice === 'en') return 'en';
  return systemLocale.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function t(locale: ResolvedLocale, key: string, ...args: string[]): string {
  const table = catalogs[locale] ?? catalogs.en;
  let template = table[key] ?? catalogs.en[key] ?? key;
  if (args.length > 0) {
    let idx = 0;
    template = template.replace(/%(?:(\d+)\$)?@/g, (_match, pos) => {
      if (pos) {
        const i = Number(pos) - 1;
        return args[i] ?? '';
      }
      const val = args[idx] ?? '';
      idx += 1;
      return val;
    });
  }
  return template;
}

export function attachmentKindName(kind: AttachmentKind, locale: ResolvedLocale): string {
  switch (kind) {
    case 'image':
      return t(locale, 'Photo');
    case 'sticker':
      return t(locale, 'Sticker');
    case 'story':
      return t(locale, 'Story');
    case 'video':
      return t(locale, 'Video');
    case 'audio':
      return t(locale, 'Voice Message');
    case 'reel':
      return t(locale, 'Reel');
    case 'share':
      return t(locale, 'Post');
    case 'file':
      return t(locale, 'File');
  }
}
