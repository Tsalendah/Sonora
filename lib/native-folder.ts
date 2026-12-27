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

export interface NativeFolderResult {
  cancelled: boolean;
  tracks: NativeTrackItem[];
  lyrics: NativeLyricItem[];
}

export type NativePlaybackAction = 'pause' | 'toggle' | 'next' | 'prev';

interface SonoraFolderPlugin {
  pickFolder(): Promise<NativeFolderResult>;
  restoreSavedFolders(): Promise<NativeFolderResult>;
  clearSavedFolders(): Promise<{ ok: boolean }>;
  setPlaybackState(options: {
    isPlaying: boolean;
    hasTrack?: boolean;
    title?: string;
    artist?: string;
  }): Promise<void>;
  addListener(
    eventName: 'playbackAction',
    listenerFunc: (data: { action: NativePlaybackAction }) => void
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
