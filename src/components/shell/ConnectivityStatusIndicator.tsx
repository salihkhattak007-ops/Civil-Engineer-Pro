import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  HardDrive,
  RefreshCw,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { CommandButton, PropertyGridRow } from '../ui/TechnicalPrimitives';
import {
  formatShortClockTime,
  type ConnectivityStateRecord,
  type ConnectivityStatusModel,
} from '../../services/syncStatus';

interface ConnectivityStatusIndicatorProps {
  isOnline: boolean;
  syncingNow: boolean;
  model: ConnectivityStatusModel;
  connectivityRecord: ConnectivityStateRecord | null;
  onSyncNow: () => Promise<void>;
  onOpenSyncQueue: () => void;
}

export function ConnectivityStatusIndicator({
  isOnline,
  syncingNow,
  model,
  connectivityRecord,
  onSyncNow,
  onOpenSyncQueue,
}: ConnectivityStatusIndicatorProps) {
  const [open, setOpen] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleTriggerSync = async () => {
    setSyncNotice(null);
    if (!isOnline) {
      setSyncNotice('Offline: edits remain safely persisted in local IndexedDB.');
      return;
    }
    try {
      await onSyncNow();
      setSyncNotice('IndexedDB persistence verified and sync queue reconciled.');
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Sync failed; data remains safe in IndexedDB.');
    }
  };

  const buttonSurfaceClasses = syncingNow
    ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
    : !isOnline
    ? 'border-[var(--cep-warn-border)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
    : model.persistenceTone === 'err'
    ? 'border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
    : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text)] hover:border-[var(--cep-text-unit)] hover:bg-[var(--cep-surface-elevated)]';

  const persistenceColorClass =
    model.persistenceTone === 'err'
      ? 'text-[var(--cep-err)]'
      : model.persistenceTone === 'warn'
      ? 'text-[var(--cep-warn)]'
      : model.persistenceTone === 'vector'
      ? 'text-[var(--cep-vector)]'
      : 'text-[var(--cep-text-muted)]';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="offline-status-indicator"
        data-connectivity={isOnline ? 'online' : 'offline'}
        data-idb-state={model.persistenceHealth}
        aria-label={model.ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={model.tooltip}
        className={`h-7 px-2 inline-flex items-center gap-1.5 rounded-[5px] border text-[11.5px] font-medium transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap ${buttonSurfaceClasses}`}
      >
        {syncingNow ? (
          <RefreshCw className="h-3.5 w-3.5 text-[var(--cep-vector)] animate-spin shrink-0" aria-hidden="true" />
        ) : isOnline ? (
          <Wifi className="h-3.5 w-3.5 text-[var(--cep-ok)] shrink-0" aria-hidden="true" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 text-[var(--cep-warn)] shrink-0" aria-hidden="true" />
        )}

        <span className="whitespace-nowrap">
          {syncingNow ? 'Syncing' : model.connectivityLabel}
        </span>

        <span className="hidden xl:inline text-[var(--cep-border)]" aria-hidden="true">
          ·
        </span>

        <span
          className={`hidden xl:inline-flex items-center gap-1 font-mono-tech text-[10.5px] tabular-nums whitespace-nowrap ${persistenceColorClass}`}
        >
          {model.persistenceTone === 'err' ? (
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{model.persistenceShortLabel}</span>
        </span>

        {model.pendingSyncCount > 0 ? (
          <span
            className="xl:hidden font-mono-tech text-[10.5px] text-[var(--cep-warn)] tabular-nums whitespace-nowrap"
            aria-label={`${model.pendingSyncCount} queued operations`}
          >
            · {model.pendingSyncCount}Q
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Connectivity and IndexedDB Persistence"
          data-testid="connectivity-status-popover"
          className="absolute right-0 top-full mt-1.5 z-50 w-[324px] max-w-[calc(100vw-1.5rem)] rounded-[6px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)] overflow-hidden"
          style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
        >
          {/* Popover Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5 text-[var(--cep-ok)] shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-[var(--cep-warn)] shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-[var(--cep-text)] truncate">
                  {model.connectivityLabel} · Local Persistence
                </p>
                <p className="text-[11px] text-[var(--cep-text-muted)] truncate">
                  {model.connectivityDetail}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close connectivity panel"
              onClick={() => setOpen(false)}
              className="p-1 rounded-[4px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Real IndexedDB State Rows */}
          <div>
            <PropertyGridRow
              label="IndexedDB Store"
              value={model.persistenceDetailLabel}
              mono={false}
            />
            <PropertyGridRow
              label="Persisted Data"
              value={model.persistedRecordCount.toLocaleString('en-US')}
              unit="records"
            />
            <PropertyGridRow
              label="Storage Footprint"
              value={model.storageUsageLabel}
              mono={true}
            />
            <PropertyGridRow
              label="Sync Outbox"
              value={
                model.conflictSyncCount > 0
                  ? `${model.pendingSyncCount} pending · ${model.conflictSyncCount} conflict`
                  : `${model.pendingSyncCount} pending`
              }
            />
            <PropertyGridRow
              label="Last Sync"
              value={model.lastSyncedShort}
            />
            <PropertyGridRow
              label="State Saved (IDB)"
              value={model.lastPersistedShort}
            />
            {connectivityRecord?.lastOfflineAt ? (
              <PropertyGridRow
                label="Last Offline"
                value={formatShortClockTime(connectivityRecord.lastOfflineAt, '—')}
              />
            ) : null}
          </div>

          {syncNotice ? (
            <div
              role="status"
              className="border-t border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] px-3 py-2 text-[11px] text-[var(--cep-text-secondary)]"
            >
              {syncNotice}
            </div>
          ) : null}

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 py-2">
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setOpen(false);
                onOpenSyncQueue();
              }}
            >
              <HardDrive className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
              Sync Queue
            </CommandButton>
            <CommandButton
              variant="primary"
              size="sm"
              disabled={syncingNow || !isOnline}
              onClick={() => void handleTriggerSync()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
              {syncingNow ? 'Syncing…' : 'Sync Now'}
            </CommandButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
