import type {
  NativeFolderResult,
  UpdateDownloadProgress,
  UpdateDownloadResult,
} from './native-folder';

export interface DesktopPrefs {
  systemVolumeSync: boolean;
  minimizeToTray: boolean;
}

export type DesktopTrayAction = 'toggle' | 'next' | 'prev';

interface SonoraDesktopBridge {
  getSystemVolume(): Promise<number | null>;
  setSystemVolume(volume: number): Promise<boolean>;
  onVolumeChanged(handler: (volume: number) => void): () => void;
  pickFolder?(): Promise<NativeFolderResult>;
  restoreFolders?(): Promise<NativeFolderResult>;
  clearFolders?(): Promise<{ ok: boolean }>;
  deleteTrack?(url: string): Promise<{ ok: boolean; error?: string }>;
  saveCover?(
    trackKey: string,
    mime: string,
    bytes: Uint8Array
  ): Promise<{ id: string; coverUrl: string } | null>;
  getDesktopPrefs?(): Promise<DesktopPrefs>;
  setDesktopPrefs?(patch: Partial<DesktopPrefs>): Promise<DesktopPrefs>;
  onTrayAction?(handler: (action: DesktopTrayAction) => void): () => void;
  downloadAndInstallUpdate?(url: string, fileName: string): Promise<UpdateDownloadResult>;
  onUpdateDownloadProgress?(handler: (progress: UpdateDownloadProgress) => void): () => void;
}

declare global {
  interface Window {
    sonoraDesktop?: SonoraDesktopBridge;
  }
}

export function isDesktopWithSystemVolume(): boolean {
  return typeof window !== 'undefined' && Boolean(window.sonoraDesktop);
}

export async function getDesktopSystemVolume(): Promise<number | null> {
  if (!isDesktopWithSystemVolume()) return null;
  try {
    const vol = await window.sonoraDesktop!.getSystemVolume();
    return typeof vol === 'number' && Number.isFinite(vol) ? vol : null;
  } catch {
    return null;
  }
}

export async function setDesktopSystemVolume(volume: number): Promise<boolean> {
  if (!isDesktopWithSystemVolume()) return false;
  try {
    const clamped = Math.max(0, Math.min(1, volume));
    return await window.sonoraDesktop!.setSystemVolume(clamped);
  } catch {
    return false;
  }
}

export function onDesktopVolumeChanged(handler: (volume: number) => void): () => void {
  if (!isDesktopWithSystemVolume()) return () => {};
  return window.sonoraDesktop!.onVolumeChanged(handler);
}

export function isDesktopWithFolders(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.sonoraDesktop?.pickFolder === 'function' &&
    typeof window.sonoraDesktop?.restoreFolders === 'function' &&
    typeof window.sonoraDesktop?.clearFolders === 'function'
  );
}

export function pickDesktopFolder(): Promise<NativeFolderResult> {
  return window.sonoraDesktop!.pickFolder!();
}

export function restoreDesktopFolders(): Promise<NativeFolderResult> {
  return window.sonoraDesktop!.restoreFolders!();
}

export function clearDesktopFolders(): Promise<{ ok: boolean }> {
  return window.sonoraDesktop!.clearFolders!();
}

export async function deleteDesktopTrack(
  url: string
): Promise<{ ok: boolean; error?: string }> {
  if (
    typeof window === 'undefined' ||
    typeof window.sonoraDesktop?.deleteTrack !== 'function'
  ) {
    return {ok: false, error: 'Delete is not available on this desktop build'};
  }
  try {
    return await window.sonoraDesktop.deleteTrack(url);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err ?? 'Delete failed'),
    };
  }
}

export async function saveDesktopCover(
  trackKey: string,
  mime: string,
  bytes: Uint8Array
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof window.sonoraDesktop?.saveCover !== 'function') {
    return null;
  }
  try {
    const res = await window.sonoraDesktop.saveCover(trackKey, mime, bytes);
    return res?.coverUrl ?? null;
  } catch {
    return null;
  }
}

export function isDesktopWithPrefs(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.sonoraDesktop?.getDesktopPrefs === 'function' &&
    typeof window.sonoraDesktop?.setDesktopPrefs === 'function'
  );
}

export async function getDesktopPrefs(): Promise<DesktopPrefs | null> {
  if (!isDesktopWithPrefs()) return null;
  try {
    return await window.sonoraDesktop!.getDesktopPrefs!();
  } catch {
    return null;
  }
}

export async function setDesktopPrefs(patch: Partial<DesktopPrefs>): Promise<DesktopPrefs | null> {
  if (!isDesktopWithPrefs()) return null;
  try {
    return await window.sonoraDesktop!.setDesktopPrefs!(patch);
  } catch {
    return null;
  }
}

export function onDesktopTrayAction(handler: (action: DesktopTrayAction) => void): () => void {
  if (typeof window === 'undefined' || typeof window.sonoraDesktop?.onTrayAction !== 'function') {
    return () => {};
  }
  return window.sonoraDesktop.onTrayAction(handler);
}

export function isDesktopWithUpdater(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.sonoraDesktop?.downloadAndInstallUpdate === 'function'
  );
}

export function downloadAndInstallDesktopUpdate(
  url: string,
  fileName: string
): Promise<UpdateDownloadResult> {
  return window.sonoraDesktop!.downloadAndInstallUpdate!(url, fileName);
}

export function onDesktopUpdateProgress(
  handler: (progress: UpdateDownloadProgress) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.sonoraDesktop?.onUpdateDownloadProgress !== 'function') {
    return () => {};
  }
  return window.sonoraDesktop.onUpdateDownloadProgress(handler);
}
