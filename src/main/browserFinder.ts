import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { settings } from './settings';

export function getResourcesRoot(): string {
  if (app.isPackaged) {
    return process.resourcesPath;
  }
  return path.resolve(app.getAppPath(), 'resources');
}

export function getBundledChromiumPath(): string | null {
  const candidates = [
    path.join(getResourcesRoot(), 'chromium', 'chrome.exe'),
    path.join(getResourcesRoot(), 'chromium', 'chromium.exe'),
  ];
  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

export function isExecutableFile(filePath: string | null | undefined): boolean {
  if (!filePath) return false;
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

function getSystemBrowserCandidates(): string[] {
  const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localAppData = process.env['LOCALAPPDATA'] || '';

  const list: string[] = [
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(localAppData, 'Chromium', 'Application', 'chrome.exe'),
  ];

  return list.filter(Boolean);
}

export function resolveInitialBrowserExecutable(argv: string[]): string | null {
  const flagIndex = argv.indexOf('--chromium');
  const provided = flagIndex >= 0 && flagIndex + 1 < argv.length ? argv[flagIndex + 1] : null;
  const selected = settings.getExplicitChromium();
  const bundled = getBundledChromiumPath();
  const previous = settings.getPreviousChromium();

  const options = [provided, selected, bundled, previous, ...getSystemBrowserCandidates()];
  for (const candidate of options) {
    if (isExecutableFile(candidate)) return candidate!;
  }
  return null;
}
