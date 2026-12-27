import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sonora: Local Audiophile Music Player',
  description:
    'Modern client-side audiophile local music player supporting FLAC, MP3, WAV, M4A, and OGG with 10-band Web Audio EQ, real-time visualizer, synced .lrc lyrics, and .m3u8 playlists.',
  openGraph: {
    title: 'Sonora: Local Audiophile Music Player',
    description:
      'Play local FLAC, MP3, WAV, M4A, and OGG files directly in your browser with a 10-band equalizer, real-time spectrum visualizer, and synced lyrics.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Sonora: Local Audiophile Music Player',
    description:
      'Play local FLAC, MP3, WAV, M4A, and OGG files directly in your browser with a 10-band equalizer and synced lyrics.',
  },
};

export const viewport: Viewport = {
  themeColor: '#0e0e0d',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body
        suppressHydrationWarning
        className="bg-[#0e0e0d] text-[#f3efe6] font-sans antialiased selection:bg-[#d98a44]/30 selection:text-[#f3efe6] overflow-hidden"
      >
        {children}
      </body>
    </html>
  );
}
