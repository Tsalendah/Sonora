import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeTrackItem {
  fileName: string;
  size: number;
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  bitrate?: number;
  sampleRate?: number;
  coverUrl?: string;
  folderCoverUrl?: string;
}

export interface NativeLyricItem {
  name: string;
  text: string;
}

export interface NativeMetadataUpdate {
  fileName: string;
  size: number;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  bitrate?: number;
  sampleRate?: number;
  coverUrl?: string;
  folderCoverUrl?: string;
}

export interface NativeFolderResult {
  cancelled: boolean;
  tracks: NativeTrackItem[];
  lyrics: NativeLyricItem[];
  folderNames?: string[];
  error?: string;
}

export interface NativeAppInfo {
  versionName: string;
  versionCode: number;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  apkName?: string;
  downloadUrl: string;
  releaseUrl: string;
}

export interface UpdateDownloadResult {
  path: string;
  fileName: string;
  size: number;
  installPrompted?: boolean;
  installError?: string;
}

export interface UpdateDownloadProgress {
  downloadId: string;
  progress: number;
  downloaded: number;
  total: number;
}

export type NativePlaybackAction = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek';

interface SonoraFolderPlugin {
  pickFolder(): Promise<NativeFolderResult>;
  restoreSavedFolders(): Promise<NativeFolderResult>;
  clearSavedFolders(): Promise<{ ok: boolean }>;
  deleteTrack(options: { url: string }): Promise<{ ok: boolean; error?: string }>;
  consumePendingOpenAudio(): Promise<{ found: boolean; track?: NativeTrackItem }>;
  setPlaybackState(options: {
    isPlaying: boolean;
    hasTrack?: boolean;
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;
    position?: number;
    coverUrl?: string;
  }): Promise<void>;
  getAppInfo(): Promise<NativeAppInfo>;
  checkForUpdate(): Promise<AppUpdateInfo>;
  openExternalUrl(options: { url: string }): Promise<{ ok: boolean }>;
  downloadAndInstallUpdate(options: { url: string; fileName: string }): Promise<UpdateDownloadResult>;
  minimizeApp(): Promise<void>;
  getSystemVolume(): Promise<{ volume: number }>;
  setSystemVolume(options: { volume: number }): Promise<void>;
  addListener(
    eventName: 'volumeChanged',
    listenerFunc: (data: { volume: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (data: UpdateDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'updateDownloadComplete',
    listenerFunc: (data: { path: string; fileName: string; size: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'playbackAction',
    listenerFunc: (data: { action: NativePlaybackAction; positionMs?: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'backButton',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'metadataBatch',
    listenerFunc: (data: { updates: NativeMetadataUpdate[] }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'folderImported',
    listenerFunc: (data: NativeFolderResult) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'openAudioTrack',
    listenerFunc: (data: { track: NativeTrackItem }) => void
  ): Promise<PluginListenerHandle>;
}

const SonoraFolder = registerPlugin<SonoraFolderPlugin>('SonoraFolder');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function pickNativeFolder(): Promise<NativeFolderResult> {
  return SonoraFolder.pickFolder();
}

export function restoreNativeFolders(): Promise<NativeFolderResult> {
  return SonoraFolder.restoreSavedFolders();
}

export function clearNativeFolders(): Promise<{ ok: boolean }> {
  return SonoraFolder.clearSavedFolders();
}

export function deleteNativeTrack(url: string): Promise<{ ok: boolean; error?: string }> {
  return SonoraFolder.deleteTrack({ url });
}

export function consumePendingOpenAudio(): Promise<{ found: boolean; track?: NativeTrackItem }> {
  return SonoraFolder.consumePendingOpenAudio();
}

export async function onNativeOpenAudioTrack(
  listener: (track: NativeTrackItem) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('openAudioTrack', (data) => {
    if (data?.track) listener(data.track);
  });
  return () => {
    void handle.remove();
  };
}

export function setNativePlaybackState(options: {
  isPlaying: boolean;
  hasTrack?: boolean;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  position?: number;
  coverUrl?: string;
}): Promise<void> {
  return SonoraFolder.setPlaybackState(options);
}

export function getNativeAppInfo(): Promise<NativeAppInfo> {
  return SonoraFolder.getAppInfo();
}

export function checkNativeAppUpdate(): Promise<AppUpdateInfo> {
  return SonoraFolder.checkForUpdate();
}

export function openNativeExternalUrl(url: string): Promise<{ ok: boolean }> {
  return SonoraFolder.openExternalUrl({ url });
}

export function downloadAndInstallNativeUpdate(
  url: string,
  fileName: string
): Promise<UpdateDownloadResult> {
  return SonoraFolder.downloadAndInstallUpdate({ url, fileName });
}

export async function onUpdateDownloadProgress(
  handler: (progress: UpdateDownloadProgress) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('updateDownloadProgress', (data) => {
    if (data && typeof data.progress === 'number') {
      handler(data);
    }
  });
  return () => {
    void handle.remove();
  };
}

export async function onUpdateDownloadComplete(
  handler: (data: { path: string; fileName: string; size: number }) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('updateDownloadComplete', (data) => {
    if (data && data.path) handler(data);
  });
  return () => {
    void handle.remove();
  };
}

export function getNativeSystemVolume(): Promise<{ volume: number }> {
  return SonoraFolder.getSystemVolume();
}

export function setNativeSystemVolume(volume: number): Promise<void> {
  const clamped = Math.max(0, Math.min(1, volume));
  return SonoraFolder.setSystemVolume({ volume: clamped });
}

export function minimizeNativeApp(): Promise<void> {
  return SonoraFolder.minimizeApp();
}

export async function onNativeVolumeChanged(
  handler: (volume: number) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('volumeChanged', (data) => {
    if (data && typeof data.volume === 'number') {
      handler(data.volume);
    }
  });
  return () => {
    void handle.remove();
  };
}

export async function onNativeBackButton(handler: () => void): Promise<() => void> {
  const handle = await SonoraFolder.addListener('backButton', () => {
    handler();
  });
  return () => {
    void handle.remove();
  };
}

export async function onNativePlaybackAction(
  handler: (action: NativePlaybackAction, positionMs?: number) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('playbackAction', (data) => {
    if (data?.action) handler(data.action, data.positionMs);
  });
  return () => {
    void handle.remove();
  };
}

export async function onNativeMetadataBatch(
  handler: (updates: NativeMetadataUpdate[]) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('metadataBatch', (data) => {
    if (Array.isArray(data?.updates) && data.updates.length > 0) {
      handler(data.updates);
    }
  });
  return () => {
    void handle.remove();
  };
}

export async function onNativeFolderImported(
  handler: (result: NativeFolderResult) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('folderImported', (data) => {
    if (data && Array.isArray(data.tracks) && Array.isArray(data.lyrics)) {
      handler(data);
    }
  });
  return () => {
    void handle.remove();
  };
}
