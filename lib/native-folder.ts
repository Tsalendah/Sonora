import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeTrackItem {
  fileName: string;
  size: number;
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  coverUrl?: string;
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
  coverUrl?: string;
}

export interface NativeFolderResult {
  cancelled: boolean;
  tracks: NativeTrackItem[];
  lyrics: NativeLyricItem[];
  error?: string;
}

export type NativePlaybackAction = 'play' | 'pause' | 'toggle' | 'next' | 'prev';

interface SonoraFolderPlugin {
  pickFolder(): Promise<NativeFolderResult>;
  restoreSavedFolders(): Promise<NativeFolderResult>;
  clearSavedFolders(): Promise<{ ok: boolean }>;
  setPlaybackState(options: {
    isPlaying: boolean;
    hasTrack?: boolean;
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;
    coverUrl?: string;
  }): Promise<void>;
  addListener(
    eventName: 'playbackAction',
    listenerFunc: (data: { action: NativePlaybackAction }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'metadataBatch',
    listenerFunc: (data: { updates: NativeMetadataUpdate[] }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'folderImported',
    listenerFunc: (data: NativeFolderResult) => void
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

export function setNativePlaybackState(options: {
  isPlaying: boolean;
  hasTrack?: boolean;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  coverUrl?: string;
}): Promise<void> {
  return SonoraFolder.setPlaybackState(options);
}

export async function onNativePlaybackAction(
  handler: (action: NativePlaybackAction) => void
): Promise<() => void> {
  const handle = await SonoraFolder.addListener('playbackAction', (data) => {
    if (data?.action) handler(data.action);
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
