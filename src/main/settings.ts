import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { AppLanguage } from '../shared/types';

export interface StoredSettings {
  appLanguage?: AppLanguage;
  explicitChromiumExecutable?: string | null;
  chromiumExecutable?: string | null;
}

class SettingsStore {
  private cache: StoredSettings | null = null;

  private get filePath(): string {
    return path.join(app.getPath('userData'), 'settings.json');
  }

  private load(): StoredSettings {
    if (this.cache) return this.cache;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredSettings;
      this.cache = typeof parsed === 'object' && parsed !== null ? parsed : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  private save(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.cache ?? {}, null, 2) + '\n', 'utf8');
  }

  getLanguage(): AppLanguage | null {
    const value = this.load().appLanguage;
    if (value === 'system' || value === 'en' || value === 'ko') return value;
    return null;
  }

  setLanguage(choice: AppLanguage): void {
    const data = this.load();
    data.appLanguage = choice;
    this.save();
  }

  getExplicitChromium(): string | null {
    return this.load().explicitChromiumExecutable ?? null;
  }

  setExplicitChromium(executable: string | null): void {
    const data = this.load();
    data.explicitChromiumExecutable = executable;
    this.save();
  }

  getPreviousChromium(): string | null {
    return this.load().chromiumExecutable ?? null;
  }
}

export const settings = new SettingsStore();
