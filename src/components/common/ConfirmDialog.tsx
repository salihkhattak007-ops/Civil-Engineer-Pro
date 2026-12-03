import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { CommandButton } from '../ui/TechnicalPrimitives';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="w-full max-w-md border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[8px] overflow-hidden"
        style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
      >
        <div className="flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-4 py-3">
          <div className="flex items-center gap-2">
            {destructive ? (
              <AlertTriangle className="h-4 w-4 text-[var(--cep-err)] shrink-0" />
            ) : null}
            <h2 id="confirm-dialog-title" className="text-[13.5px] font-semibold text-[var(--cep-text)]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close confirmation dialog"
            onClick={onCancel}
            className="text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded-[4px] hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-4 py-4 text-[13px] leading-[20px] text-[var(--cep-text-secondary)]">
          {description}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] px-4 py-3 bg-[var(--cep-surface-alt)]">
          <CommandButton variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </CommandButton>
          <CommandButton
            variant={destructive ? 'destructive' : 'primary'}
            size="sm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </CommandButton>
        </div>
      </div>
    </div>
  );
}
