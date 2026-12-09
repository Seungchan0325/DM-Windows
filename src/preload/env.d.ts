import type { InstagramDMAPI } from '../shared/types';

declare global {
  interface Window {
    instagramDM: InstagramDMAPI;
  }
}

export {};
