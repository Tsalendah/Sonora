'use client';

import { useState } from 'react';
import {
  FolderOpen,
  FileAudio,
  Library,
  User,
  Disc3,
  Heart,
  Clock,
  ListMusic,
  Plus,
  Trash2,
  Download,
  Upload,
  X,
  RefreshCw,
  ArrowUpCircle,
  Languages,
  Filter,
  Settings,
} from 'lucide-react';
import { getCopy } from '@/lib/i18n';
import type { DesktopPrefs } from '@/lib/desktop-volume';
import type { AppUpdateInfo } from '@/lib/native-folder';
import type { Language, NavView, Playlist } from '@/lib/types';
import { cn } from '@/lib/utils';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  totalTracks: number;
  artistCount: number;
  albumCount: number;
  favoriteCount: number;
  recentCount: number;
  playlists: Playlist[];
  libraryLabel?: string | null;
  minImportDuration: number;
  onMinImportDurationChange: (sec: number) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
  onRescanFolders?: () => void;
  importing?: boolean;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onExportPlaylist: (playlist: Playlist) => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onClearLibrary: () => void;
  appVersion?: string | null;
  checkingUpdate?: boolean;
  availableUpdate?: AppUpdateInfo | null;
  updateProgress?: number | null;
  downloadingUpdate?: boolean;
  onCheckForUpdate?: () => void;
  onDownloadUpdate?: () => void;
  language: Language;
  onLanguageChange: (lang: Language) => void;
  desktopPrefs?: DesktopPrefs | null;
  onDesktopPrefsChange?: (patch: Partial<DesktopPrefs>) => void;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  totalTracks,
  artistCount,
  albumCount,
  favoriteCount,
  recentCount,
  playlists,
  libraryLabel,
  minImportDuration,
  onMinImportDurationChange,
  onImportFiles,
  onImportFolder,
  onRescanFolders,
  importing,
  onCreatePlaylist,
  onDeletePlaylist,
  onExportPlaylist,
  onExportBackup,
  onImportBackup,
  onClearLibrary,
  appVersion,
  checkingUpdate,
  availableUpdate,
  updateProgress,
  downloadingUpdate,
  onCheckForUpdate,
  onDownloadUpdate,
  language,
  onLanguageChange,
  desktopPrefs,
  onDesktopPrefsChange,
  settingsOpen,
  onSettingsOpenChange,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const t = getCopy(language);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName('');
    setCreating(false);
  };

  const navItems: Array<{ id: NavView; label: string; count: number; icon: typeof Library }> = [
    { id: 'all', label: libraryLabel || t.allTracks, count: totalTracks, icon: Library },
    { id: 'artists', label: t.artists, count: artistCount, icon: User },
    { id: 'albums', label: t.albums, count: albumCount, icon: Disc3 },
    { id: 'favorites', label: t.favorites, count: favoriteCount, icon: Heart },
    { id: 'recent', label: t.recent, count: recentCount, icon: Clock },
    { id: 'playlists', label: t.playlists, count: playlists.length, icon: ListMusic },
  ];

  const handlePick = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const content = (
    <div className="flex h-full flex-col bg-[#141412] border-r border-[rgba(243,239,230,0.08)] select-none">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="min-w-0">
          <span className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight text-[#f3efe6] block leading-none">
            Sonora
          </span>
          <span className="text-[11px] text-[#9e978c] block mt-1">{t.localAudio}</span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className={cn('px-4 grid grid-cols-2 gap-2', onRescanFolders ? 'pb-2' : 'pb-5')}>
        <button
          type="button"
          onClick={() => {
            onImportFolder();
            onCloseMobile();
          }}
          className="flex items-center justify-center gap-1.5 min-h-[44px] lg:min-h-[36px] px-3 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141412]"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.folder}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onImportFiles();
            onCloseMobile();
          }}
          className="flex items-center justify-center gap-1.5 min-h-[44px] lg:min-h-[36px] px-3 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-[#f3efe6] text-xs font-medium hover:bg-[#24231f] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
        >
          <FileAudio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.files}</span>
        </button>
      </div>
      {onRescanFolders && (
        <div className="px-4 pb-4">
          <button
            type="button"
            disabled={importing}
            onClick={() => {
              onRescanFolders();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-1.5 min-h-[44px] lg:min-h-[32px] px-3 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.1)] text-xs text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{importing ? t.scanning : t.rescanFolder}</span>
          </button>
        </div>
      )}

      <nav aria-label="Library navigation" className="px-3 space-y-0.5">
        <p className="px-3 pb-1 text-[11px] font-medium text-[#9e978c]">{t.library}</p>
        {navItems.map(({ id, label, count, icon: Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => handlePick(id)}
              className={cn(
                'w-full flex items-center justify-between gap-2 min-h-[44px] lg:min-h-[38px] px-3 rounded-md border-l-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                active
                  ? 'border-[#d98a44] bg-[#1d1c19] text-[#f3efe6] font-medium'
                  : 'border-transparent text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1a1916]'
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              {count > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#9e978c]">{count}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mx-4 my-4 h-px bg-[rgba(243,239,230,0.08)]" />

      <div className="flex-1 min-h-0 flex flex-col px-3">
        <div className="flex items-center justify-between px-2 mb-2">
          <span className="text-[11px] font-medium text-[#9e978c]">{t.yourPlaylists}</span>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            aria-label="Create new playlist"
            aria-expanded={creating}
            className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:p-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {creating && (
          <form onSubmit={handleSubmit} className="px-1 mb-2">
            <label htmlFor="sidebar-playlist-name" className="sr-only">
              Playlist name
            </label>
            <input
              id="sidebar-playlist-name"
              autoFocus
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCreating(false);
                  setNewName('');
                }
              }}
              placeholder={t.playlistNamePlaceholder}
              maxLength={48}
              className="w-full h-9 lg:h-8 px-2.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.16)] text-xs text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60"
            />
          </form>
        )}

        <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
          {playlists.length === 0 ? (
            <p className="px-2 py-3 text-xs text-[#9e978c] leading-relaxed">
              {t.noPlaylistsHint}
            </p>
          ) : (
            playlists.map((pl) => {
              const viewKey: NavView = `playlist:${pl.id}`;
              const active = activeView === viewKey;
              return (
                <div
                  key={pl.id}
                  className={cn(
                    'group flex items-center gap-0.5 rounded-md border-l-2 transition-colors',
                    active
                      ? 'border-[#d98a44] bg-[#1d1c19]'
                      : 'border-transparent hover:bg-[#1a1916]'
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handlePick(viewKey)}
                    className={cn(
                      'flex-1 min-w-0 flex items-center justify-between gap-2 min-h-[44px] lg:min-h-[34px] px-2.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-md',
                      active ? 'text-[#f3efe6] font-medium' : 'text-[#b8b1a6] group-hover:text-[#f3efe6]'
                    )}
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-[#9e978c] shrink-0">
                      {pl.trackKeys.length}
                    </span>
                  </button>
                  <div className="flex items-center pr-1 shrink-0 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => onExportPlaylist(pl)}
                      title="Export .m3u8"
                      aria-label={`Export ${pl.name} as M3U8`}
                      className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:p-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <Download className="h-3.5 w-3.5 lg:h-3 lg:w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePlaylist(pl.id)}
                      title="Delete playlist"
                      aria-label={`Delete ${pl.name}`}
                      className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:p-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-rose-300 hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <Trash2 className="h-3.5 w-3.5 lg:h-3 lg:w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="p-3 border-t border-[rgba(243,239,230,0.08)] space-y-1.5">
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onSettingsOpenChange(true);
          }}
          className="w-full flex items-center justify-between gap-2 min-h-[44px] lg:min-h-[36px] px-3 rounded-md text-xs text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t.settings}</span>
          </span>
          {appVersion && (
            <span className="font-mono text-[11px] tabular-nums text-[#9e978c] shrink-0">
              v{appVersion}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 xl:w-64 shrink-0 h-full">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Library navigation">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[84vw] h-full shadow-2xl">{content}</aside>
        </div>
      )}

      {settingsOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-4"
          onClick={() => onSettingsOpenChange(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sonora-settings-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-xl bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Settings className="h-4 w-4 text-[#b8b1a6] shrink-0" aria-hidden="true" />
                <h2 id="sonora-settings-title" className="text-sm font-semibold text-[#f3efe6] truncate">
                  {t.settings}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onSettingsOpenChange(false)}
                aria-label={t.close}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 divide-y divide-[rgba(243,239,230,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-xs text-[#f3efe6] min-w-0">
                  <Languages className="h-4 w-4 text-[#9e978c] shrink-0" aria-hidden="true" />
                  <span>{t.languageLabel}</span>
                </span>
                <div
                  role="group"
                  aria-label={t.languageLabel}
                  className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.1)] shrink-0"
                >
                  {(['id', 'en'] as const).map((code) => {
                    const active = language === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onLanguageChange(code)}
                        className={cn(
                          'min-h-[36px] sm:min-h-[30px] px-3 rounded-sm font-mono text-xs uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'bg-[#f3efe6] text-[#0e0e0d] font-medium'
                            : 'text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 space-y-2">
                <div className="flex items-center gap-2 text-xs text-[#f3efe6]">
                  <Filter className="h-4 w-4 text-[#9e978c] shrink-0" aria-hidden="true" />
                  <span>{t.skipShortAudio}</span>
                </div>
                <p className="text-[11px] text-[#9e978c] leading-relaxed">{t.skipShortHint}</p>
                <div
                  role="group"
                  aria-label={t.skipShortAudio}
                  className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.1)]"
                >
                  {([0, 15, 30] as const).map((sec) => {
                    const active = minImportDuration === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onMinImportDurationChange(sec)}
                        className={cn(
                          'min-h-[38px] sm:min-h-[32px] px-2 rounded-sm font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'bg-[#f3efe6] text-[#0e0e0d] font-medium'
                            : 'text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                      >
                        {sec === 0 ? t.skipShortOff : `${sec}s+`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 space-y-2">
                <p className="text-xs text-[#f3efe6]">{t.backupRestoreLabel}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onExportBackup();
                      onSettingsOpenChange(false);
                    }}
                    className="flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.12)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.backupData}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onImportBackup();
                      onSettingsOpenChange(false);
                    }}
                    className="flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.12)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.restoreData}</span>
                  </button>
                </div>
              </div>

              {desktopPrefs && onDesktopPrefsChange && (
                <div className="pt-4 space-y-3">
                  <p className="text-xs font-medium text-[#f3efe6]">{t.desktopSettingsLabel}</p>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#f3efe6]">{t.systemVolumeSync}</p>
                      <p className="text-[11px] text-[#9e978c] leading-relaxed mt-0.5">
                        {t.systemVolumeSyncHint}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={desktopPrefs.systemVolumeSync}
                      onClick={() =>
                        onDesktopPrefsChange({ systemVolumeSync: !desktopPrefs.systemVolumeSync })
                      }
                      className={cn(
                        'min-h-[32px] px-2.5 rounded-md border font-mono text-[11px] shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                        desktopPrefs.systemVolumeSync
                          ? 'bg-[#f3efe6] text-[#0e0e0d] border-[#f3efe6] font-medium'
                          : 'bg-[#141412] border-[rgba(243,239,230,0.12)] text-[#b8b1a6] hover:text-[#f3efe6]'
                      )}
                    >
                      {desktopPrefs.systemVolumeSync ? t.stateOn : t.stateOff}
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#f3efe6]">{t.minimizeToTray}</p>
                      <p className="text-[11px] text-[#9e978c] leading-relaxed mt-0.5">
                        {t.minimizeToTrayHint}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={desktopPrefs.minimizeToTray}
                      onClick={() =>
                        onDesktopPrefsChange({ minimizeToTray: !desktopPrefs.minimizeToTray })
                      }
                      className={cn(
                        'min-h-[32px] px-2.5 rounded-md border font-mono text-[11px] shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                        desktopPrefs.minimizeToTray
                          ? 'bg-[#f3efe6] text-[#0e0e0d] border-[#f3efe6] font-medium'
                          : 'bg-[#141412] border-[rgba(243,239,230,0.12)] text-[#b8b1a6] hover:text-[#f3efe6]'
                      )}
                    >
                      {desktopPrefs.minimizeToTray ? t.stateOn : t.stateOff}
                    </button>
                  </div>
                </div>
              )}

              {onCheckForUpdate && (
                <div className="pt-4 space-y-2">
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={onCheckForUpdate}
                    className="w-full flex items-center justify-between gap-2 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.12)] text-xs text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <ArrowUpCircle className="h-3.5 w-3.5 text-[#9e978c] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {checkingUpdate ? t.checkingUpdate : t.checkForUpdate}
                      </span>
                    </span>
                    {appVersion && (
                      <span className="font-mono text-[11px] tabular-nums text-[#9e978c] shrink-0">
                        v{appVersion}
                      </span>
                    )}
                  </button>

                  {availableUpdate?.hasUpdate && onDownloadUpdate && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-[#9e978c] leading-relaxed">
                        {t.updateAvailable(availableUpdate.latestVersion)}
                      </p>
                      {downloadingUpdate && updateProgress !== null && (
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full bg-[rgba(243,239,230,0.12)]"
                          role="progressbar"
                          aria-valuenow={updateProgress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="h-full rounded-full bg-[#f3efe6] transition-[width] duration-200"
                            style={{ width: `${updateProgress}%` }}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={onDownloadUpdate}
                        disabled={downloadingUpdate}
                        className="w-full flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {downloadingUpdate
                            ? typeof updateProgress === 'number' && updateProgress > 0
                              ? `${updateProgress}%`
                              : '...'
                            : availableUpdate.apkName?.toLowerCase().endsWith('.exe')
                              ? t.downloadExe
                              : t.downloadApk}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {totalTracks > 0 && (
                <div className="pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      onSettingsOpenChange(false);
                      onClearLibrary();
                    }}
                    className="w-full flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] px-3 rounded-md border border-rose-400/25 text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.clearLibrary}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
