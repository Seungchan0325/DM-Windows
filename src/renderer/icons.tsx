import React from 'react';
import type { AttachmentKind } from '../shared/types';

interface IconProps {
  size?: number;
  className?: string;
}

export const IconMenu: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const IconWaveform: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M1.5 8h2l1.8-4.5 2.4 9 2.3-6 1.5 1.5h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSearch: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="7.25" cy="7.25" r="4.75" stroke="currentColor" strokeWidth="1.4" />
    <path d="M10.8 10.8L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconRefresh: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M13.2 8a5.2 5.2 0 1 1-1.3-3.45M13.2 2.8v2.7h-2.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconChevronLeft: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M10 3.2L5.2 8 10 12.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconChevronRight: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconPaperclip: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M11.6 4.7L6.3 10a1.8 1.8 0 0 0 2.55 2.55l5.3-5.3a3.2 3.2 0 0 0-4.53-4.53l-5.7 5.7a4.6 4.6 0 0 0 6.5 6.5l4.4-4.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconSmile: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.35" />
    <circle cx="5.9" cy="6.6" r="0.8" fill="currentColor" />
    <circle cx="10.1" cy="6.6" r="0.8" fill="currentColor" />
    <path d="M5.4 9.6c.6 1.1 1.55 1.65 2.6 1.65s2-.55 2.6-1.65" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

export const IconArrowUp: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M8 13V3.2M3.8 7.2L8 3l4.2 4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconReply: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M6.2 4.2L2.4 8l3.8 3.8M2.8 8h6.5a4.2 4.2 0 0 1 4.2 4.2v.6" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCopy: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.35" />
    <path d="M10.5 5.5V3.7A1.2 1.2 0 0 0 9.3 2.5H3.7a1.2 1.2 0 0 0-1.2 1.2v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8" stroke="currentColor" strokeWidth="1.35" />
  </svg>
);

export const IconEllipsis: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
    <circle cx="8" cy="8" r="1.2" fill="currentColor" />
    <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
  </svg>
);

export const IconX: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M8 3.2v9.6M3.2 8h9.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const IconMinus: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M3.2 8h9.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const IconCheck: React.FC<IconProps> = ({ size = 11, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M3 8.5l3.2 3.2L13 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconCircle: React.FC<IconProps> = ({ size = 10, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

export const IconLock: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="3" y="7" width="10" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.35" />
    <path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" stroke="currentColor" strokeWidth="1.35" />
  </svg>
);

export const IconPauseCircle: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.35" />
    <path d="M6.4 5.5v5M9.6 5.5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconBackground: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2.2" y="4.8" width="8.5" height="7.5" rx="1.4" stroke="currentColor" strokeWidth="1.3" />
    <path d="M5.3 4.8V3.7A1.4 1.4 0 0 1 6.7 2.3h5.7a1.4 1.4 0 0 1 1.4 1.4v5.7a1.4 1.4 0 0 1-1.4 1.4h-1.7" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconChat: React.FC<IconProps> = ({ size = 28, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className}>
    <path d="M4.5 6.5A3 3 0 0 1 7.5 3.5h7a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-5l-3.5 3v-3h-1.5a1 1 0 0 1-1-1v-7Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M17.5 8.5h1a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1-2.5 2.5H17v2.5l-2.8-2.5h-3.7a2.5 2.5 0 0 1-2.4-1.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconUser: React.FC<IconProps> = ({ size = 28, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className}>
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="9.2" r="3" stroke="currentColor" strokeWidth="1.5" />
    <path d="M6.8 18.2c1.2-2.4 3.1-3.6 5.2-3.6s4 1.2 5.2 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const IconTray: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M2.5 9.2l1.3-5.2A1 1 0 0 1 4.8 3.2h6.4a1 1 0 0 1 1 .8l1.3 5.2v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-3Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M2.5 9.2h3l1 1.6h3l1-1.6h3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

export const IconAlert: React.FC<IconProps> = ({ size = 28, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className}>
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M12 7.5v5.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <circle cx="12" cy="16.3" r="1" fill="currentColor" />
  </svg>
);

export const IconApp: React.FC<IconProps> = ({ size = 28, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

export const IconPhoto: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2" y="3" width="12" height="10" rx="1.6" stroke="currentColor" strokeWidth="1.35" />
    <circle cx="5.5" cy="6.2" r="1.1" fill="currentColor" />
    <path d="M2.5 11.4l3.2-3.2 2.4 2.3 2.1-2.1 3.3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <path d="M4.5 3.2l8.2 4.8-8.2 4.8V3.2z" />
  </svg>
);

export const IconArrowUpRight: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M5 11l6-6M6.2 5H11v4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconFile: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M4 2.2h5.3L12.5 5.4V13.8H4V2.2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    <path d="M9.2 2.2v3.3h3.3" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconStory: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="4" y="2" width="8" height="12" rx="1.6" stroke="currentColor" strokeWidth="1.35" />
  </svg>
);

export const IconFilm: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
    <path d="M5 3v10M11 3v10M2 6.3h3M2 9.7h3M11 6.3h3M11 9.7h3" stroke="currentColor" strokeWidth="1.2" />
  </svg>
);

export const AttachmentKindIcon: React.FC<{ kind: AttachmentKind; size?: number; className?: string }> = ({
  kind,
  size = 14,
  className,
}) => {
  switch (kind) {
    case 'image':
      return <IconPhoto size={size} className={className} />;
    case 'sticker':
      return <IconSmile size={size} className={className} />;
    case 'story':
      return <IconStory size={size} className={className} />;
    case 'video':
      return <IconPlay size={size} className={className} />;
    case 'audio':
      return <IconWaveform size={size} className={className} />;
    case 'reel':
    case 'share':
      return <IconArrowUpRight size={size} className={className} />;
    case 'file':
      return <IconFile size={size} className={className} />;
  }
};
