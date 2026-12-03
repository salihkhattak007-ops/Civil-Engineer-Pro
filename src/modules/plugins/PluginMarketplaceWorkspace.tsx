import React, { useMemo, useState } from 'react';
import { Blocks, Plus, Power, ShieldCheck } from 'lucide-react';
import {
  CommandButton,
  KpiCard,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

export function PluginMarketplaceWorkspace() {
  const { snapshot, activeUser, togglePlugin, registerPlugin } = useAppState();

  const [pluginKey, setPluginKey] = useState('');
  const [name, setName] = useState('');
  const [versionLabel, setVersionLabel] = useState('1.0.0');
  const [category, setCategory] = useState('Structural & Geotech');
  const [description, setDescription] = useState('');
  const [permissionsCsv, setPermissionsCsv] = useState('calc:read, export:csv');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const canManage = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const plugins = snapshot?.plugins ?? [];

  const stats = useMemo(() => {
    const enabled = plugins.filter((p) => p.enabled).length;
    const distinctPerms = new Set(plugins.flatMap((p) => p.permissions)).size;
    return { total: plugins.length, enabled, disabled: plugins.length - enabled, distinctPerms };
  }, [plugins]);

  const handleToggle = async (pluginId: string) => {
    setErrMsg(null);
    setFeedback(null);
    try {
      const updated = await togglePlugin(pluginId);
      setFeedback(`${updated.name} (${updated.pluginKey}) ${updated.enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to toggle plugin.');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedback(null);
    try {
      const permissions = permissionsCsv
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const created = await registerPlugin({
        pluginKey,
        name,
        versionLabel,
        category,
        description,
        permissions,
      });
      setFeedback(`Registered plugin manifest '${created.name}' (${created.pluginKey} v${created.versionLabel}).`);
      setPluginKey('');
      setName('');
      setDescription('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to register plugin manifest.');
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="border-b border-[var(--cep-border)] pb-3">
        <div className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--cep-vector)]">
          Module 24 · Sandboxed Engineering Extensions &amp; Capability Manifests
        </div>
        <h1 className="text-[20px] font-bold text-[var(--cep-text)]">Plugin Marketplace</h1>
        <p className="text-[12px] text-[var(--cep-muted)]">
          Manage installed engineering calculators, CAD/GIS bridges, and custom extension manifests with explicit capability permission scopes.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard label="Installed Plugins" value={stats.total} sub="Workspace & cloud registry" accent="vector" />
        <KpiCard label="Active Extensions" value={stats.enabled} sub="Enabled in runtime" accent="ok" />
        <KpiCard label="Paused" value={stats.disabled} sub="Disabled by engineer" />
        <KpiCard label="Declared Scopes" value={stats.distinctPerms} sub="Unique capability tokens" />
      </div>

      {errMsg && (
        <div className="text-[11px] text-[var(--cep-danger)] bg-[var(--cep-danger)]/10 border border-[var(--cep-danger)]/40 rounded-[3px] px-3 py-2">
          {errMsg}
        </div>
      )}
      {feedback && (
        <div className="text-[11px] text-[var(--cep-ok)] bg-[var(--cep-ok)]/10 border border-[var(--cep-ok)]/40 rounded-[3px] px-3 py-2">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3 content-start">
          {plugins.map((plg) => (
            <div
              key={plg.id}
              className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Blocks size={15} className="text-[var(--cep-vector)] shrink-0" />
                    <div>
                      <h2 className="text-[13px] font-bold text-[var(--cep-text)]">{plg.name}</h2>
                      <div className="font-mono-tech text-[10px] text-[var(--cep-muted)]">
                        {plg.pluginKey} · v{plg.versionLabel}
                      </div>
                    </div>
                  </div>
                  <StatusPill tone={plg.enabled ? 'ok' : 'neutral'}>
                    {plg.enabled ? 'ENABLED' : 'DISABLED'}
                  </StatusPill>
                </div>

                <div className="text-[11px] font-mono-tech text-[var(--cep-vector)]">
                  {plg.category} · Author: {plg.author}
                </div>

                <p className="text-[12px] text-[var(--cep-muted)] leading-relaxed">
                  {plg.description}
                </p>

                <div className="flex flex-wrap items-center gap-1">
                  <ShieldCheck size={12} className="text-[var(--cep-muted)] mr-0.5" />
                  {plg.permissions.map((perm) => (
                    <span
                      key={perm}
                      className="px-1.5 py-0.5 rounded-[2px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] font-mono-tech text-[10px] text-[var(--cep-text)]"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--cep-border)] flex justify-end">
                <CommandButton
                  variant={plg.enabled ? 'ghost' : 'secondary'}
                  disabled={!canManage}
                  onClick={() => void handleToggle(plg.id)}
                >
                  <Power size={11} /> {plg.enabled ? 'Disable Plugin' : 'Enable Plugin'}
                </CommandButton>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleRegister}
          className="xl:col-span-4 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-3 h-fit"
        >
          <div className="flex items-center gap-2">
            <Plus size={14} className="text-[var(--cep-vector)]" />
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em]">
              Register Custom Manifest
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
                Plugin Key
              </label>
              <input
                type="text"
                value={pluginKey}
                onChange={(e) => setPluginKey(e.target.value)}
                placeholder="cep.seismic.pbc"
                className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-tech"
                required
              />
            </div>
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
                Version
              </label>
              <input
                type="text"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-tech"
                required
              />
            </div>
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Display Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., PBC Seismic Zone Helper"
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
              required
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Category
            </label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Declared Permissions (comma-separated)
            </label>
            <input
              type="text"
              value={permissionsCsv}
              onChange={(e) => setPermissionsCsv(e.target.value)}
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-tech"
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Extension scope, inputs, and deterministic outputs..."
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
              required
            />
          </div>

          <CommandButton type="submit" disabled={!canManage} className="w-full justify-center">
            <Plus size={12} /> Install Plugin Manifest
          </CommandButton>
        </form>
      </div>
    </div>
  );
}
