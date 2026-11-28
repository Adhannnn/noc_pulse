// frontend/src/components/FileExplorerView.tsx
'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  Folder,
  FolderOpen,
  FileText,
  FileCode,
  FileArchive,
  File as FileIcon,
  Download,
  Eye,
  ArrowUp,
  ChevronRight,
  RefreshCw,
  Search,
  Lock,
  ShieldAlert,
  ShieldCheck,
  HardDrive,
  Copy,
  Check,
  X,
  AlertTriangle,
  FolderTree,
} from 'lucide-react';

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  mode: string;
  modTime: string;
  isSensitive: boolean;
}

export interface ExploreResponse {
  path: string;
  entries: FileEntry[];
  total: number;
}

export interface FileContentResponse {
  path: string;
  name: string;
  size: number;
  isBinary: boolean;
  content: string;
  modTime: string;
}

interface QuickBookmark {
  label: string;
  path: string;
  description: string;
}

const QUICK_BOOKMARKS: QuickBookmark[] = [
  { label: 'Host Root', path: '/', description: 'Root filesystem mount' },
  { label: 'System Logs', path: '/var/log', description: 'OS & service journal/logs' },
  { label: 'Configurations', path: '/etc', description: 'System configuration files' },
  { label: 'Systemd Units', path: '/etc/systemd/system', description: 'Service unit definitions' },
  { label: 'User Homes', path: '/home', description: 'Host user directories' },
  { label: 'Applications', path: '/opt', description: 'Installed operational packages' },
  { label: 'Temp Space', path: '/tmp', description: 'Volatile scratch workspace' },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val < 10 && i > 0 ? val.toFixed(1) : Math.round(val)} ${units[i] || 'B'}`;
}

function formatDate(iso: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function getFileIcon(entry: FileEntry) {
  if (entry.isDir) {
    return <Folder className="w-4 h-4 text-amber-400 shrink-0" />;
  }
  const ext = entry.name.split('.').pop()?.toLowerCase();
  if (ext && ['log', 'txt', 'conf', 'cfg', 'ini', 'env', 'service'].includes(ext)) {
    return <FileText className="w-4 h-4 text-sky-400 shrink-0" />;
  }
  if (ext && ['json', 'yaml', 'yml', 'toml', 'sh', 'bash', 'py', 'go', 'js', 'ts'].includes(ext)) {
    return <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (ext && ['tar', 'gz', 'zip', 'bz2', 'xz'].includes(ext)) {
    return <FileArchive className="w-4 h-4 text-purple-400 shrink-0" />;
  }
  return <FileIcon className="w-4 h-4 text-slate-400 shrink-0" />;
}

export default function FileExplorerView() {
  const { authFetch, user } = useAuth();
  const toast = useToast();

  const [currentPath, setCurrentPath] = useState<string>('/');
  const [pathInput, setPathInput] = useState<string>('/');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState<string>('');

  // Preview Modal State
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewData, setPreviewData] = useState<FileContentResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // File Download State
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  // Fetch Directory Entries
  const fetchDirectory = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setError(null);
      try {
        const query = encodeURIComponent(targetPath);
        const res = await authFetch(`/api/fs/explore?path=${query}`);
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(data.error || `Failed to read path: ${targetPath}`);
        }

        const resolvedPath: string = data.path || targetPath;
        setCurrentPath(resolvedPath);
        setPathInput(resolvedPath);
        setEntries(Array.isArray(data.entries) ? data.entries : []);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown filesystem read error';
        setError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [authFetch, toast],
  );

  useEffect(() => {
    fetchDirectory(currentPath);
  }, []); // Initial load

  // Navigate to path
  const handleNavigate = (newPath: string) => {
    fetchDirectory(newPath);
  };

  // Up one directory
  const handleNavigateUp = () => {
    if (currentPath === '/' || currentPath === '') return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    const parentPath = '/' + parts.join('/');
    fetchDirectory(parentPath === '' ? '/' : parentPath);
  };

  // Direct Path Submit
  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pathInput.trim()) return;
    fetchDirectory(pathInput.trim());
  };

  // Open Preview Modal
  const handleOpenFile = async (file: FileEntry) => {
    if (file.isDir) {
      handleNavigate(file.path);
      return;
    }
    if (file.isSensitive) {
      toast.error(`Access restricted: ${file.name} is a protected system credential.`);
      return;
    }

    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewData(null);
    setCopied(false);

    try {
      const query = encodeURIComponent(file.path);
      const res = await authFetch(`/api/fs/read?path=${query}`);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || 'Failed to read file preview');
      }

      setPreviewData(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error loading file preview';
      setPreviewError(msg);
    } finally {
      setPreviewLoading(false);
    }
  };

  // Download File via Auth Token Blob
  const handleDownload = async (file: FileEntry | { path: string; name: string }) => {
    setDownloadingPath(file.path);
    try {
      const query = encodeURIComponent(file.path);
      const res = await authFetch(`/api/fs/download?path=${query}`);

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Download failed');
      }

      const blob = await res.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);
      toast.success(`Downloaded ${file.name}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to download file';
      toast.error(msg);
    } finally {
      setDownloadingPath(null);
    }
  };

  // Copy Preview to Clipboard
  const handleCopyContent = () => {
    if (!previewData?.content) return;
    navigator.clipboard.writeText(previewData.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success('Copied file content to clipboard');
  };

  // Breadcrumbs Generator
  const breadcrumbs = useMemo(() => {
    const parts = currentPath.split('/').filter(Boolean);
    const crumbs = [{ label: 'root', path: '/' }];
    let accumulated = '';
    for (const part of parts) {
      accumulated += `/${part}`;
      crumbs.push({ label: part, path: accumulated });
    }
    return crumbs;
  }, [currentPath]);

  // Filtered Entries
  const filteredEntries = useMemo(() => {
    if (!searchFilter.trim()) return entries;
    const term = searchFilter.toLowerCase();
    return entries.filter((e) => e.name.toLowerCase().includes(term));
  }, [entries, searchFilter]);

  // Statistics
  const stats = useMemo(() => {
    let dirs = 0;
    let files = 0;
    let sensitive = 0;
    let totalBytes = 0;
    for (const e of entries) {
      if (e.isDir) {
        dirs++;
      } else {
        files++;
        totalBytes += e.size;
      }
      if (e.isSensitive) sensitive++;
    }
    return { dirs, files, sensitive, totalBytes };
  }, [entries]);

  // Non-Admin Gate
  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-8 text-center space-y-4 max-w-xl mx-auto my-12">
        <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-400">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white tracking-tight">
          Administrative Privileges Required
        </h3>
        <p className="text-xs text-slate-300 leading-relaxed">
          Host filesystem inspection and log exploration is strictly restricted to operators with{' '}
          <span className="font-mono text-rose-400 font-semibold">ADMIN</span> role credentials.
          Please contact your systems administrator if you require host telemetry access.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Security & Status Bar */}
      <div className="bg-[#0D111D] border border-[#1E2640] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <HardDrive className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white">Host Filesystem Mount</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                READ-ONLY (:ro)
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              Debian Host Root mapped to container runtime
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#141B2D] border border-[#1E2640] text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Traversal Guard: <strong className="text-emerald-400">ACTIVE</strong>
          </span>
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#141B2D] border border-[#1E2640] text-slate-300">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            Sensitive Masking: <strong className="text-amber-400">ENFORCED</strong>
          </span>
        </div>
      </div>

      {/* Main Dual-Pane Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Pane: Quick Jump Bookmarks */}
        <div className="lg:col-span-3 bg-[#0D111D] border border-[#1E2640] rounded-xl p-3.5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[#1E2640]">
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <FolderTree className="w-3.5 h-3.5 text-amber-400" />
              Quick Bookmarks
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              {QUICK_BOOKMARKS.length} Targets
            </span>
          </div>

          <div className="space-y-1">
            {QUICK_BOOKMARKS.map((item) => {
              const isActive = currentPath === item.path;
              return (
                <button
                  key={item.path}
                  onClick={() => handleNavigate(item.path)}
                  className={`w-full text-left p-2.5 rounded-lg transition group flex items-start gap-2.5 cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600/20 border border-indigo-500/40 text-white'
                      : 'hover:bg-[#141B2D] text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Folder
                    className={`w-4 h-4 mt-0.5 shrink-0 transition ${
                      isActive ? 'text-indigo-400' : 'text-slate-400 group-hover:text-amber-400'
                    }`}
                  />
                  <div className="overflow-hidden min-w-0">
                    <div className="font-semibold text-xs leading-none flex items-center gap-1.5">
                      <span>{item.label}</span>
                    </div>
                    <span className="block text-[10px] font-mono text-slate-400 truncate mt-0.5">
                      {item.path}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Path Stats */}
          <div className="pt-3 border-t border-[#1E2640] space-y-2 text-[11px] font-mono">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Current Directory Stats
            </span>
            <div className="grid grid-cols-2 gap-2 text-slate-300">
              <div className="bg-[#141B2D] p-2 rounded border border-[#1E2640]/60">
                <span className="text-slate-400 block text-[10px]">DIRECTORIES</span>
                <span className="text-white font-bold">{stats.dirs}</span>
              </div>
              <div className="bg-[#141B2D] p-2 rounded border border-[#1E2640]/60">
                <span className="text-slate-400 block text-[10px]">FILES</span>
                <span className="text-white font-bold">{stats.files}</span>
              </div>
            </div>
            <div className="bg-[#141B2D] p-2 rounded border border-[#1E2640]/60 flex items-center justify-between text-slate-300">
              <span className="text-slate-400 text-[10px]">TOTAL SIZE</span>
              <span className="text-white font-bold">{formatBytes(stats.totalBytes)}</span>
            </div>
          </div>
        </div>

        {/* Right Pane: Filesystem Explorer Table */}
        <div className="lg:col-span-9 bg-[#0D111D] border border-[#1E2640] rounded-xl p-4 space-y-4 min-w-0">
          {/* Navigation Controls Bar */}
          <div className="space-y-3">
            {/* Direct Path Input & Up/Refresh */}
            <form onSubmit={handlePathSubmit} className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleNavigateUp}
                disabled={currentPath === '/' || loading}
                className="p-2 rounded-lg bg-[#141B2D] border border-[#1E2640] text-slate-300 hover:text-white hover:bg-[#1E2640] disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0 cursor-pointer"
                title="Go Up One Directory"
              >
                <ArrowUp className="w-4 h-4" />
              </button>

              <div className="relative flex-1">
                <input
                  type="text"
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  placeholder="/var/log..."
                  className="w-full bg-[#141B2D] border border-[#1E2640] rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition disabled:opacity-50 cursor-pointer shrink-0"
              >
                Go
              </button>

              <button
                type="button"
                onClick={() => fetchDirectory(currentPath)}
                disabled={loading}
                className="p-2 rounded-lg bg-[#141B2D] border border-[#1E2640] text-slate-300 hover:text-white hover:bg-[#1E2640] transition disabled:opacity-50 shrink-0 cursor-pointer"
                title="Refresh Directory"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
              </button>
            </form>

            {/* Breadcrumb Trail & Search Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
              {/* Breadcrumb Trail */}
              <div className="flex items-center gap-1 text-xs font-mono overflow-x-auto py-1 scrollbar-none text-slate-400">
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb.path}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                    <button
                      type="button"
                      onClick={() => handleNavigate(crumb.path)}
                      className={`hover:text-white transition px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                        idx === breadcrumbs.length - 1
                          ? 'text-indigo-400 font-bold bg-indigo-500/10 border border-indigo-500/20'
                          : 'hover:bg-[#141B2D]'
                      }`}
                    >
                      {crumb.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              {/* In-directory Search filter */}
              <div className="relative shrink-0 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter entries..."
                  className="w-full bg-[#141B2D] border border-[#1E2640] rounded-lg pl-8 pr-3 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
                />
              </div>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div className="p-3 rounded-lg bg-rose-950/30 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              <span className="font-mono">{error}</span>
            </div>
          )}

          {/* Filesystem Table */}
          <div className="border border-[#1E2640] rounded-xl overflow-hidden bg-[#0A0D14]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-[#141B2D] border-b border-[#1E2640] text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Size</th>
                    <th className="py-2.5 px-3 hidden md:table-cell">Permissions</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Modified</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2640]/60">
                  {loading && entries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <RefreshCw className="w-5 h-5 animate-spin mx-auto text-indigo-400 mb-2" />
                        <span className="font-mono text-xs">Scanning host directory...</span>
                      </td>
                    </tr>
                  ) : filteredEntries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <FolderOpen className="w-8 h-8 mx-auto text-slate-600 mb-2" />
                        <p className="font-semibold text-slate-300">No items found</p>
                        <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {searchFilter
                            ? `No entries match "${searchFilter}"`
                            : 'This directory is empty'}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredEntries.map((entry) => (
                      <tr
                        key={entry.path}
                        className="hover:bg-[#141B2D]/60 transition group cursor-pointer"
                        onClick={() => (entry.isDir ? handleNavigate(entry.path) : handleOpenFile(entry))}
                      >
                        {/* Name & Icon */}
                        <td className="py-2.5 px-3 max-w-[280px]">
                          <div className="flex items-center gap-2.5 overflow-hidden">
                            {getFileIcon(entry)}
                            <span
                              className={`font-mono text-xs truncate ${
                                entry.isDir
                                  ? 'text-white font-medium group-hover:text-amber-300'
                                  : 'text-slate-200 group-hover:text-indigo-300'
                              }`}
                              title={entry.name}
                            >
                              {entry.name}
                            </span>
                            {entry.isSymlink && (
                              <span className="text-[9px] font-mono bg-purple-500/10 text-purple-400 border border-purple-500/20 px-1 rounded">
                                symlink
                              </span>
                            )}
                            {entry.isSensitive && (
                              <span className="flex items-center gap-1 text-[9px] font-mono bg-rose-500/10 text-rose-400 border border-rose-500/20 px-1.5 py-0.5 rounded">
                                <Lock className="w-2.5 h-2.5" />
                                Restricted
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Size */}
                        <td className="py-2.5 px-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                          {entry.isDir ? '-' : formatBytes(entry.size)}
                        </td>

                        {/* Permissions */}
                        <td className="py-2.5 px-3 font-mono text-slate-400 text-[11px] hidden md:table-cell whitespace-nowrap">
                          {entry.mode}
                        </td>

                        {/* Last Modified */}
                        <td className="py-2.5 px-3 font-mono text-slate-400 text-[11px] hidden sm:table-cell whitespace-nowrap">
                          {formatDate(entry.modTime)}
                        </td>

                        {/* Actions */}
                        <td
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            {entry.isDir ? (
                              <button
                                type="button"
                                onClick={() => handleNavigate(entry.path)}
                                className="px-2 py-1 rounded bg-[#1E2640] hover:bg-indigo-600 hover:text-white text-slate-300 transition text-[11px] font-mono cursor-pointer"
                              >
                                Open
                              </button>
                            ) : entry.isSensitive ? (
                              <span
                                className="px-2 py-1 rounded bg-rose-950/40 text-rose-400 text-[10px] font-mono border border-rose-500/20 cursor-not-allowed"
                                title="Access blocked by security guard"
                              >
                                Blocked
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenFile(entry)}
                                  className="p-1 rounded bg-[#1E2640] hover:bg-indigo-600 hover:text-white text-slate-300 transition cursor-pointer"
                                  title="Preview File"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownload(entry)}
                                  disabled={downloadingPath === entry.path}
                                  className="p-1 rounded bg-[#1E2640] hover:bg-emerald-600 hover:text-white text-slate-300 transition disabled:opacity-50 cursor-pointer"
                                  title="Download File"
                                >
                                  {downloadingPath === entry.path ? (
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* File Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#0D111D] border border-[#1E2640] rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 border-b border-[#1E2640] flex items-center justify-between gap-3 bg-[#141B2D]">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <FileCode className="w-5 h-5 text-indigo-400 shrink-0" />
                <div className="overflow-hidden min-w-0">
                  <h3 className="font-mono text-sm font-bold text-white truncate">
                    {previewData?.name || 'File Preview'}
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400 truncate block">
                    {previewData?.path}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {previewData && !previewData.isBinary && (
                  <button
                    type="button"
                    onClick={handleCopyContent}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1E2640] hover:bg-[#283252] text-xs font-mono text-slate-200 transition cursor-pointer"
                    title="Copy File Content"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400 font-bold">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}

                {previewData && (
                  <button
                    type="button"
                    onClick={() => handleDownload(previewData)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-mono text-white transition cursor-pointer"
                    title="Download File"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E2640] transition cursor-pointer"
                  title="Close Preview (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 flex-1 overflow-y-auto font-mono text-xs bg-[#090C15]">
              {previewLoading ? (
                <div className="py-20 text-center text-slate-400">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-indigo-400 mb-2" />
                  <p>Streaming file content from host runtime...</p>
                </div>
              ) : previewError ? (
                <div className="p-4 rounded-lg bg-rose-950/30 border border-rose-500/40 text-rose-300 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-rose-400">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Preview Unavailable</span>
                  </div>
                  <p>{previewError}</p>
                </div>
              ) : previewData?.isBinary ? (
                <div className="py-16 text-center space-y-4 max-w-md mx-auto">
                  <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                    <FileArchive className="w-6 h-6" />
                  </div>
                  <h4 className="text-white font-bold text-sm">Binary Content Detected</h4>
                  <p className="text-slate-400 text-xs leading-relaxed">
                    This file is a binary format ({formatBytes(previewData.size)}). In-browser preview
                    is omitted to prevent rendering corruption. You can download the raw binary directly.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownload(previewData)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Binary ({formatBytes(previewData.size)})</span>
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <pre className="text-slate-200 whitespace-pre font-mono text-xs leading-relaxed overflow-x-auto p-2 bg-[#06080E] rounded border border-[#1E2640]/80">
                    {previewData?.content || '(Empty file)'}
                  </pre>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            {previewData && (
              <div className="px-4 py-2 bg-[#141B2D] border-t border-[#1E2640] flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>Size: {formatBytes(previewData.size)}</span>
                <span>Last Modified: {formatDate(previewData.modTime)}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
