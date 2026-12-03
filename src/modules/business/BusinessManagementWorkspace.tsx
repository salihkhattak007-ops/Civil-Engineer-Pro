import React, { useMemo, useState } from 'react';
import { Briefcase, CheckCircle2, Globe, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  KpiCard,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { summarizeBusinessAndCashflow } from '../../engineering/ecosystem';
import { hasPermission } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type {
  BusinessEntryKind,
  BusinessEntryRecord,
  BusinessEntryStatus,
} from '../../types/domain';

export function BusinessManagementWorkspace() {
  const {
    snapshot,
    activeProject,
    activeUser,
    setActiveModule,
    createBusinessEntry,
    updateBusinessEntry,
    deleteBusinessEntry,
  } = useAppState();

  const [kindFilter, setKindFilter] = useState<'ALL' | 'INVOICE' | 'EXPENSE' | 'CLIENT'>('ALL');
  const [refNo, setRefNo] = useState('INV-2026-052');
  const [kind, setKind] = useState<'INVOICE' | 'EXPENSE' | 'CLIENT'>('INVOICE');
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [amount, setAmount] = useState('0');
  const [status, setStatus] = useState<BusinessEntryStatus>('Issued');
  const [notes, setNotes] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessEntryRecord | null>(null);

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const coreEntries = useMemo(
    () =>
      (snapshot?.businessEntries ?? []).filter(
        (e) => e.kind === 'INVOICE' || e.kind === 'EXPENSE' || e.kind === 'CLIENT'
      ),
    [snapshot?.businessEntries]
  );

  const filteredEntries = useMemo(
    () => (kindFilter === 'ALL' ? coreEntries : coreEntries.filter((e) => e.kind === kindFilter)),
    [coreEntries, kindFilter]
  );

  const summary = useMemo(
    () => summarizeBusinessAndCashflow(snapshot?.businessEntries ?? []),
    [snapshot?.businessEntries]
  );

  const currency = snapshot?.settings.currency ?? 'PKR';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedback(null);
    try {
      const created = await createBusinessEntry({
        projectId: activeProject?.id,
        refNo,
        kind: kind as BusinessEntryKind,
        title,
        counterparty: counterparty || activeProject?.clientName || 'Client Organization',
        amount: Number(amount) || 0,
        status,
        notes,
      });
      setFeedback(`Saved ${created.kind} ${created.refNo} deterministically.`);
      setTitle('');
      setNotes('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save entry.');
    }
  };

  const columns: TableColumn<BusinessEntryRecord>[] = [
    { key: 'ref', header: 'Ref No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.refNo}</span> },
    { key: 'kind', header: 'Category', render: (r) => <StatusPill tone="neutral">{r.kind}</StatusPill> },
    { key: 'title', header: 'Description', render: (r) => <span className="font-sans text-[12px] font-medium">{r.title}</span> },
    { key: 'party', header: 'Client / Vendor', render: (r) => <span className="font-sans text-[11px]">{r.counterparty}</span> },
    { key: 'amt', header: 'Amount', align: 'right', render: (r) => formatCompactCurrency(r.amount, currency) },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusPill tone={r.status === 'Paid' ? 'ok' : r.status === 'Issued' ? 'vector' : 'neutral'}>
          {r.status}
        </StatusPill>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          {canSave && r.kind === 'INVOICE' && r.status === 'Issued' ? (
            <button
              type="button"
              title="Mark Invoice Paid"
              onClick={(e) => {
                e.stopPropagation();
                void updateBusinessEntry(r.id, { status: 'Paid' });
              }}
              className="p-1 text-[var(--cep-ok)] hover:opacity-80 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {canSave ? (
            <button
              type="button"
              aria-label={`Delete entry ${r.refNo}`}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(r);
              }}
              className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
        <div>
          <p className="label-caps text-[var(--cep-vector)]">Module 18 · Business & Financial Control</p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Client CRM, Invoices, Expenses & Deterministic P&amp;L
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('google-business')}
          >
            <Globe className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Google Business Profile
          </CommandButton>
          <Briefcase className="h-4 w-4 text-[var(--cep-vector)]" />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <KpiCard
          label="Total Invoiced"
          value={formatCompactCurrency(summary.totalInvoiced, currency)}
          subtext={`Collected: ${formatCompactCurrency(summary.collectedRevenue, currency)}`}
          accent="vector"
        />
        <KpiCard
          label="Receivables"
          value={formatCompactCurrency(summary.outstandingReceivables, currency)}
          subtext="Issued & unpaid invoices"
          accent={summary.outstandingReceivables > 0 ? 'warn' : 'ok'}
        />
        <KpiCard
          label="Operating Expenses"
          value={formatCompactCurrency(summary.totalExpenses, currency)}
          subtext="Verified project & studio outlays"
        />
        <KpiCard
          label="Net Profit & Margin"
          value={formatCompactCurrency(summary.netOperatingProfit, currency)}
          subtext={`Margin: ${summary.operatingMarginPct.toFixed(1)}% · Clients: ${summary.clientCount}`}
          accent={summary.netOperatingProfit >= 0 ? 'ok' : 'err'}
        />
      </div>

      {errMsg ? (
        <div className="border border-[var(--cep-err)] bg-red-950/20 px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-err)]">
          {errMsg}
        </div>
      ) : null}
      {feedback ? (
        <div className="border border-[var(--cep-ok)] bg-emerald-950/20 px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-ok)]">
          {feedback}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-2.5"
        >
          <p className="label-caps text-[var(--cep-text-muted)]">Add Invoice / Expense / Client</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Ref No.</label>
              <input
                type="text"
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                required
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Entry Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'INVOICE' | 'EXPENSE' | 'CLIENT')}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              >
                <option value="INVOICE">INVOICE</option>
                <option value="EXPENSE">EXPENSE</option>
                <option value="CLIENT">CLIENT CRM</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Title / Description</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Structural Audit Retainer — Phase II"
              required
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Client / Vendor</label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder={activeProject?.clientName ?? 'Organization'}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Amount ({currency})</label>
              <input
                type="number"
                min={0}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as BusinessEntryStatus)}
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            >
              <option value="Draft">Draft</option>
              <option value="Issued">Issued</option>
              <option value="Paid">Paid</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment terms, tax deduction, or CRM contact details..."
              className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <CommandButton type="submit" variant="primary" size="sm" disabled={!canSave}>
            <Plus className="h-3.5 w-3.5" />
            Save Financial Entry
          </CommandButton>
        </form>

        <div className="xl:col-span-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label-caps text-[var(--cep-text-muted)]">Financial & Client Ledger</span>
            <select
              aria-label="Filter business ledger"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
              className="h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px]"
            >
              <option value="ALL">All Entries</option>
              <option value="INVOICE">Invoices</option>
              <option value="EXPENSE">Expenses</option>
              <option value="CLIENT">Clients</option>
            </select>
          </div>
          <DensityDataTable
            columns={columns}
            rows={filteredEntries}
            emptyTitle="No financial entries"
            emptyDescription="Record invoices, expenses, and institutional clients."
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Financial Entry"
        description={`Remove ${deleteTarget?.refNo ?? ''} (${deleteTarget?.title ?? ''})?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteBusinessEntry(deleteTarget.id).then(() => setDeleteTarget(null));
          }
        }}
      />
    </div>
  );
}
