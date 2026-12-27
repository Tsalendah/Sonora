import type { Language, SortField } from './types';

export interface Copy {
  // Sidebar
  localAudio: string;
  folder: string;
  files: string;
  rescanFolder: string;
  scanning: string;
  library: string;
  allTracks: string;
  favorites: string;
  recent: string;
  playlists: string;
  yourPlaylists: string;
  playlistNamePlaceholder: string;
  noPlaylistsHint: string;
  languageLabel: string;
  checkForUpdate: string;
  checkingUpdate: string;
  updateAvailable: (version: string) => string;
  downloadApk: string;
  clearLibrary: string;

  // Header, search & sort
  menu: string;
  exportM3u8: string;
  searchPlaceholder: string;
  all: string;
  tracksCount: (n: number) => string;
  playlistsCount: (n: number) => string;
  sortPrefix: string;
  sortBy: string;
  sortFields: Record<SortField, { label: string; shortLabel: string }>;
  ascending: string;
  descending: string;
  shortest: string;
  longest: string;
  oldest: string;
  newest: string;

  // Library, playlists & rows
  emptyTitle: string;
  emptyNoMatch: string;
  emptyDesc: string;
  emptyNoMatchDesc: string;
  importFolder: string;
  importFiles: string;
  newPlaylistPlaceholder: string;
  createPlaylist: string;
  noPlaylistsYet: string;
  noPlaylistsDesc: string;
  saved: string;
  loaded: string;
  play: string;
  showMore: (n: number) => string;
  colTitle: string;
  colArtist: string;
  colAlbum: string;
  colFormat: string;
  colTime: string;
  colActions: string;
  syncedLyricsTag: string;
  playNext: string;
  addToQueue: string;
  addToPlaylist: string;
  createFavoritesMix: string;
  dropTitle: string;
  dropDesc: string;
  skipNext: string;
  dismiss: string;

  // Sleep timer
  sleepTimer: string;
  sleepOff: string;
  sleepMinutes: (m: number) => string;
  sleepEndOfTrack: string;
  sleepEndShort: string;
  timer: string;

  // Player & Now Playing
  nothingPlaying: string;
  importLocalAudio: string;
  nowPlaying: string;

  // Right panel & visualizer
  lyrics: string;
  equalizer: string;
  queue: string;
  noTrackSelected: string;
  loadOrSearchHint: string;
  online: string;
  searching: string;
  plainLyricsLabel: string;
  noLyricsLoaded: string;
  noLyricsDesc: string;
  searchOnline: string;
  loadLrc: string;
  tenBandEq: string;
  reset: string;
  active: string;
  bypassed: string;
  preamp: string;
  eqAutoSaveHint: string;
  upNext: string;
  playing: string;
  paused: string;
  noOtherQueued: string;
  queueEmpty: string;
  audioSpectrum: string;
  bars: string;
  wave: string;
}

const EN: Copy = {
  localAudio: 'Local Audio',
  folder: 'Folder',
  files: 'Files',
  rescanFolder: 'Rescan Folder',
  scanning: 'Scanning...',
  library: 'Library',
  allTracks: 'All Tracks',
  favorites: 'Favorites',
  recent: 'Recently Played',
  playlists: 'Playlists',
  yourPlaylists: 'Your Playlists',
  playlistNamePlaceholder: 'Playlist name...',
  noPlaylistsHint: 'No playlists yet. Use + to group tracks and export .m3u8 files.',
  languageLabel: 'Language',
  checkForUpdate: 'Check for Update',
  checkingUpdate: 'Checking...',
  updateAvailable: (v) => `Update v${v} available`,
  downloadApk: 'Download APK',
  clearLibrary: 'Clear Library',

  menu: 'Menu',
  exportM3u8: 'Export .m3u8',
  searchPlaceholder: 'Search title, artist, album, or format...',
  all: 'All',
  tracksCount: (n) => `${n} ${n === 1 ? 'track' : 'tracks'}`,
  playlistsCount: (n) => `${n} ${n === 1 ? 'playlist' : 'playlists'}`,
  sortPrefix: 'Sort',
  sortBy: 'Sort by',
  sortFields: {
    title: { label: 'Title', shortLabel: 'Title' },
    artist: { label: 'Artist', shortLabel: 'Artist' },
    album: { label: 'Album', shortLabel: 'Album' },
    fileName: { label: 'File Name', shortLabel: 'File' },
    duration: { label: 'Duration', shortLabel: 'Time' },
    format: { label: 'Format', shortLabel: 'Format' },
    addedAt: { label: 'Date Added', shortLabel: 'Added' },
  },
  ascending: 'Ascending',
  descending: 'Descending',
  shortest: 'Shortest',
  longest: 'Longest',
  oldest: 'Oldest',
  newest: 'Newest',

  emptyTitle: 'Drop your music library here',
  emptyNoMatch: 'No matching tracks',
  emptyDesc:
    'Plays FLAC, MP3, WAV, M4A, and OGG directly in your browser. Folders with matching .lrc files pair automatically.',
  emptyNoMatchDesc: 'Adjust your search query or format filter to see more tracks.',
  importFolder: 'Import Folder',
  importFiles: 'Import Files',
  newPlaylistPlaceholder: 'New playlist name...',
  createPlaylist: 'Create Playlist',
  noPlaylistsYet: 'No playlists created yet',
  noPlaylistsDesc:
    'Create a playlist above, add local tracks from the table, and export standard .m3u8 files.',
  saved: 'saved',
  loaded: 'loaded',
  play: 'Play',
  showMore: (n) => `Show more (${n} remaining)`,
  colTitle: 'Title',
  colArtist: 'Artist',
  colAlbum: 'Album',
  colFormat: 'Format',
  colTime: 'Time',
  colActions: 'Actions',
  syncedLyricsTag: 'Synced lyrics',
  playNext: 'Play Next',
  addToQueue: 'Add to Queue',
  addToPlaylist: 'Add to playlist',
  createFavoritesMix: '+ Create "Favorites Mix"',
  dropTitle: 'Drop audio files or folders',
  dropDesc: 'FLAC, MP3, WAV, M4A, OGG and matching .lrc lyrics',
  skipNext: 'Skip Next',
  dismiss: 'Dismiss',

  sleepTimer: 'Sleep Timer',
  sleepOff: 'Off',
  sleepMinutes: (m) => `${m} minutes`,
  sleepEndOfTrack: 'End of track',
  sleepEndShort: 'End',
  timer: 'Timer',

  nothingPlaying: 'Nothing playing',
  importLocalAudio: 'Import local audio',
  nowPlaying: 'Now Playing',

  lyrics: 'Lyrics',
  equalizer: 'Equalizer',
  queue: 'Queue',
  noTrackSelected: 'No Track Selected',
  loadOrSearchHint: 'Load .lrc or search online',
  online: 'Online',
  searching: 'Searching...',
  plainLyricsLabel: 'Plain lyrics (unsynced)',
  noLyricsLoaded: 'No lyrics loaded',
  noLyricsDesc: 'Search online via LRCLIB or load a local .lrc file for synced lyrics.',
  searchOnline: 'Search Online',
  loadLrc: 'Load .LRC',
  tenBandEq: '10-Band EQ',
  reset: 'Reset',
  active: 'Active',
  bypassed: 'Bypassed',
  preamp: 'Preamp',
  eqAutoSaveHint: 'Adjusting any band saves automatically to Custom in your browser.',
  upNext: 'Up Next',
  playing: 'Playing',
  paused: 'Paused',
  noOtherQueued: 'No other tracks queued.',
  queueEmpty: 'Queue is empty. Import or play a track to build your listening queue.',
  audioSpectrum: 'Audio Spectrum',
  bars: 'Bars',
  wave: 'Wave',
};

const ID: Copy = {
  localAudio: 'Audio Lokal',
  folder: 'Folder',
  files: 'File',
  rescanFolder: 'Pindai Ulang',
  scanning: 'Memindai...',
  library: 'Perpustakaan',
  allTracks: 'Semua Lagu',
  favorites: 'Favorit',
  recent: 'Baru Diputar',
  playlists: 'Playlist',
  yourPlaylists: 'Playlist Kamu',
  playlistNamePlaceholder: 'Nama playlist...',
  noPlaylistsHint: 'Belum ada playlist. Tekan + untuk membuat playlist dan ekspor .m3u8.',
  languageLabel: 'Bahasa',
  checkForUpdate: 'Check for Update',
  checkingUpdate: 'Memeriksa...',
  updateAvailable: (v) => `Update v${v} tersedia`,
  downloadApk: 'Unduh APK',
  clearLibrary: 'Hapus Pustaka',

  menu: 'Menu',
  exportM3u8: 'Ekspor .m3u8',
  searchPlaceholder: 'Cari judul, artis, album, atau format...',
  all: 'Semua',
  tracksCount: (n) => `${n} lagu`,
  playlistsCount: (n) => `${n} playlist`,
  sortPrefix: 'Urutkan',
  sortBy: 'Urutkan berdasarkan',
  sortFields: {
    title: { label: 'Judul', shortLabel: 'Judul' },
    artist: { label: 'Artis', shortLabel: 'Artis' },
    album: { label: 'Album', shortLabel: 'Album' },
    fileName: { label: 'Nama File', shortLabel: 'File' },
    duration: { label: 'Durasi', shortLabel: 'Durasi' },
    format: { label: 'Format', shortLabel: 'Format' },
    addedAt: { label: 'Tanggal Ditambahkan', shortLabel: 'Baru' },
  },
  ascending: 'Naik',
  descending: 'Turun',
  shortest: 'Terpendek',
  longest: 'Terpanjang',
  oldest: 'Terlama',
  newest: 'Terbaru',

  emptyTitle: 'Masukkan koleksi musik kamu',
  emptyNoMatch: 'Tidak ada lagu yang cocok',
  emptyDesc:
    'Memutar FLAC, MP3, WAV, M4A, dan OGG langsung secara lokal. File .lrc yang senama akan dipasangkan otomatis.',
  emptyNoMatchDesc: 'Ubah kata kunci pencarian atau filter format untuk melihat lagu lain.',
  importFolder: 'Impor Folder',
  importFiles: 'Impor File',
  newPlaylistPlaceholder: 'Nama playlist baru...',
  createPlaylist: 'Buat Playlist',
  noPlaylistsYet: 'Belum ada playlist',
  noPlaylistsDesc:
    'Buat playlist di atas, tambahkan lagu dari daftar, lalu ekspor ke format .m3u8.',
  saved: 'disimpan',
  loaded: 'dimuat',
  play: 'Putar',
  showMore: (n) => `Tampilkan lagi (${n} tersisa)`,
  colTitle: 'Judul',
  colArtist: 'Artis',
  colAlbum: 'Album',
  colFormat: 'Format',
  colTime: 'Durasi',
  colActions: 'Aksi',
  syncedLyricsTag: 'Lirik sinkron',
  playNext: 'Putar Berikutnya',
  addToQueue: 'Tambah ke Antrean',
  addToPlaylist: 'Tambah ke playlist',
  createFavoritesMix: '+ Buat "Favorites Mix"',
  dropTitle: 'Lepaskan file atau folder audio',
  dropDesc: 'FLAC, MP3, WAV, M4A, OGG dan lirik .lrc yang sesuai',
  skipNext: 'Lewati',
  dismiss: 'Tutup',

  sleepTimer: 'Timer Tidur',
  sleepOff: 'Mati',
  sleepMinutes: (m) => `${m} menit`,
  sleepEndOfTrack: 'Akhir lagu',
  sleepEndShort: 'Akhir',
  timer: 'Timer',

  nothingPlaying: 'Belum ada lagu',
  importLocalAudio: 'Impor audio lokal',
  nowPlaying: 'Sedang Diputar',

  lyrics: 'Lirik',
  equalizer: 'Equalizer',
  queue: 'Antrean',
  noTrackSelected: 'Belum Ada Lagu',
  loadOrSearchHint: 'Muat .lrc atau cari online',
  online: 'Online',
  searching: 'Mencari...',
  plainLyricsLabel: 'Lirik teks (tanpa sinkron)',
  noLyricsLoaded: 'Belum ada lirik',
  noLyricsDesc: 'Cari lirik online lewat LRCLIB atau muat file .lrc lokal.',
  searchOnline: 'Cari Online',
  loadLrc: 'Muat .LRC',
  tenBandEq: 'EQ 10-Band',
  reset: 'Reset',
  active: 'Aktif',
  bypassed: 'Nonaktif',
  preamp: 'Preamp',
  eqAutoSaveHint: 'Perubahan band otomatis tersimpan ke Custom di perangkat.',
  upNext: 'Berikutnya',
  playing: 'Diputar',
  paused: 'Dijeda',
  noOtherQueued: 'Tidak ada lagu lain di antrean.',
  queueEmpty: 'Antrean kosong. Impor atau putar lagu untuk mengisi antrean.',
  audioSpectrum: 'Spektrum Audio',
  bars: 'Batang',
  wave: 'Gelombang',
};

export function getCopy(language: Language): Copy {
  return language === 'id' ? ID : EN;
}
