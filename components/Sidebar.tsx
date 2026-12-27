'use client';

import { useState } from 'react';
import {
  FolderOpen,
  FileAudio,
  Library,
  Heart,
  Clock,
  ListMusic,
  Plus,
  Trash2,
  Download,
  X,
} from 'lucide-react';
import type { NavView, Playlist } from '@/lib/types';
import { cn } from '@/lib/utils';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  totalTracks: number;
  favoriteCount: number;
  recentCount: number;
  playlists: Playlist[];
  onImportFiles: () => void;
  onImportFolder: () => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onExportPlaylist: (playlist: Playlist) => void;
  onClearLibrary: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  totalTracks,
  favoriteCount,
  recentCount,
  playlists,
  onImportFiles,
  onImportFolder,
  onCreatePlaylist,
  onDeletePlaylist,
  onExportPlaylist,
  onClearLibrary,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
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
    { id: 'all', label: 'All Tracks', count: totalTracks, icon: Library },
    { id: 'favorites', label: 'Favorites', count: favoriteCount, icon: Heart },
    { id: 'recent', label: 'Recently Played', count: recentCount, icon: Clock },
    { id: 'playlists', label: 'Playlists', count: playlists.length, icon: ListMusic },
  ];

  const handlePick = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const content = (
    <div className="flex h-full flex-col bg-zinc-950/90 backdrop-blur-xl border-r border-white/[0.06] select-none">
      {/* Brand header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <span className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight text-zinc-50 whitespace-nowrap shrink-0">
          Sonora
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-2 -mr-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary import actions */}
      <div className="px-4 pb-5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            onImportFolder();
            onCloseMobile();
          }}
          className="flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span>Folder</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onImportFiles();
            onCloseMobile();
          }}
          className="flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-900 border border-white/[0.08] text-zinc-200 text-xs font-medium hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <FileAudio className="h-3.5 w-3.5 shrink-0" />
          <span>Files</span>
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Library navigation" className="px-3 space-y-0.5">
        {navItems.map(({ id, label, count, icon: Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handlePick(id)}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                active
                  ? 'bg-white/[0.08] text-zinc-50 font-medium'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{label}</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-zinc-500">{count}</span>
            </button>
          );
        })}
      </nav>

      <div className="mx-4 my-4 h-px bg-white/[0.06]" />

      {/* Playlists section */}
      <div className="flex-1 min-h-0 flex flex-col px-3">
        <div className="flex items-center justify-between px-2 mb-2">
          <span className="text-xs font-medium text-zinc-500">Your Playlists</span>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            aria-label="Create new playlist"
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {creating && (
          <form onSubmit={handleSubmit} className="px-1 mb-2">
            <input
              autoFocus
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreating(false);
                  setNewName('');
                }
              }}
              placeholder="Playlist name..."
              maxLength={48}
              className="w-full h-8 px-2.5 rounded-lg bg-zinc-900 border border-white/[0.12] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
            />
          </form>
        )}

        <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
          {playlists.length === 0 ? (
            <p className="px-2 py-3 text-xs text-zinc-500 leading-relaxed">
              No playlists yet. Press + to organize tracks and export .m3u8 files.
            </p>
          ) : (
            playlists.map((pl) => {
              const viewKey: NavView = `playlist:${pl.id}`;
              const active = activeView === viewKey;
              return (
                <div
                  key={pl.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg transition-colors',
                    active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => handlePick(viewKey)}
                    className={cn(
                      'flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition-colors',
                      active ? 'text-zinc-50 font-medium' : 'text-zinc-400 group-hover:text-zinc-100'
                    )}
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500 shrink-0 group-hover:hidden">
                      {pl.trackKeys.length}
                    </span>
                  </button>
                  <div className="hidden group-hover:flex items-center pr-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onExportPlaylist(pl)}
                      title="Export .M3U"
                      aria-label={`Export ${pl.name} as M3U8`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePlaylist(pl.id)}
                      title="Delete playlist"
                      aria-label={`Delete ${pl.name}`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-rose-400 hover:bg-white/[0.08]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Footer utility */}
      {totalTracks > 0 && (
        <div className="p-3 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClearLibrary}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.04] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Library</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 xl:w-64 shrink-0 h-full">{content}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[82vw] h-full shadow-2xl">{content}</aside>
        </div>
      )}
    </>
  );
}
