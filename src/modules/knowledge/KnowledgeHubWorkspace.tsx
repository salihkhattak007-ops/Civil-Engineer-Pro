import React, { useMemo, useState } from 'react';
import { BookOpen, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  KpiCard,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { searchKnowledgeBase } from '../../engineering/ecosystem';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { KnowledgeCategory, KnowledgeNoteRecord } from '../../types/domain';

const CATEGORIES: readonly KnowledgeCategory[] = [
  'Structural Codes',
  'Concrete & Materials',
  'Geotech & Roads',
  'Hydraulics',
  'QS & Contracts',
  'Field Notes',
];

export function KnowledgeHubWorkspace() {
  const { snapshot, activeUser, createKnowledgeNote, deleteKnowledgeNote } = useAppState();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<KnowledgeCategory | 'ALL'>('ALL');
  const [codeRef, setCodeRef] = useState('');
  const [category, setCategory] = useState<KnowledgeCategory>('Field Notes');
  const [title, setTitle] = useState('');
  const [sourceCitation, setSourceCitation] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeNoteRecord | null>(null);

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const notes = snapshot?.knowledgeNotes ?? [];

  const matches = useMemo(
    () => searchKnowledgeBase(notes, searchQuery, categoryFilter),
    [categoryFilter, notes, searchQuery]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    try {
      await createKnowledgeNote({
        codeRef,
        category,
        title,
        sourceCitation,
        content,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setCodeRef('');
      setTitle('');
      setSourceCitation('');
      setContent('');
      setTagsText('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save knowledge note.');
    }
  };

  return (
    <div className="p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
        <div>
          <p className="label-caps text-[var(--cep-vector)]">Module 20 · Engineering Knowledge Hub</p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Cited Code Standards, Equations &amp; Field Engineering Notes
          </h1>
        </div>
        <BookOpen className="h-4 w-4 text-[var(--cep-vector)]" />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <KpiCard label="Indexed Standards & Notes" value={String(notes.length)} subtext="Exact source citations only" accent="vector" />
        <KpiCard label="Matched Results" value={String(matches.length)} subtext={searchQuery ? `Query: "${searchQuery}"` : 'Showing full catalog'} />
        <KpiCard label="Disciplines Covered" value="6" subtext="ACI, AASHTO, ASTM, Manning, FIDIC, Field" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-3.5 w-3.5 text-[var(--cep-text-muted)] absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search clause ref, citation, title, or formula keywords (e.g. ACI 318 shear, USCS, Manning)..."
            aria-label="Search engineering knowledge hub"
            className="w-full h-8 pl-8 pr-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px]"
          />
        </div>
        <select
          aria-label="Filter knowledge category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as KnowledgeCategory | 'ALL')}
          className="h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px]"
        >
          <option value="ALL">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {errMsg ? (
        <div className="border border-[var(--cep-err)] bg-red-950/20 px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-err)]">
          {errMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-2.5 h-fit"
        >
          <p className="label-caps text-[var(--cep-text-muted)]">Add Verified Standard / Personal Note</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Code / Clause Ref</label>
              <input
                type="text"
                value={codeRef}
                onChange={(e) => setCodeRef(e.target.value)}
                placeholder="e.g., EC2 §6.2.2"
                required
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Concise technical heading..."
              required
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Exact Source Citation</label>
            <input
              type="text"
              value={sourceCitation}
              onChange={(e) => setSourceCitation(e.target.value)}
              placeholder="Document edition, section, or verified site memo..."
              required
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Formula / Rule Content</label>
            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Verified specification or personal design note..."
              required
              className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Tags (comma separated)</label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="shear, beam, eurocode"
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <CommandButton type="submit" variant="primary" size="sm" disabled={!canSave}>
            <Plus className="h-3.5 w-3.5" />
            Save to Knowledge Hub
          </CommandButton>
        </form>

        <div className="xl:col-span-2 space-y-2">
          {matches.length === 0 ? (
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-6 rounded-[4px] text-center">
              <p className="text-[13px] font-medium text-[var(--cep-text)]">No matching engineering references</p>
              <p className="text-[11px] text-[var(--cep-text-muted)] mt-1">
                Try broader search keywords or add a verified reference note.
              </p>
            </div>
          ) : (
            matches.map(({ note, score, matchedFields }) => (
              <div
                key={note.id}
                className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-1.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-vector)]">
                      {note.codeRef}
                    </span>
                    <StatusPill tone="neutral">{note.category}</StatusPill>
                    {searchQuery.trim() ? (
                      <StatusPill tone="ok">
                        Match {score} ({matchedFields.join(', ')})
                      </StatusPill>
                    ) : null}
                  </div>
                  {canSave ? (
                    <button
                      type="button"
                      aria-label={`Delete knowledge note ${note.codeRef}`}
                      onClick={() => setDeleteTarget(note)}
                      className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
                <h2 className="text-[14px] font-semibold text-[var(--cep-text)]">{note.title}</h2>
                <p className="text-[12px] text-[var(--cep-text-secondary)] leading-relaxed">{note.content}</p>
                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border)]">
                  <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    Source: {note.sourceCitation}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {note.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 rounded-[2px] bg-[var(--cep-bg)] border border-[var(--cep-border)] font-mono-tech text-[10px] text-[var(--cep-text-muted)]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Knowledge Note"
        description={`Remove "${deleteTarget?.codeRef ?? ''} — ${deleteTarget?.title ?? ''}" from Knowledge Hub?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteKnowledgeNote(deleteTarget.id).then(() => setDeleteTarget(null));
          }
        }}
      />
    </div>
  );
}
