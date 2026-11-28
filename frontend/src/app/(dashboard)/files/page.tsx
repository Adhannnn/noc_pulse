// frontend/src/app/(dashboard)/files/page.tsx
'use client';

import React from 'react';
import FileExplorerView from '@/components/FileExplorerView';

export default function FilesPage() {
  return (
    <div className="space-y-6">
      <div>
        <span className="text-[10px] font-mono font-bold tracking-widest text-slate-400 uppercase">
          NETWORK OPERATIONS CENTER
        </span>
        <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight mt-0.5">
          Host File Explorer
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Inspect Linux host directory tree, system configs, service units, and operational logs.
        </p>
      </div>

      <FileExplorerView />
    </div>
  );
}
