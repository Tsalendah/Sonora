interface SonoraDesktopBridge {
  getSystemVolume(): Promise<number | null>;
  setSystemVolume(volume: number): Promise<boolean>;
  onVolumeChanged(handler: (volume: number) => void): () => void;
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
