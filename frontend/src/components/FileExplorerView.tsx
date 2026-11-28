// frontend/src/components/FileExplorerView.tsx
'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  FileText,
  FileCode,
  FileArchive,
  File as FileIcon,
  FilePlus,
  Download,
  Upload,
  Pencil,
  Trash2,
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
  ZoomIn,
  ZoomOut,
  Maximize2,
  Table,
  Image as ImageIcon,
  Code,
  AlignLeft,
} from 'lucide-react';
import ConfirmDeleteModal from '@/components/ConfirmDeleteModal';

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
  contentType?: string;
  content: string;
  modTime: string;
}

interface QuickBookmark {
  label: string;
  path: string;
  description: string;
}

type PreviewFormat = 'image' | 'pdf' | 'markdown' | 'csv' | 'code' | 'text' | 'binary';

const QUICK_BOOKMARKS: QuickBookmark[] = [
  { label: 'User Homes', path: '/home', description: 'Host user directories (Writeable)' },
  { label: 'Applications', path: '/opt', description: 'Installed operational packages (Writeable)' },
  { label: 'Temp Space', path: '/tmp', description: 'Volatile scratch workspace (Writeable)' },
  { label: 'System Logs', path: '/var/log', description: 'OS & service journal/logs (Read-Only)' },
  { label: 'Host Root', path: '/', description: 'Safe zones root overview' },
];

function isWriteableZone(path: string): boolean {
  const clean = path.replace(/\/+$/, '') || '/';
  return (
    clean === '/home' ||
    clean.startsWith('/home/') ||
    clean === '/tmp' ||
    clean.startsWith('/tmp/') ||
    clean === '/opt' ||
    clean.startsWith('/opt/')
  );
}

function isProtectedRoot(path: string): boolean {
  const clean = path.replace(/\/+$/, '') || '/';
  return ['/', '/home', '/tmp', '/opt', '/var', '/var/log'].includes(clean);
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp']);
const CODE_EXTENSIONS = new Set([
  'json',
  'yaml',
  'yml',
  'toml',
  'sh',
  'bash',
  'py',
  'go',
  'js',
  'ts',
  'tsx',
  'jsx',
  'conf',
  'cfg',
  'ini',
  'service',
  'sql',
  'env',
]);

function detectFormat(filename: string, isBinary: boolean): PreviewFormat {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (CODE_EXTENSIONS.has(ext)) return 'code';
  if (isBinary) return 'binary';
  return 'text';
}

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
  if (ext && IMAGE_EXTENSIONS.has(ext)) {
    return <ImageIcon className="w-4 h-4 text-pink-400 shrink-0" />;
  }
  if (ext === 'pdf') {
    return <FileText className="w-4 h-4 text-rose-400 shrink-0" />;
  }
  if (ext === 'csv' || ext === 'tsv') {
    return <Table className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (ext && ['log', 'txt', 'conf', 'cfg', 'ini', 'env', 'service'].includes(ext)) {
    return <FileText className="w-4 h-4 text-sky-400 shrink-0" />;
  }
  if (ext && CODE_EXTENSIONS.has(ext)) {
    return <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (ext && ['tar', 'gz', 'zip', 'bz2', 'xz'].includes(ext)) {
    return <FileArchive className="w-4 h-4 text-purple-400 shrink-0" />;
  }
  return <FileIcon className="w-4 h-4 text-slate-400 shrink-0" />;
}

// Parses Delimiter-Separated Values (CSV/TSV)
function parseCSV(text: string, delimiter: string = ','): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' || char === "'") {
        inQuotes = !inQuotes;
      } else if (char === delimiter && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += char;
      }
    }
    result.push(cur.trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1, 200).map(parseLine); // Render top 200 rows for high performance
  return { headers, rows };
}

// Renders lightweight formatted Markdown elements
function renderMarkdownLight(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeBuffer: string[] = [];

  lines.forEach((line, idx) => {
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        elements.push(
          <pre
            key={`code-${idx}`}
            className="my-3 p-3 rounded bg-[#070A11] border border-[#1E2640] text-emerald-300 font-mono text-xs overflow-x-auto"
          >
            {codeBuffer.join('\n')}
          </pre>,
        );
        codeBuffer = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      return;
    }

    if (line.startsWith('# ')) {
      elements.push(
        <h1 key={idx} className="text-lg font-bold text-white mt-4 mb-2 pb-1 border-b border-[#1E2640]">
          {line.substring(2)}
        </h1>,
      );
    } else if (line.startsWith('## ')) {
      elements.push(
        <h2 key={idx} className="text-base font-bold text-sky-300 mt-3 mb-1.5 pb-0.5 border-b border-[#1E2640]/60">
          {line.substring(3)}
        </h2>,
      );
    } else if (line.startsWith('### ')) {
      elements.push(
        <h3 key={idx} className="text-sm font-semibold text-indigo-300 mt-2 mb-1">
          {line.substring(4)}
        </h3>,
      );
    } else if (line.startsWith('> ')) {
      elements.push(
        <blockquote
          key={idx}
          className="my-2 pl-3 border-l-2 border-indigo-500 text-slate-300 italic text-xs bg-indigo-950/20 py-1 rounded-r"
        >
          {line.substring(2)}
        </blockquote>,
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      elements.push(
        <li key={idx} className="ml-4 list-disc text-slate-300 text-xs my-0.5">
          {line.substring(2)}
        </li>,
      );
    } else if (line.trim() === '---') {
      elements.push(<hr key={idx} className="my-3 border-[#1E2640]" />);
    } else if (line.trim().length > 0) {
      elements.push(
        <p key={idx} className="my-1.5 text-slate-300 text-xs leading-relaxed">
          {line}
        </p>,
      );
    }
  });

  if (inCodeBlock && codeBuffer.length > 0) {
    elements.push(
      <pre
        key="code-last"
        className="my-3 p-3 rounded bg-[#070A11] border border-[#1E2640] text-emerald-300 font-mono text-xs overflow-x-auto"
      >
        {codeBuffer.join('\n')}
      </pre>,
    );
  }

  return <div className="space-y-1">{elements}</div>;
}

export default function FileExplorerView() {
  const { authFetch, user } = useAuth();
  const toast = useToast();

  const [currentPath, setCurrentPath] = useState<string>('/home');
  const [pathInput, setPathInput] = useState<string>('/home');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState<string>('');

  // File Mutation States
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);
  const [createItemType, setCreateItemType] = useState<'file' | 'folder'>('file');
  const [createItemName, setCreateItemName] = useState<string>('');
  const [createSubmitting, setCreateSubmitting] = useState<boolean>(false);

  const [renameModalOpen, setRenameModalOpen] = useState<boolean>(false);
  const [renameItem, setRenameItem] = useState<FileEntry | null>(null);
  const [renameNewName, setRenameNewName] = useState<string>('');
  const [renameSubmitting, setRenameSubmitting] = useState<boolean>(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [deleteItem, setDeleteItem] = useState<FileEntry | null>(null);

  const [uploading, setUploading] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Multi-Format Preview Modal State
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewData, setPreviewData] = useState<FileContentResponse | null>(null);
  const [previewFormat, setPreviewFormat] = useState<PreviewFormat>('text');
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Raw Media / Document Blob URL
  const [rawBlobUrl, setRawBlobUrl] = useState<string | null>(null);
  const [imageZoom, setImageZoom] = useState<number>(1);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [markdownViewMode, setMarkdownViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [csvViewMode, setCsvViewMode] = useState<'table' | 'raw'>('table');
  const [csvFilter, setCsvFilter] = useState<string>('');

  // File Download State
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  // Revoke Blob URL when closing modal or unmounting
  useEffect(() => {
    return () => {
      if (rawBlobUrl) {
        URL.revokeObjectURL(rawBlobUrl);
      }
    };
  }, [rawBlobUrl]);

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
  }, []);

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

  // Open Multi-Format Preview Modal
  const handleOpenFile = async (file: FileEntry) => {
    if (file.isDir) {
      handleNavigate(file.path);
      return;
    }
    if (file.isSensitive) {
      toast.error(`Access restricted: ${file.name} is a protected system credential.`);
      return;
    }

    // Clean up previous blob URL
    if (rawBlobUrl) {
      URL.revokeObjectURL(rawBlobUrl);
      setRawBlobUrl(null);
    }

    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewData(null);
    setImageZoom(1);
    setImageDimensions(null);
    setMarkdownViewMode('rendered');
    setCsvViewMode('table');
    setCsvFilter('');
    setCopied(false);

    const format = detectFormat(file.name, false);
    setPreviewFormat(format);

    try {
      const query = encodeURIComponent(file.path);

      if (format === 'image' || format === 'pdf') {
        // Stream raw media/document inline
        const res = await authFetch(`/api/fs/raw?path=${query}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Failed to stream ${format}`);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        setRawBlobUrl(url);

        setPreviewData({
          path: file.path,
          name: file.name,
          size: file.size,
          isBinary: true,
          contentType: blob.type,
          content: '',
          modTime: file.modTime,
        });
      } else {
        // Read text / markdown / csv / code
        const res = await authFetch(`/api/fs/read?path=${query}`);
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(data.error || 'Failed to read file preview');
        }

        const actualFormat = detectFormat(file.name, data.isBinary);
        setPreviewFormat(actualFormat);
        setPreviewData(data);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error loading file preview';
      setPreviewError(msg);
    } finally {
      setPreviewLoading(false);
    }
  };

  // Close Preview
  const handleClosePreview = () => {
    if (rawBlobUrl) {
      URL.revokeObjectURL(rawBlobUrl);
      setRawBlobUrl(null);
    }
    setPreviewOpen(false);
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

  // Create File or Folder
  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = createItemName.trim();
    if (!trimmed) {
      toast.error('Item name cannot be empty');
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      toast.error('Item name cannot contain path separators');
      return;
    }

    setCreateSubmitting(true);
    try {
      const res = await authFetch('/api/fs/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentPath: currentPath,
          name: trimmed,
          isDir: createItemType === 'folder',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create item');
      }
      toast.success(`Created ${createItemType} "${trimmed}"`);
      setCreateModalOpen(false);
      setCreateItemName('');
      fetchDirectory(currentPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Create failed';
      toast.error(msg);
    } finally {
      setCreateSubmitting(false);
    }
  };

  // Upload File
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      toast.error('File size exceeds the 50MB limit');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('parentPath', currentPath);
    formData.append('targetDir', currentPath);

    setUploading(true);
    try {
      const res = await authFetch('/api/fs/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload file');
      }
      toast.success(`Uploaded ${file.name} successfully`);
      fetchDirectory(currentPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      toast.error(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Open Rename Modal
  const handleOpenRename = (entry: FileEntry) => {
    setRenameItem(entry);
    setRenameNewName(entry.name);
    setRenameModalOpen(true);
  };

  // Submit Rename
  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameItem) return;
    const trimmed = renameNewName.trim();
    if (!trimmed) {
      toast.error('New name cannot be empty');
      return;
    }
    if (trimmed === renameItem.name) {
      setRenameModalOpen(false);
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      toast.error('Item name cannot contain path separators');
      return;
    }

    setRenameSubmitting(true);
    try {
      const res = await authFetch('/api/fs/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oldPath: renameItem.path,
          newName: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to rename item');
      }
      toast.success(`Renamed to "${trimmed}"`);
      setRenameModalOpen(false);
      setRenameItem(null);
      fetchDirectory(currentPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Rename failed';
      toast.error(msg);
    } finally {
      setRenameSubmitting(false);
    }
  };

  // Open Delete Modal
  const handleOpenDelete = (entry: FileEntry) => {
    setDeleteItem(entry);
    setDeleteModalOpen(true);
  };

  // Confirm Delete
  const handleConfirmDelete = async () => {
    if (!deleteItem) return;
    try {
      const query = encodeURIComponent(deleteItem.path);
      const res = await authFetch(`/api/fs/delete?path=${query}&recursive=true`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete item');
      }
      toast.success(`Deleted ${deleteItem.name} permanently`);
      setDeleteItem(null);
      setDeleteModalOpen(false);
      fetchDirectory(currentPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      toast.error(msg);
    }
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

  // Directory Statistics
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

  // Parsed CSV Data
  const parsedCSVData = useMemo(() => {
    if (previewFormat !== 'csv' || !previewData?.content) return { headers: [], rows: [] };
    const delimiter = previewData.name.endsWith('.tsv') ? '\t' : ',';
    return parseCSV(previewData.content, delimiter);
  }, [previewFormat, previewData]);

  // Filtered CSV Rows
  const filteredCSVRows = useMemo(() => {
    if (!csvFilter.trim()) return parsedCSVData.rows;
    const term = csvFilter.toLowerCase();
    return parsedCSVData.rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(term)));
  }, [parsedCSVData.rows, csvFilter]);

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
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                READ-WRITE (:rw)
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
            Safe Zones: <strong className="text-emerald-400">/home, /tmp, /opt</strong>
          </span>
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#141B2D] border border-[#1E2640] text-slate-300">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            OS Shield: <strong className="text-amber-400">ACTIVE</strong>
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

            {/* Host File Operations Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E2640]/60">
              <div className="flex items-center gap-2">
                {isWriteableZone(currentPath) ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateItemType('folder');
                        setCreateItemName('');
                        setCreateModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-mono transition cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>New Folder</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCreateItemType('file');
                        setCreateItemName('');
                        setCreateModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141B2D] hover:bg-[#1E2640] text-slate-200 border border-[#1E2640] text-xs font-mono transition cursor-pointer"
                    >
                      <FilePlus className="w-3.5 h-3.5 text-slate-400" />
                      <span>New File</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-mono transition cursor-pointer disabled:opacity-50"
                    >
                      {uploading ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
                    </button>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </>
                ) : (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#141B2D] border border-[#1E2640] text-slate-400 text-[11px] font-mono">
                    <Lock className="w-3 h-3 text-amber-400" />
                    <span>Read-Only Safe Zone</span>
                  </div>
                )}
              </div>

              <div className="text-[11px] font-mono text-slate-400">
                Zone:{' '}
                <span className={isWriteableZone(currentPath) ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                  {isWriteableZone(currentPath) ? 'WRITEABLE' : 'READ-ONLY'}
                </span>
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

                            {/* Safe Zone Mutation Actions: Rename & Delete */}
                            {isWriteableZone(entry.path) && !isProtectedRoot(entry.path) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenRename(entry)}
                                  className="p-1 rounded bg-[#1E2640] hover:bg-amber-600 hover:text-white text-slate-300 transition cursor-pointer"
                                  title={`Rename ${entry.isDir ? 'directory' : 'file'}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDelete(entry)}
                                  className="p-1 rounded bg-[#1E2640] hover:bg-rose-600 hover:text-white text-slate-300 transition cursor-pointer"
                                  title={`Delete ${entry.isDir ? 'directory' : 'file'}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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

      {/* Multi-Format Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#0D111D] border border-[#1E2640] rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 border-b border-[#1E2640] flex items-center justify-between gap-3 bg-[#141B2D]">
              <div className="flex items-center gap-2.5 overflow-hidden">
                {previewFormat === 'image' && <ImageIcon className="w-5 h-5 text-pink-400 shrink-0" />}
                {previewFormat === 'pdf' && <FileText className="w-5 h-5 text-rose-400 shrink-0" />}
                {previewFormat === 'markdown' && <AlignLeft className="w-5 h-5 text-indigo-400 shrink-0" />}
                {previewFormat === 'csv' && <Table className="w-5 h-5 text-emerald-400 shrink-0" />}
                {previewFormat === 'code' && <Code className="w-5 h-5 text-sky-400 shrink-0" />}
                {previewFormat === 'text' && <FileText className="w-5 h-5 text-slate-400 shrink-0" />}
                {previewFormat === 'binary' && <FileIcon className="w-5 h-5 text-slate-400 shrink-0" />}

                <div className="overflow-hidden min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-sm font-bold text-white truncate">
                      {previewData?.name || 'File Preview'}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-[#1E2640] text-slate-300 border border-[#283252]">
                      {previewFormat === 'binary' ? 'FILE' : previewFormat}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 truncate block">
                    {previewData?.path}
                  </span>
                </div>
              </div>

              {/* Action Controls in Header */}
              <div className="flex items-center gap-2 shrink-0">
                {/* Image Zoom Controls */}
                {previewFormat === 'image' && rawBlobUrl && (
                  <div className="flex items-center gap-1 bg-[#1E2640] rounded-lg p-1 border border-[#283252] text-xs font-mono text-slate-300">
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.max(0.25, z - 0.25))}
                      className="p-1 hover:text-white rounded cursor-pointer"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-[10px] font-bold text-indigo-400">
                      {Math.round(imageZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.min(4, z + 0.25))}
                      className="p-1 hover:text-white rounded cursor-pointer"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageZoom(1)}
                      className="p-1 hover:text-white rounded cursor-pointer"
                      title="Reset Zoom"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Markdown View Mode Toggle */}
                {previewFormat === 'markdown' && (
                  <div className="flex items-center bg-[#1E2640] p-0.5 rounded-lg border border-[#283252] text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setMarkdownViewMode('rendered')}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        markdownViewMode === 'rendered'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Rendered
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarkdownViewMode('raw')}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        markdownViewMode === 'raw'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Raw
                    </button>
                  </div>
                )}

                {/* CSV View Mode Toggle */}
                {previewFormat === 'csv' && (
                  <div className="flex items-center bg-[#1E2640] p-0.5 rounded-lg border border-[#283252] text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setCsvViewMode('table')}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        csvViewMode === 'table'
                          ? 'bg-emerald-600 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Table
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvViewMode('raw')}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        csvViewMode === 'raw'
                          ? 'bg-emerald-600 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Raw
                    </button>
                  </div>
                )}

                {/* Copy Text Button (for non-binary) */}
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

                {/* Download Button */}
                {previewData && (
                  <button
                    type="button"
                    onClick={() => handleDownload(previewData)}
                    className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
                    title="Download File"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E2640] transition cursor-pointer"
                  title="Close Preview (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 flex-1 overflow-y-auto bg-[#090C15]">
              {previewLoading ? (
                <div className="py-20 text-center text-slate-400 font-mono text-xs">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-indigo-400 mb-2" />
                  <p>Streaming format preview from host runtime...</p>
                </div>
              ) : previewError ? (
                <div className="p-4 rounded-lg bg-rose-950/30 border border-rose-500/40 text-rose-300 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-rose-400">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Preview Unavailable</span>
                  </div>
                  <p>{previewError}</p>
                </div>
              ) : previewFormat === 'image' && rawBlobUrl ? (
                /* Image Previewer */
                <div className="flex flex-col items-center justify-center p-4 min-h-[50vh] bg-[#07090F] rounded-lg border border-[#1E2640] overflow-hidden">
                  <div className="overflow-auto max-w-full max-h-[60vh] flex items-center justify-center p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={rawBlobUrl}
                      alt={previewData?.name || 'Image'}
                      style={{ transform: `scale(${imageZoom})`, transformOrigin: 'center center' }}
                      className="transition-transform duration-100 max-w-none rounded shadow-md object-contain"
                      onLoad={(e) => {
                        const target = e.currentTarget;
                        setImageDimensions({ width: target.naturalWidth, height: target.naturalHeight });
                      }}
                    />
                  </div>
                  {imageDimensions && (
                    <span className="mt-3 text-[11px] font-mono text-slate-400">
                      Dimensions: {imageDimensions.width} × {imageDimensions.height} px
                    </span>
                  )}
                </div>
              ) : previewFormat === 'pdf' && rawBlobUrl ? (
                /* PDF Document Viewer */
                <div className="w-full h-[68vh] rounded-lg border border-[#1E2640] overflow-hidden bg-[#0A0D14]">
                  <iframe
                    src={rawBlobUrl}
                    title={previewData?.name || 'PDF Document'}
                    className="w-full h-full border-none"
                  />
                </div>
              ) : previewFormat === 'markdown' ? (
                /* Markdown Previewer */
                markdownViewMode === 'rendered' ? (
                  <div className="p-4 bg-[#0B0F19] rounded-lg border border-[#1E2640] text-slate-200">
                    {previewData?.content ? (
                      renderMarkdownLight(previewData.content)
                    ) : (
                      <span className="font-mono text-xs text-slate-500">(Empty markdown file)</span>
                    )}
                  </div>
                ) : (
                  <pre className="text-slate-200 whitespace-pre font-mono text-xs leading-relaxed overflow-x-auto p-3 bg-[#06080E] rounded border border-[#1E2640]">
                    {previewData?.content || '(Empty file)'}
                  </pre>
                )
              ) : previewFormat === 'csv' ? (
                /* Tabular CSV / TSV Previewer */
                csvViewMode === 'table' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="relative w-64">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={csvFilter}
                          onChange={(e) => setCsvFilter(e.target.value)}
                          placeholder="Filter table rows..."
                          className="w-full bg-[#141B2D] border border-[#1E2640] rounded-lg pl-8 pr-3 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                        />
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        Showing {filteredCSVRows.length} of {parsedCSVData.rows.length} rows (
                        {parsedCSVData.headers.length} columns)
                      </span>
                    </div>

                    <div className="border border-[#1E2640] rounded-lg overflow-x-auto max-h-[60vh] bg-[#07090F]">
                      <table className="w-full text-left text-xs font-mono text-slate-300 border-collapse">
                        <thead className="bg-[#141B2D] sticky top-0 border-b border-[#1E2640] text-[10px] uppercase text-emerald-400">
                          <tr>
                            <th className="py-2 px-3 w-10 text-slate-500 border-r border-[#1E2640]">#</th>
                            {parsedCSVData.headers.map((h, i) => (
                              <th key={i} className="py-2 px-3 border-r border-[#1E2640] whitespace-nowrap">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2640]/60">
                          {filteredCSVRows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-[#141B2D]/50 transition">
                              <td className="py-1.5 px-3 text-slate-500 text-[10px] border-r border-[#1E2640]">
                                {rIdx + 1}
                              </td>
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="py-1.5 px-3 border-r border-[#1E2640] text-[11px] whitespace-nowrap truncate max-w-xs"
                                  title={cell}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <pre className="text-slate-200 whitespace-pre font-mono text-xs leading-relaxed overflow-x-auto p-3 bg-[#06080E] rounded border border-[#1E2640]">
                    {previewData?.content || '(Empty file)'}
                  </pre>
                )
              ) : previewFormat === 'binary' ? (
                /* Fallback Prompt */
                <div className="py-16 text-center space-y-4 max-w-md mx-auto">
                  <div className="w-12 h-12 rounded-full bg-slate-500/10 border border-slate-500/20 text-slate-400 flex items-center justify-center mx-auto">
                    <FileIcon className="w-6 h-6" />
                  </div>
                  <h4 className="text-white font-bold text-sm">No Preview Available</h4>
                  <p className="text-slate-400 text-xs leading-relaxed">
                    In-browser preview is not available for this file format ({formatBytes(previewData?.size || 0)}). You can download the file directly.
                  </p>
                  {previewData && (
                    <button
                      type="button"
                      onClick={() => handleDownload(previewData)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download ({formatBytes(previewData.size)})</span>
                    </button>
                  )}
                </div>
              ) : (
                /* Code / Text Line-Numbered Monospace Viewer */
                <div className="relative bg-[#06080E] rounded-lg border border-[#1E2640] overflow-hidden">
                  <div className="flex overflow-x-auto p-3 text-xs font-mono">
                    {/* Line numbers gutter */}
                    <div className="select-none text-right pr-4 text-slate-600 border-r border-[#1E2640] space-y-0.5 min-w-[32px]">
                      {(previewData?.content || '').split('\n').map((_, i) => (
                        <div key={i} className="leading-relaxed">
                          {i + 1}
                        </div>
                      ))}
                    </div>
                    {/* File content */}
                    <pre className="pl-4 text-slate-200 leading-relaxed whitespace-pre flex-1 overflow-x-auto">
                      {previewData?.content || '(Empty file)'}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            {previewData && (
              <div className="px-4 py-2 bg-[#141B2D] border-t border-[#1E2640] flex items-center justify-between text-[11px] font-mono text-slate-400">
                <div className="flex items-center gap-3">
                  <span>Size: {formatBytes(previewData.size)}</span>
                  {previewData.contentType && (
                    <span className="hidden sm:inline">MIME: {previewData.contentType}</span>
                  )}
                </div>
                <span>Last Modified: {formatDate(previewData.modTime)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Item Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#0D111D] border border-[#1E2640] rounded-xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E2640] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                  {createItemType === 'folder' ? (
                    <FolderPlus className="w-4 h-4" />
                  ) : (
                    <FilePlus className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">
                    Create New {createItemType === 'folder' ? 'Folder' : 'File'}
                  </h3>
                  <p className="text-[10px] font-mono text-slate-400 truncate max-w-xs">
                    in {currentPath}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateItem} className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                  {createItemType === 'folder' ? 'Directory Name' : 'File Name'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={createItemName}
                  onChange={(e) => setCreateItemName(e.target.value)}
                  placeholder={createItemType === 'folder' ? 'e.g. logs_archive' : 'e.g. config.json'}
                  className="w-full bg-[#141B2D] border border-[#1E2640] rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono text-slate-400 hover:text-white hover:bg-[#1E2640] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting || !createItemName.trim()}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                >
                  {createSubmitting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Create</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Item Modal */}
      {renameModalOpen && renameItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-[#0D111D] border border-[#1E2640] rounded-xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E2640] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">
                    Rename {renameItem.isDir ? 'Directory' : 'File'}
                  </h3>
                  <p className="text-[10px] font-mono text-slate-400 truncate max-w-xs">
                    {renameItem.path}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRenameSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                  New Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={renameNewName}
                  onChange={(e) => setRenameNewName(e.target.value)}
                  className="w-full bg-[#141B2D] border border-[#1E2640] rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenameModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono text-slate-400 hover:text-white hover:bg-[#1E2640] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={renameSubmitting || !renameNewName.trim()}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                >
                  {renameSubmitting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Rename</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      <ConfirmDeleteModal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        title={`Delete ${deleteItem?.isDir ? 'Directory' : 'File'}`}
        description={`Are you sure you want to permanently delete "${deleteItem?.path}"? ${
          deleteItem?.isDir
            ? 'All files and sub-directories inside it will be permanently destroyed.'
            : 'This file will be permanently removed from the host filesystem.'
        } This action cannot be undone.`}
        confirmText="Delete Permanent"
      />
    </div>
  );
}
