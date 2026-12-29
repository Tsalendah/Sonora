import type {
  NativeFolderResult,
  UpdateDownloadProgress,
  UpdateDownloadResult,
} from './native-folder';

interface SonoraDesktopBridge {
  getSystemVolume(): Promise<number | null>;
  setSystemVolume(volume: number): Promise<boolean>;
  onVolumeChanged(handler: (volume: number) => void): () => void;
  pickFolder?(): Promise<NativeFolderResult>;
  restoreFolders?(): Promise<NativeFolderResult>;
  clearFolders?(): Promise<{ ok: boolean }>;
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
