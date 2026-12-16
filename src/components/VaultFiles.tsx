import { useRef, useState } from 'react';
import { FileText, Loader2, MessageSquare, Trash2, Upload } from 'lucide-react';
import type { VaultFile } from '../types';

interface VaultFilesProps {
  files: VaultFile[];
  onUploadFile: (payload: {
    name: string;
    mimeType: string;
    size: number;
    textContent?: string;
    dataBase64?: string;
    autoSummarize: boolean;
  }) => Promise<void>;
  onDeleteFile: (id: string) => Promise<void>;
  onAskInChat: (fileId: string) => void;
  onNotify: (msg: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export default function VaultFiles({
  files,
  onUploadFile,
  onDeleteFile,
  onAskInChat,
  onNotify,
}: VaultFilesProps) {
  const [autoSummarize, setAutoSummarize] = useState(true);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(list)) {
        if (file.size > 10 * 1024 * 1024) {
          onNotify(`${file.name} exceeds 10 MB limit.`);
          continue;
        }
        const isText =
          file.type.startsWith('text/') ||
          /\.(ts|tsx|js|jsx|json|md|py|cpp|h|css|html|csv|txt)$/i.test(file.name);
        if (isText) {
          const textContent = await file.text();
          await onUploadFile({
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            textContent,
            autoSummarize,
          });
        } else {
          const dataBase64 = await fileToBase64(file);
          await onUploadFile({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            dataBase64,
            autoSummarize,
          });
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Knowledge Vault
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Store documents, code files, and images so ZARA can reference them directly in chat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={autoSummarize}
              onChange={(e) => setAutoSummarize(e.target.checked)}
              className="rounded border-slate-300 text-cyan-500"
            />
            <span>Auto-summarize with active brain</span>
          </label>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span>Upload Document</span>
          </button>
        </div>
      </div>

      {files.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-300 p-12 text-center dark:border-white/10">
          <FileText className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
            Vault is empty
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Upload source code, notes, PDFs, or reference images up to 10 MB.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {files.map((f) => (
            <article
              key={f.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-500">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {f.name}
                      </h2>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {f.mimeType} · {(f.size / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteFile(f.id)}
                    title="Delete file"
                    className="rounded-lg p-1.5 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {f.summary && (
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-[#090B10] dark:text-slate-300">
                    {f.summary}
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-white/[0.06]">
                <span className="text-[10px] text-slate-400">
                  {new Date(f.createdAt).toLocaleDateString()}
                </span>
                <button
                  type="button"
                  onClick={() => onAskInChat(f.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500 whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Ask in Chat</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
