import type { UserProfile, UserRole } from '../types/domain';

export type Permission =
  | 'project:create'
  | 'project:edit'
  | 'project:delete'
  | 'boq:edit'
  | 'calc:run'
  | 'calc:save'
  | 'doc:approve'
  | 'rate_analysis:approve'
  | 'agent:approve'
  | 'settings:manage'
  | 'backup:restore';

export const ROLE_LABELS: Record<UserRole, string> = {
  principal_engineer: 'Principal Civil Engineer',
  quantity_surveyor: 'Senior Quantity Surveyor',
  land_surveyor: 'Lead Land Surveyor',
  qaqc_inspector: 'QA/QC & HSE Inspector',
  viewer: 'Read-Only Observer',
};

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  principal_engineer: new Set<Permission>([
    'project:create',
    'project:edit',
    'project:delete',
    'boq:edit',
    'calc:run',
    'calc:save',
    'doc:approve',
    'rate_analysis:approve',
    'agent:approve',
    'settings:manage',
    'backup:restore',
  ]),
  quantity_surveyor: new Set<Permission>([
    'project:create',
    'project:edit',
    'boq:edit',
    'calc:run',
    'calc:save',
    'doc:approve',
  ]),
  land_surveyor: new Set<Permission>([
    'project:edit',
    'calc:run',
    'calc:save',
  ]),
  qaqc_inspector: new Set<Permission>([
    'calc:run',
    'calc:save',
    'doc:approve',
  ]),
  viewer: new Set<Permission>(['calc:run']),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getRolePermissions(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateProjectInput(input: {
  code: string;
  name: string;
  contractAmount: number;
  budget: number;
  startDate: string;
  completionDate: string;
}): string[] {
  const errors: string[] = [];
  if (!input.code.trim()) errors.push('Project code is required.');
  if (!input.name.trim() || input.name.trim().length < 3) {
    errors.push('Project name must be at least 3 characters.');
  }
  if (!Number.isFinite(input.contractAmount) || input.contractAmount < 0) {
    errors.push('Contract amount must be a non-negative number.');
  }
  if (!Number.isFinite(input.budget) || input.budget < 0) {
    errors.push('Budget must be a non-negative number.');
  }
  const start = input.startDate.trim();
  const finish = input.completionDate.trim();
  const startValid = start.length > 0 && isValidIsoCalendarDate(start);
  const finishValid = finish.length > 0 && isValidIsoCalendarDate(finish);

  if (!start) {
    errors.push('Start date is required.');
  } else if (!startValid) {
    errors.push('Start date must be a valid YYYY-MM-DD date.');
  }
  if (!finish) {
    errors.push('Finish date is required.');
  } else if (!finishValid) {
    errors.push('Finish date must be a valid YYYY-MM-DD date.');
  }
  if (startValid && finishValid && finish < start) {
    errors.push('Finish date cannot be earlier than start date.');
  }
  return errors;
}

export function createDefaultUsers(now: string): UserProfile[] {
  return [
    {
      id: 'user-principal-01',
      name: 'Engr. Tariq Mahmood, PE',
      email: 'salihkhattak007@gmail.com',
      role: 'principal_engineer',
      licenseNo: 'PEC-CIVIL-18492',
      organization: 'Khattak Civil & Infrastructure Partners',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'user-qs-01',
      name: 'Ayesha Siddiqui, MRICS',
      email: 'qs.lead@cep-workspace.local',
      role: 'quantity_surveyor',
      licenseNo: 'QS-PCATP-4410',
      organization: 'Khattak Civil & Infrastructure Partners',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'user-viewer-01',
      name: 'Client Representative',
      email: 'observer@cep-workspace.local',
      role: 'viewer',
      licenseNo: 'CLIENT-EXT',
      organization: 'Provincial Highway Authority',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
  ];
}
