import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileSignature, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  KpiCard,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { summarizeContractsAndProcurement } from '../../engineering/ecosystem';
import { hasPermission } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type {
  ContractRecord,
  ContractRecordKind,
  ContractRecordStatus,
} from '../../types/domain';

export function ContractsProcurementWorkspace() {
  const {
    snapshot,
    activeProject,
    activeUser,
    createContractRecord,
    updateContractRecord,
    deleteContractRecord,
  } = useAppState();

  const [kindFilter, setKindFilter] = useState<string>('ALL');
  const [refNo, setRefNo] = useState('VO-005');
  const [kind, setKind] = useState<ContractRecordKind>('VO');
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [amount, setAmount] = useState('0');
  const [status, setStatus] = useState<ContractRecordStatus>('Pending Approval');
  const [dueDate, setDueDate] = useState('2026-12-15');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContractRecord | null>(null);

  const canEdit = activeUser ? hasPermission(activeUser.role, 'boq:edit') : false;
  const canApprove = activeUser ? hasPermission(activeUser.role, 'doc:approve') : false;

  const projectRecords = useMemo(() => {
    const all = snapshot?.contractRecords ?? [];
    const scoped = activeProject ? all.filter((r) => r.projectId === activeProject.id) : all;
    return kindFilter === 'ALL' ? scoped : scoped.filter((r) => r.kind === kindFilter);
  }, [activeProject, kindFilter, snapshot?.contractRecords]);

  const summary = useMemo(
    () =>
      summarizeContractsAndProcurement(
        activeProject
          ? (snapshot?.contractRecords ?? []).filter((r) => r.projectId === activeProject.id)
          : (snapshot?.contractRecords ?? [])
      ),
    [activeProject, snapshot?.contractRecords]
  );

  const currency = activeProject?.currency ?? 'PKR';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedback(null);
    if (!activeProject) {
      setErrMsg('Select an active project first.');
      return;
    }
    try {
      const created = await createContractRecord({
        projectId: activeProject.id,
        refNo,
        kind,
        title,
        counterparty: counterparty || activeProject.contractorName,
        amount: Number(amount) || 0,
        status,
        dueDate,
        notes,
      });
      setFeedback(`Recorded ${created.kind} ${created.refNo} in offline IndexedDB & sync queue.`);
      setTitle('');
      setNotes('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create contract record.');
    }
  };

  const columns: TableColumn<ContractRecord>[] = [
    { key: 'ref', header: 'Ref No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.refNo}</span> },
    { key: 'kind', header: 'Type', render: (r) => <StatusPill tone="neutral">{r.kind}</StatusPill> },
    { key: 'title', header: 'Title', render: (r) => <span className="font-sans text-[12px] font-medium">{r.title}</span> },
    { key: 'party', header: 'Counterparty', render: (r) => <span className="font-sans text-[11px]">{r.counterparty}</span> },
    { key: 'amt', header: 'Value', align: 'right', render: (r) => formatCompactCurrency(r.amount, currency) },
    { key: 'due', header: 'Due Date', render: (r) => r.dueDate },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusPill
          tone={
            r.status === 'Approved' || r.status === 'Active'
              ? 'ok'
              : r.status === 'Pending Approval'
              ? 'warn'
              : 'neutral'
          }
        >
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
          {canApprove && r.status === 'Pending Approval' ? (
            <button
              type="button"
              title="Approve variation / contract"
              onClick={(e) => {
                e.stopPropagation();
                void updateContractRecord(r.id, { status: 'Approved' }).catch((err) =>
                  setErrMsg(err instanceof Error ? err.message : 'Approval failed.')
                );
              }}
              className="p-1 text-[var(--cep-ok)] hover:opacity-80 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              aria-label={`Delete contract ${r.refNo}`}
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
          <p className="label-caps text-[var(--cep-vector)]">Module 17 · Contracts & Procurement</p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Contract Register, Variation Orders & Purchase Orders
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <FileSignature className="h-4 w-4 text-[var(--cep-vector)]" />
          <span className="font-mono-tech text-[11px] text-[var(--cep-text-secondary)]">
            {activeProject ? `${activeProject.code} · ${activeProject.name}` : 'All Portfolio Contracts'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <KpiCard
          label="Base Contract Sum"
          value={formatCompactCurrency(summary.baseContractValue, currency)}
          subtext="Active primary agreements"
        />
        <KpiCard
          label="Adjusted Contract"
          value={formatCompactCurrency(summary.adjustedContractValue, currency)}
          subtext={`Approved VOs: ${formatCompactCurrency(summary.approvedVariationTotal, currency)}`}
          accent="vector"
        />
        <KpiCard
          label="Committed POs"
          value={formatCompactCurrency(summary.committedPoTotal, currency)}
          subtext={`${summary.supplierCount} approved supplier(s)`}
        />
        <KpiCard
          label="Pending VOs & Claims"
          value={formatCompactCurrency(summary.pendingVariationTotal + summary.activeClaimTotal, currency)}
          subtext={`${summary.pendingApprovalCount} awaiting approval`}
          accent={summary.pendingApprovalCount > 0 ? 'warn' : 'ok'}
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
          onSubmit={(e) => void handleCreate(e)}
          className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-2.5"
        >
          <p className="label-caps text-[var(--cep-text-muted)]">New Contract / VO / PO / Supplier</p>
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
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Record Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ContractRecordKind)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              >
                <option value="CONTRACT">CONTRACT</option>
                <option value="VO">Variation Order (VO)</option>
                <option value="PO">Purchase Order (PO)</option>
                <option value="SUPPLIER">Supplier</option>
                <option value="CLAIM">Claim / EOT</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Title / Scope</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., VO-05 Additional Wingwall Shotcrete"
              required
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Counterparty</label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder={activeProject?.contractorName ?? 'Vendor / Contractor'}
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
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ContractRecordStatus)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              >
                <option value="Draft">Draft</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Active">Active</option>
                {canApprove ? <option value="Approved">Approved</option> : null}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Due / Expiry Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--cep-text-secondary)] mb-1">Clause / Justification Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contract clause reference, core logs, or delivery milestone..."
              className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <CommandButton type="submit" variant="primary" size="sm" disabled={!canEdit}>
            <Plus className="h-3.5 w-3.5" />
            Save Contract Record
          </CommandButton>
        </form>

        <div className="xl:col-span-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label-caps text-[var(--cep-text-muted)]">Procurement & Contract Ledger</span>
            <select
              aria-label="Filter contract record kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px]"
            >
              <option value="ALL">All Types</option>
              <option value="CONTRACT">Contracts</option>
              <option value="VO">Variation Orders</option>
              <option value="PO">Purchase Orders</option>
              <option value="SUPPLIER">Suppliers</option>
              <option value="CLAIM">Claims & EOT</option>
            </select>
          </div>
          <DensityDataTable
            columns={columns}
            rows={projectRecords}
            emptyTitle="No contract records found"
            emptyDescription="Create a contract, variation order, or purchase order to track commercial commitments."
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Contract Record"
        description={`Remove ${deleteTarget?.refNo ?? ''} (${deleteTarget?.title ?? ''})?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteContractRecord(deleteTarget.id).then(() => setDeleteTarget(null));
          }
        }}
      />
    </div>
  );
}
