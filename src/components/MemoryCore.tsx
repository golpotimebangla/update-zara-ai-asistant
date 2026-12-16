import { useState } from 'react';
import { Brain, Pin, Plus, Search, Trash2 } from 'lucide-react';
import type { MemoryCategory, MemoryItem } from '../types';

interface MemoryCoreProps {
  memories: MemoryItem[];
  onAddMemory: (item: {
    title: string;
    content: string;
    category: MemoryCategory;
    pinned: boolean;
  }) => Promise<void>;
  onTogglePin: (id: string, pinned: boolean) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORIES: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'preference', label: 'Preferences' },
  { id: 'project', label: 'Projects' },
  { id: 'personal', label: 'Personal' },
  { id: 'rule', label: 'Rules' },
];

export default function MemoryCore({
  memories,
  onAddMemory,
  onTogglePin,
  onDeleteMemory,
}: MemoryCoreProps) {
  const [filterCat, setFilterCat] = useState<'all' | MemoryCategory>('all');
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [saving, setSaving] = useState(false);

  const filtered = memories.filter((m) => {
    if (filterCat !== 'all' && m.category !== filterCat) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    try {
      await onAddMemory({
        title: title.trim(),
        content: content.trim(),
        category,
        pinned: true,
      });
      setTitle('');
      setContent('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Memory Core
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Long-term facts, rules, and preferences that guide every ZARA conversation.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter memories..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#10141F] dark:text-white"
          />
        </div>
      </div>

      {/* Add Memory Form */}
      <form
        onSubmit={handleSubmit}
        className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Memory label (e.g., Tone Rule)"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            aria-label="Memory category"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
          >
            <option value="preference">Preference</option>
            <option value="project">Project</option>
            <option value="personal">Personal</option>
            <option value="rule">Permanent Rule</option>
          </select>
          <button
            type="submit"
            disabled={!title.trim() || !content.trim() || saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save to Memory</span>
          </button>
        </div>
        <textarea
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="What should ZARA remember permanently?"
          className="mt-3 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-400 focus:outline-none dark:border-white/10 dark:bg-[#090B10] dark:text-white"
        />
      </form>

      {/* Category Filter */}
      <div className="mt-5 flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setFilterCat(cat.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterCat === cat.id
                ? 'bg-cyan-500 text-slate-950'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-[#10141F] dark:text-slate-300'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Memory Cards */}
      {filtered.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 p-10 text-center dark:border-white/10">
          <Brain className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            No matching memories stored yet.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((mem) => (
            <article
              key={mem.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10141F]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                      {mem.category}
                    </span>
                    <h2 className="mt-0.5 font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {mem.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void onTogglePin(mem.id, !mem.pinned)}
                      title={mem.pinned ? 'Unpin memory' : 'Pin memory'}
                      className={`rounded-lg p-1.5 transition-colors ${
                        mem.pinned
                          ? 'text-cyan-500 hover:bg-cyan-500/10'
                          : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteMemory(mem.id)}
                      title="Delete memory"
                      className="rounded-lg p-1.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {mem.content}
                </p>
              </div>
              <p className="mt-3 text-[10px] text-slate-400">
                {new Date(mem.createdAt).toLocaleDateString()} · {mem.pinned ? 'Active in prompt' : 'Archived'}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
