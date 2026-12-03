import React from 'react';

export type PillTone = 'vector' | 'ok' | 'warn' | 'err' | 'neutral';

const PILL_STYLES: Record<PillTone, string> = {
  vector:
    'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]',
  ok: 'border-[var(--cep-ok-border)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]',
  warn: 'border-[var(--cep-warn-border)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]',
  err: 'border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]',
  neutral:
    'border-[var(--cep-border)] bg-[var(--cep-surface-elevated)]/70 text-[var(--cep-text-secondary)]',
};

/**
 * Compact semantic status tag used across engineering tables and inspectors
 */
export function StatusPill({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: PillTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex h-5 items-center gap-1 rounded-[4px] border px-1.5 font-medium text-[11px] leading-[14px] whitespace-nowrap shrink-0 ${PILL_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function CommandButton({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 disabled:opacity-45 disabled:pointer-events-none cursor-pointer';
  const sizing = size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3.5 text-[12px]';
  const variants = {
    primary:
      'bg-[var(--cep-exec)] text-white shadow-xs hover:bg-[var(--cep-exec-hover)] active:opacity-90',
    secondary:
      'bg-[var(--cep-surface)] text-[var(--cep-text)] border border-[var(--cep-border)] hover:border-[var(--cep-text-unit)] hover:bg-[var(--cep-surface-elevated)]',
    destructive:
      'bg-[var(--cep-err-bg)] text-[var(--cep-err)] border border-[var(--cep-err-border)] hover:bg-[var(--cep-err)] hover:text-white',
    ghost:
      'bg-transparent text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] hover:bg-[var(--cep-surface-elevated)]',
  };

  return (
    <button
      type={props.type ?? 'button'}
      className={`${base} ${sizing} ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function ToolRibbonToggle({
  active = false,
  label,
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors duration-150 cursor-pointer shrink-0 ${
        active
          ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
          : 'bg-transparent text-[var(--cep-text-muted)] hover:bg-[var(--cep-surface-elevated)] hover:text-[var(--cep-text)]'
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function PropertyGridRow({
  label,
  value,
  unit,
  mono = true,
  wrap = false,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  mono?: boolean;
  wrap?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-12 ${
        wrap ? 'items-stretch' : 'items-center'
      } border-b border-[var(--cep-border-subtle)] last:border-b-0 min-h-[30px] hover:bg-[var(--cep-surface-alt)]/70 transition-colors`}
    >
      <div className="col-span-5 px-3 py-1.5 text-[11.5px] text-[var(--cep-text-muted)] truncate flex items-center">
        {label}
      </div>
      <div
        className={`col-span-7 flex items-center justify-between gap-2 px-3 py-1.5 text-[12px] text-[var(--cep-text)] min-w-0 ${
          mono ? 'font-mono-tech tabular-nums' : 'font-medium'
        }`}
      >
        <span className={wrap ? '[overflow-wrap:anywhere] leading-[16px]' : 'truncate'}>{value}</span>
        {unit ? (
          <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)] shrink-0">
            {unit}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  widthClass?: string;
  render: (row: T) => React.ReactNode;
}

export function DensityDataTable<T extends { id: string }>({
  columns,
  rows,
  selectedId,
  onSelectRow,
  emptyTitle = 'No records available',
  emptyDescription = 'Add a record to populate this engineering table.',
  emptyAction,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  selectedId?: string | null;
  onSelectRow?: (row: T) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}) {
  if (rows.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-5 py-9 text-center rounded-[6px]"
        style={{ boxShadow: 'var(--cep-shadow-card)' }}
      >
        <p className="text-[13px] font-semibold text-[var(--cep-text)]">{emptyTitle}</p>
        <p className="text-[12px] text-[var(--cep-text-muted)] max-w-md">{emptyDescription}</p>
        {emptyAction ? <div className="mt-1">{emptyAction}</div> : null}
      </div>
    );
  }

  return (
    <div
      className="w-full overflow-x-auto border border-[var(--cep-border)] rounded-[6px] bg-[var(--cep-surface)]"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="h-8 bg-[var(--cep-header-row)] border-b border-[var(--cep-border)]">
            {columns.map((col) => (
              <th
                key={col.key}
                className={`label-caps px-3 py-1.5 text-[var(--cep-text-muted)] whitespace-nowrap ${
                  col.align === 'right' ? 'text-right' : 'text-left'
                } ${col.widthClass ?? ''}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--cep-border-subtle)]">
          {rows.map((row, idx) => {
            const isSelected = selectedId === row.id;
            const stripe = idx % 2 === 0 ? 'bg-[var(--cep-surface)]' : 'bg-[var(--cep-surface-alt)]/55';
            return (
              <tr
                key={row.id}
                onClick={onSelectRow ? () => onSelectRow(row) : undefined}
                className={`h-[34px] transition-colors ${
                  onSelectRow ? 'cursor-pointer hover:bg-[var(--cep-surface-elevated)]/75' : ''
                } ${isSelected ? 'bg-[var(--cep-vector-bg)]' : stripe}`}
                style={
                  isSelected
                    ? { boxShadow: 'inset 2px 0 0 var(--cep-vector)' }
                    : undefined
                }
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-3 py-1.5 text-[12.5px] leading-[17px] text-[var(--cep-text)] ${
                      col.align === 'right'
                        ? 'text-right font-mono-tech text-[12px] tabular-nums'
                        : 'text-left tabular-nums'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  subtext,
  accent = 'neutral',
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  subtext?: string;
  accent?: PillTone;
}) {
  const accentText: Record<PillTone, string> = {
    vector: 'text-[var(--cep-vector)]',
    ok: 'text-[var(--cep-ok)]',
    warn: 'text-[var(--cep-warn)]',
    err: 'text-[var(--cep-err)]',
    neutral: 'text-[var(--cep-text)]',
  };
  const note = sub ?? subtext;

  return (
    <div
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] px-3.5 py-2.5 flex flex-col justify-between gap-1"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      <span className="label-caps text-[var(--cep-text-muted)]">{label}</span>
      <div
        className={`font-display text-[19px] leading-[24px] font-semibold tabular-nums tracking-[-0.02em] ${accentText[accent]}`}
      >
        {value}
      </div>
      {note ? (
        <div className="text-[11.5px] text-[var(--cep-text-muted)] truncate">{note}</div>
      ) : null}
    </div>
  );
}
