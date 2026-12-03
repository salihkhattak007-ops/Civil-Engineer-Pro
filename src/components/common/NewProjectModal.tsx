import React, { useMemo, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import type { DesignCode, ProjectRecord, ProjectStatus, UnitSystem } from '../../types/domain';
import { useAppState } from '../../state/AppStateContext';
import { CommandButton } from '../ui/TechnicalPrimitives';

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addOneYearIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return '2027-11-15';
  const y = Number(match[1]) + 1;
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) {
    // Handle Feb 29 -> Feb 28 on non-leap year
    return `${y}-${String(m).padStart(2, '0')}-28`;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function computeScheduleDurationDays(startDate: string, finishDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(finishDate)) {
    return null;
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [fy, fm, fd] = finishDate.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const finishMs = Date.UTC(fy, fm - 1, fd);
  if (!Number.isFinite(startMs) || !Number.isFinite(finishMs)) return null;
  return Math.round((finishMs - startMs) / 86_400_000);
}

export function NewProjectModal({
  open,
  onClose,
  initialProject = null,
}: {
  open: boolean;
  onClose: () => void;
  initialProject?: ProjectRecord | null;
}) {
  if (!open) return null;

  return (
    <ProjectFormDialog
      key={initialProject ? `edit-${initialProject.id}-${initialProject.version}` : 'create-new'}
      onClose={onClose}
      initialProject={initialProject}
    />
  );
}

function ProjectFormDialog({
  onClose,
  initialProject,
}: {
  onClose: () => void;
  initialProject: ProjectRecord | null;
}) {
  const { createProject, updateProject, snapshot } = useAppState();
  const isEditing = Boolean(initialProject);

  const defaultStart = useMemo(() => getTodayIsoDate(), []);
  const defaultFinish = useMemo(() => addOneYearIsoDate(defaultStart), [defaultStart]);

  const [code, setCode] = useState(
    () =>
      initialProject?.code ??
      `PRJ-${defaultStart.slice(0, 4)}-${String((snapshot?.projects.length ?? 0) + 101)}`
  );
  const [name, setName] = useState(() => initialProject?.name ?? '');
  const [clientName, setClientName] = useState(() => initialProject?.clientName ?? '');
  const [consultantName, setConsultantName] = useState(() => initialProject?.consultantName ?? '');
  const [contractorName, setContractorName] = useState(() => initialProject?.contractorName ?? '');
  const [location, setLocation] = useState(() => initialProject?.location ?? '');
  const [contractAmount, setContractAmount] = useState(() =>
    String(initialProject?.contractAmount ?? 125000000)
  );
  const [budget, setBudget] = useState(() => String(initialProject?.budget ?? 118000000));
  const [startDate, setStartDate] = useState(() => initialProject?.startDate || defaultStart);
  const [completionDate, setCompletionDate] = useState(
    () => initialProject?.completionDate || defaultFinish
  );
  const [status, setStatus] = useState<ProjectStatus>(() => initialProject?.status ?? 'Active');
  const [progress, setProgress] = useState<string>(() =>
    initialProject ? String(initialProject.progress) : '10'
  );
  const [designCode, setDesignCode] = useState<DesignCode>(
    () => initialProject?.designCode ?? snapshot?.settings.defaultDesignCode ?? 'ACI 318'
  );
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(
    () => initialProject?.unitSystem ?? snapshot?.settings.unitSystem ?? 'SI'
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const durationDays = computeScheduleDurationDays(startDate, completionDate);
  const hasDateOrderError = durationDays !== null && durationDays < 0;

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    setFormError(null);
  };

  const handleFinishDateChange = (nextFinish: string) => {
    setCompletionDate(nextFinish);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!startDate || !completionDate) {
      setFormError('Both start date and finish date are required.');
      return;
    }
    if (completionDate < startDate) {
      setFormError('Finish date cannot be earlier than start date.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        code,
        name,
        clientName,
        consultantName,
        contractorName,
        location,
        contractAmount: Number(contractAmount),
        budget: Number(budget),
        currency: initialProject?.currency ?? snapshot?.settings.currency ?? 'PKR',
        startDate,
        completionDate,
        status,
        progress: isEditing
          ? Math.min(100, Math.max(0, Number(progress) || 0))
          : status === 'Completed'
          ? 100
          : status === 'Active'
          ? 10
          : 0,
        designCode,
        unitSystem,
      };

      if (initialProject) {
        await updateProject(initialProject.id, payload);
      } else {
        await createProject(payload);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[8px] overflow-hidden"
        style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
      >
        <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-4 py-3 bg-[var(--cep-surface-alt)] shrink-0">
          <div>
            <p className="label-caps text-[var(--cep-vector)]">Project Registry</p>
            <h2
              id="new-project-title"
              className="text-[14.5px] font-semibold text-[var(--cep-text)] mt-0.5"
            >
              {isEditing ? `Edit Engineering Project · ${initialProject?.code}` : 'Create Engineering Project'}
            </h2>
          </div>
          <button
            type="button"
            aria-label={isEditing ? 'Close edit project modal' : 'Close new project modal'}
            onClick={onClose}
            className="text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded-[4px] hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 overflow-y-auto">
          {formError ? (
            <div
              role="alert"
              className="border border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] px-3 py-2 text-[12px] text-[var(--cep-err)] rounded-[5px]"
            >
              {formError}
            </div>
          ) : null}

          <div className={`grid grid-cols-1 ${isEditing ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Project Code *</span>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              >
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="On Hold">On Hold</option>
                <option value="Completed">Completed</option>
              </select>
            </label>
            {isEditing ? (
              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">Progress (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={progress}
                  onChange={(e) => setProgress(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px]"
                />
              </label>
            ) : null}
          </div>

          <label className="block space-y-1">
            <span className="label-caps text-[var(--cep-text-muted)] block">Project Name *</span>
            <input
              type="text"
              required
              placeholder="e.g., Northern Bypass Bridge & Interchange"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Client Organization</span>
              <input
                type="text"
                placeholder="e.g., Highway Authority"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Consultant</span>
              <input
                type="text"
                placeholder="e.g., National Infrastructure Consultants"
                value={consultantName}
                onChange={(e) => setConsultantName(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Contractor</span>
              <input
                type="text"
                placeholder="e.g., Frontier Heavy Civil Works Ltd."
                value={contractorName}
                onChange={(e) => setContractorName(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Site Location / CRS</span>
              <input
                type="text"
                placeholder="e.g., Islamabad (UTM 43N)"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">
                Contract Amount ({initialProject?.currency ?? snapshot?.settings.currency ?? 'PKR'})
              </span>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={contractAmount}
                onChange={(e) => setContractAmount(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">
                Approved Budget ({initialProject?.currency ?? snapshot?.settings.currency ?? 'PKR'})
              </span>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px]"
              />
            </label>
          </div>

          {/* Dedicated 2-column Schedule Dates row so native calendar pickers are never clipped */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">Start Date *</span>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px]"
                />
              </label>
              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">Finish Date *</span>
                <input
                  type="date"
                  required
                  min={startDate || undefined}
                  value={completionDate}
                  onChange={(e) => handleFinishDateChange(e.target.value)}
                  className={`w-full h-8 px-2.5 rounded-[4px] border bg-[var(--cep-canvas)] text-[var(--cep-text)] font-mono-tech text-[12px] ${
                    hasDateOrderError ? 'border-[var(--cep-err)]' : 'border-[var(--cep-border)]'
                  }`}
                />
              </label>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              {hasDateOrderError ? (
                <span className="text-[var(--cep-err)] font-medium">
                  Finish date cannot be earlier than start date.
                </span>
              ) : durationDays !== null ? (
                <span className="text-[var(--cep-text-muted)] inline-flex items-center gap-1.5 font-mono-tech">
                  <Calendar className="h-3 w-3 text-[var(--cep-vector)]" />
                  Schedule Duration: {durationDays.toLocaleString()} days ({(durationDays / 30.4375).toFixed(1)} mo)
                </span>
              ) : (
                <span className="text-[var(--cep-text-muted)]">Select project start and finish dates.</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Design Code</span>
              <select
                value={designCode}
                onChange={(e) => setDesignCode(e.target.value as DesignCode)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              >
                <option value="ACI 318">ACI 318</option>
                <option value="AISC 360">AISC 360</option>
                <option value="ASCE 7">ASCE 7</option>
                <option value="Eurocode 2">Eurocode 2</option>
                <option value="Pakistan Building Code">Pakistan Building Code</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">Units</span>
              <select
                value={unitSystem}
                onChange={(e) => setUnitSystem(e.target.value as UnitSystem)}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              >
                <option value="SI">SI (Metric)</option>
                <option value="Imperial">Imperial</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-3">
            <CommandButton variant="secondary" onClick={onClose}>
              Cancel
            </CommandButton>
            <CommandButton variant="primary" type="submit" disabled={submitting || hasDateOrderError}>
              {submitting
                ? 'Saving to IndexedDB...'
                : isEditing
                ? 'Save Changes'
                : 'Create Project'}
            </CommandButton>
          </div>
        </form>
      </div>
    </div>
  );
}
