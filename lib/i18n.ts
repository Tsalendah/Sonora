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
  downloadExe: string;
  clearLibrary: string;
  deleteFromLibrary: string;
  deleteFromDevice: string;
  deleteConfirmTitle: string;
  deleteConfirmDesc: (title: string) => string;
  deleteConfirmPermanent: string;
  deleteConfirmHint: string;
  deleteConfirmDesktopTitle: string;
  deleteConfirmDesktopHint: string;
  cancel: string;
  delete: string;
  deletedToast: (title: string) => string;
  deletedDeviceToast: (title: string) => string;
  deleteFailedToast: string;
  deletePermissionToast: string;
  rescanRemovedToast: (n: number) => string;
  libraryUpToDate: string;
  reimportToPlay: string;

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
  locateCurrentTrack: string;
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
  eqProfiles: string;
  saveProfile: string;
  profileNamePlaceholder: string;
  profileSavedToast: (name: string) => string;
  profileDeletedToast: (name: string) => string;
  lyricOffset: string;
  resetOffset: string;
  backupData: string;
  restoreData: string;
  backupExportedToast: string;
  backupRestoredToast: (playlists: number, favorites: number, profiles: number) => string;
  backupInvalidToast: string;
  trackInfo: string;
  trackCover: string;
  removeFromPlaylist: string;
  moreActions: string;
  noCoverArt: string;
  downloadCover: string;
  close: string;
  infoFileName: string;
  infoFileSize: string;
  infoBitrate: string;
  infoSampleRate: string;
  infoLyrics: string;
  infoMediaStatus: string;
  mediaReady: string;
  mediaNeedsReimport: string;
  lyricsSyncedLabel: string;
  lyricsPlainLabel: string;
  lyricsNoneLabel: string;
  searchCoverOnline: string;
  searchingCover: string;
  noCoverFound: string;
  coverSearchFailed: string;
  coverAppliedToast: string;
  selectCoverHint: string;
  audioOutput: string;
  balance: string;
  center: string;
  stereo: string;
  mono: string;
  fadeTransition: string;
  fadeOff: string;
  artists: string;
  albums: string;
  artistsCount: (n: number) => string;
  albumsCount: (n: number) => string;
  noArtistsYet: string;
  noAlbumsYet: string;
  backToArtists: string;
  backToAlbums: string;
  clearQueue: string;
  queueClearedToast: string;
  moveUp: string;
  moveDown: string;
  skipShortAudio: string;
  skipShortOff: string;
  skipShortHint: string;
  settings: string;
  backupRestoreLabel: string;
  importEq: string;
  applyEq: string;
  eqImportPlaceholder: string;
  eqImportedToast: string;
  eqImportInvalidToast: string;
  desktopSettingsLabel: string;
  systemVolumeSync: string;
  systemVolumeSyncHint: string;
  minimizeToTray: string;
  minimizeToTrayHint: string;
  stateOn: string;
  stateOff: string;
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
  noPlaylistsHint: 'No playlists yet',
  languageLabel: 'Language',
  checkForUpdate: 'Cek Pembaruan',
  checkingUpdate: 'Checking...',
  updateAvailable: (v) => `Update v${v} available`,
  downloadApk: 'Download APK',
  downloadExe: 'Download EXE',
  clearLibrary: 'Clear Library',
  deleteFromLibrary: 'Delete from Library',
  deleteFromDevice: 'Delete from Device',
  deleteConfirmTitle: 'Delete this track?',
  deleteConfirmDesc: (title) => `"${title}" will be removed from your Sonora library. The file stays on your device.`,
  deleteConfirmPermanent: 'Delete permanently from device?',
  deleteConfirmHint: 'This cannot be undone.',
  deleteConfirmDesktopTitle: 'Move this file to the Recycle Bin?',
  deleteConfirmDesktopHint: 'The file will be removed from this folder and can be restored from the Recycle Bin.',
  cancel: 'Cancel',
  delete: 'Delete',
  deletedToast: (title) => `Removed "${title}" from library`,
  deletedDeviceToast: (title) => `Deleted "${title}" from device`,
  deleteFailedToast: 'Could not delete the file',
  deletePermissionToast: 'Re-select this folder once to grant delete permission',
  rescanRemovedToast: (n) => `Removed ${n} missing ${n === 1 ? 'track' : 'tracks'}`,
  libraryUpToDate: 'Library is up to date',
  reimportToPlay: 'Re-import this folder to play this track',

  menu: 'Menu',
  exportM3u8: 'Export .m3u8',
  searchPlaceholder: 'Search tracks...',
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
  locateCurrentTrack: 'Jump to current track in library',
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
  eqProfiles: 'Profiles',
  saveProfile: 'Save',
  profileNamePlaceholder: 'Profile name (e.g. Zero 2)...',
  profileSavedToast: (name) => `Saved EQ profile "${name}"`,
  profileDeletedToast: (name) => `Deleted EQ profile "${name}"`,
  lyricOffset: 'Offset',
  resetOffset: 'Reset offset',
  backupData: 'Backup',
  restoreData: 'Restore',
  backupExportedToast: 'Backup JSON downloaded',
  backupRestoredToast: (p, f, e) => `Restored: ${p} playlists, ${f} favorites, ${e} EQ profiles`,
  backupInvalidToast: 'Invalid backup file',
  trackInfo: 'Info',
  trackCover: 'Cover',
  removeFromPlaylist: 'Remove from playlist',
  moreActions: 'More actions',
  noCoverArt: 'No cover art embedded',
  downloadCover: 'Download Cover',
  close: 'Close',
  infoFileName: 'File name',
  infoFileSize: 'File size',
  infoBitrate: 'Bitrate',
  infoSampleRate: 'Sample rate',
  infoLyrics: 'Lyrics',
  infoMediaStatus: 'Status',
  mediaReady: 'Ready to play',
  mediaNeedsReimport: 'Needs re-import',
  lyricsSyncedLabel: 'Synced',
  lyricsPlainLabel: 'Plain text',
  lyricsNoneLabel: 'None',
  searchCoverOnline: 'Search Online',
  searchingCover: 'Searching...',
  noCoverFound: 'No matching covers found online',
  coverSearchFailed: 'Could not search covers online',
  coverAppliedToast: 'Cover art updated',
  selectCoverHint: 'Pick a cover below',
  audioOutput: 'Audio Output',
  balance: 'Balance',
  center: 'Center',
  stereo: 'Stereo',
  mono: 'Mono',
  fadeTransition: 'Smooth Fade',
  fadeOff: 'Off',
  artists: 'Artists',
  albums: 'Albums',
  artistsCount: (n) => `${n} ${n === 1 ? 'artist' : 'artists'}`,
  albumsCount: (n) => `${n} ${n === 1 ? 'album' : 'albums'}`,
  noArtistsYet: 'Import tracks to browse by artist.',
  noAlbumsYet: 'Import tracks to browse by album.',
  backToArtists: 'All Artists',
  backToAlbums: 'All Albums',
  clearQueue: 'Clear',
  queueClearedToast: 'Queue cleared',
  moveUp: 'Move up',
  moveDown: 'Move down',
  skipShortAudio: 'Min Import Length',
  skipShortOff: 'All',
  skipShortHint: 'Skip short clips like notifications or voice notes during import.',
  settings: 'Settings',
  backupRestoreLabel: 'Library Data',
  importEq: 'Import EQ',
  applyEq: 'Apply',
  eqImportPlaceholder: 'Paste GraphicEQ: 20 -2.0; 64 1.5; ...',
  eqImportedToast: 'GraphicEQ imported',
  eqImportInvalidToast: 'Invalid GraphicEQ text',
  desktopSettingsLabel: 'Desktop',
  systemVolumeSync: 'Windows Volume Sync',
  systemVolumeSyncHint: 'Turn off to save ~60-100 MB RAM (powershell.exe).',
  minimizeToTray: 'Minimize to Tray',
  minimizeToTrayHint: 'Closing the window keeps playing in the background.',
  stateOn: 'On',
  stateOff: 'Off',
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
  noPlaylistsHint: 'Belum ada playlist',
  languageLabel: 'Bahasa',
  checkForUpdate: 'Cek Pembaruan',
  checkingUpdate: 'Memeriksa...',
  updateAvailable: (v) => `Update v${v} tersedia`,
  downloadApk: 'Unduh APK',
  downloadExe: 'Unduh EXE',
  clearLibrary: 'Hapus Library',
  deleteFromLibrary: 'Hapus dari Library',
  deleteFromDevice: 'Hapus dari Perangkat',
  deleteConfirmTitle: 'Hapus lagu ini?',
  deleteConfirmDesc: (title) => `"${title}" akan dihapus dari library Sonora. File tetap ada di perangkat kamu.`,
  deleteConfirmPermanent: 'Hapus permanen dari perangkat?',
  deleteConfirmHint: 'Tindakan ini tidak bisa dibatalkan.',
  deleteConfirmDesktopTitle: 'Pindahkan file ini ke Recycle Bin?',
  deleteConfirmDesktopHint: 'File akan dihapus dari folder ini dan bisa dikembalikan dari Recycle Bin.',
  cancel: 'Batal',
  delete: 'Hapus',
  deletedToast: (title) => `"${title}" dihapus dari library`,
  deletedDeviceToast: (title) => `"${title}" dihapus dari perangkat`,
  deleteFailedToast: 'Gagal menghapus file',
  deletePermissionToast: 'Pilih ulang folder sekali agar Sonora mendapat izin hapus',
  rescanRemovedToast: (n) => `${n} lagu yang sudah hilang dibersihkan`,
  libraryUpToDate: 'Library sudah terbaru',
  reimportToPlay: 'Impor ulang folder ini untuk memutar lagu',

  menu: 'Menu',
  exportM3u8: 'Ekspor .m3u8',
  searchPlaceholder: 'Cari lagu...',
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
  locateCurrentTrack: 'Ke lagu yang sedang diputar',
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
  eqProfiles: 'Profil EQ',
  saveProfile: 'Simpan',
  profileNamePlaceholder: 'Nama profil (mis. Zero 2)...',
  profileSavedToast: (name) => `Profil EQ "${name}" disimpan`,
  profileDeletedToast: (name) => `Profil EQ "${name}" dihapus`,
  lyricOffset: 'Offset',
  resetOffset: 'Reset offset',
  backupData: 'Backup',
  restoreData: 'Restore',
  backupExportedToast: 'Backup JSON berhasil diunduh',
  backupRestoredToast: (p, f, e) => `Dipulihkan: ${p} playlist, ${f} favorit, ${e} profil EQ`,
  backupInvalidToast: 'File backup tidak valid',
  trackInfo: 'Info',
  trackCover: 'Cover',
  removeFromPlaylist: 'Hapus dari playlist',
  moreActions: 'Opsi lainnya',
  noCoverArt: 'Tidak ada cover art di file ini',
  downloadCover: 'Unduh Cover',
  close: 'Tutup',
  infoFileName: 'Nama file',
  infoFileSize: 'Ukuran file',
  infoBitrate: 'Bitrate',
  infoSampleRate: 'Sample rate',
  infoLyrics: 'Lirik',
  infoMediaStatus: 'Status',
  mediaReady: 'Siap diputar',
  mediaNeedsReimport: 'Perlu impor ulang',
  lyricsSyncedLabel: 'Sinkron',
  lyricsPlainLabel: 'Teks biasa',
  lyricsNoneLabel: 'Tidak ada',
  searchCoverOnline: 'Cari Online',
  searchingCover: 'Mencari...',
  noCoverFound: 'Cover tidak ditemukan secara online',
  coverSearchFailed: 'Gagal mencari cover online',
  coverAppliedToast: 'Cover art diperbarui',
  selectCoverHint: 'Pilih cover di bawah',
  audioOutput: 'Output Audio',
  balance: 'Balance',
  center: 'Tengah',
  stereo: 'Stereo',
  mono: 'Mono',
  fadeTransition: 'Fade Transisi',
  fadeOff: 'Mati',
  artists: 'Artis',
  albums: 'Album',
  artistsCount: (n) => `${n} artis`,
  albumsCount: (n) => `${n} album`,
  noArtistsYet: 'Impor lagu untuk melihat daftar artis.',
  noAlbumsYet: 'Impor lagu untuk melihat daftar album.',
  backToArtists: 'Semua Artis',
  backToAlbums: 'Semua Album',
  clearQueue: 'Bersihkan',
  queueClearedToast: 'Antrean dibersihkan',
  moveUp: 'Naikkan',
  moveDown: 'Turunkan',
  skipShortAudio: 'Durasi Minimum Impor',
  skipShortOff: 'Semua',
  skipShortHint: 'Lewati audio pendek seperti notifikasi atau voice note saat impor.',
  settings: 'Pengaturan',
  backupRestoreLabel: 'Data Library',
  importEq: 'Impor EQ',
  applyEq: 'Terapkan',
  eqImportPlaceholder: 'Tempel GraphicEQ: 20 -2.0; 64 1.5; ...',
  eqImportedToast: 'GraphicEQ berhasil diimpor',
  eqImportInvalidToast: 'Format GraphicEQ tidak valid',
  desktopSettingsLabel: 'Desktop',
  systemVolumeSync: 'Sinkron Volume Windows',
  systemVolumeSyncHint: 'Matikan untuk menghemat ~60-100 MB RAM (powershell.exe).',
  minimizeToTray: 'Sembunyikan ke System Tray',
  minimizeToTrayHint: 'Menutup jendela tetap memutar musik di background.',
  stateOn: 'Aktif',
  stateOff: 'Mati',
};

export function getCopy(language: Language): Copy {
  return language === 'id' ? ID : EN;
}
