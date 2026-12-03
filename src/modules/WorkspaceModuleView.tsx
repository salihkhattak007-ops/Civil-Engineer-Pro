import React, { useState } from 'react';
import { ArrowLeft, Layers } from 'lucide-react';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type PillTone,
  type TableColumn,
} from '../components/ui/TechnicalPrimitives';
import { useAppState } from '../state/AppStateContext';
import type { ModuleDefinition, ModuleLifecycleStatus } from '../types/domain';
import { MODULES_REGISTRY } from './registry';

function statusTone(s: ModuleLifecycleStatus): PillTone {
  if (s === 'Verified') return 'ok';
  if (s === 'Implemented' || s === 'Testing') return 'vector';
  if (s === 'In Development' || s === 'Design Reviewed') return 'warn';
  if (s === 'Blocked') return 'err';
  return 'neutral';
}

export function WorkspaceModuleView({ module }: { module: ModuleDefinition }) {
  const { activeProject, setActiveModule } = useAppState();
  const [showFullRegister, setShowFullRegister] = useState(false);

  const registerColumns: TableColumn<ModuleDefinition>[] = [
    {
      key: 'code',
      header: 'ID',
      render: (m) => m.code,
    },
    {
      key: 'name',
      header: 'Module Name',
      render: (m) => (
        <span className="font-sans text-[12px] font-medium text-[var(--cep-text)]">{m.name}</span>
      ),
    },
    {
      key: 'phase',
      header: 'Phase',
      align: 'right',
      render: (m) => `P${String(m.targetPhase).padStart(2, '0')}`,
    },
    {
      key: 'design',
      header: 'Design',
      render: (m) => <StatusPill tone={statusTone(m.designStatus)}>{m.designStatus}</StatusPill>,
    },
    {
      key: 'frontend',
      header: 'Frontend',
      render: (m) => (
        <StatusPill tone={statusTone(m.frontendStatus)}>{m.frontendStatus}</StatusPill>
      ),
    },
    {
      key: 'db',
      header: 'Database',
      render: (m) => (
        <StatusPill tone={statusTone(m.databaseStatus)}>{m.databaseStatus}</StatusPill>
      ),
    },
    {
      key: 'testing',
      header: 'Testing',
      render: (m) => <StatusPill tone={statusTone(m.testingStatus)}>{m.testingStatus}</StatusPill>,
    },
  ];

  return (
    <div className="p-3 space-y-3">
      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="label-caps text-[var(--cep-vector)]">
              Module {module.code} · {module.category}
            </span>
            <StatusPill tone="warn">Scheduled Phase {String(module.targetPhase).padStart(2, '0')}</StatusPill>
          </div>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)] mt-0.5">
            {module.name}
          </h1>
          <p className="text-[12px] text-[var(--cep-text-secondary)] mt-0.5">
            {module.description}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setShowFullRegister((v) => !v)}
          >
            <Layers className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            {showFullRegister ? 'Hide Status Register' : 'All 25 Modules Register'}
          </CommandButton>
          <CommandButton
            variant="primary"
            size="sm"
            onClick={() => setActiveModule('dashboard')}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </CommandButton>
        </div>
      </div>

      {/* Module Architectural & Development Status Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center justify-between">
            <span className="label-caps text-[var(--cep-text-muted)]">
              Development Status Register — {module.name}
            </span>
            <span className="font-mono-tech text-[11px] text-[var(--cep-text-unit)]">
              Phase 02 Foundation Shell
            </span>
          </div>
          <div>
            <PropertyGridRow
              label="Design Status"
              value={<StatusPill tone={statusTone(module.designStatus)}>{module.designStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="Frontend Workspace"
              value={<StatusPill tone={statusTone(module.frontendStatus)}>{module.frontendStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="Backend APIs"
              value={<StatusPill tone={statusTone(module.backendStatus)}>{module.backendStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="Database Store"
              value={<StatusPill tone={statusTone(module.databaseStatus)}>{module.databaseStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="Calculation Kernel"
              value={<StatusPill tone={statusTone(module.calculationStatus)}>{module.calculationStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="External Integrations"
              value={<StatusPill tone={statusTone(module.integrationStatus)}>{module.integrationStatus}</StatusPill>}
              mono={false}
            />
            <PropertyGridRow
              label="Automated Testing"
              value={<StatusPill tone={statusTone(module.testingStatus)}>{module.testingStatus}</StatusPill>}
              mono={false}
            />
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3">
          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
            <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center">
              <span className="label-caps text-[var(--cep-text-muted)]">
                Linked Active Project Context
              </span>
            </div>
            {activeProject ? (
              <div>
                <PropertyGridRow label="Project Code" value={activeProject.code} />
                <PropertyGridRow label="Title" value={activeProject.name} mono={false} />
                <PropertyGridRow label="Design Code" value={activeProject.designCode} />
                <PropertyGridRow label="Units" value={activeProject.unitSystem} />
              </div>
            ) : (
              <div className="p-3 text-[12px] text-[var(--cep-text-muted)]">
                No active project selected. Select one in the top command ribbon.
              </div>
            )}
          </div>

          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
            <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center">
              <span className="label-caps text-[var(--cep-text-muted)]">
                Remaining Tasks (Queued Phase {String(module.targetPhase).padStart(2, '0')})
              </span>
            </div>
            <ul className="p-3 space-y-1.5 text-[12px] text-[var(--cep-text-secondary)]">
              {module.remainingTasks.map((task) => (
                <li key={task} className="flex items-start gap-2">
                  <span className="font-mono-tech text-[var(--cep-vector)]">→</span>
                  <span>{task}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {showFullRegister ? (
        <section className="space-y-1.5">
          <h2 className="label-caps text-[var(--cep-text-muted)]">
            Complete 25-Module Development Status Register
          </h2>
          <DensityDataTable
            columns={registerColumns}
            rows={MODULES_REGISTRY}
            selectedId={module.id}
            onSelectRow={(row) => setActiveModule(row.id)}
          />
        </section>
      ) : null}
    </div>
  );
}
