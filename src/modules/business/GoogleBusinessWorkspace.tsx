import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Link2,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  KpiCard,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { summarizeBusinessAndCashflow } from '../../engineering/ecosystem';
import {
  buildGbpProfileRefNo,
  buildGoogleBusinessFinderLinks,
  formatGbpProfileNotes,
  parseGbpProfileNotes,
  parseGoogleBusinessUrl,
  sanitizeExternalHttpsUrl,
} from '../../engineering/googleBusiness';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { BusinessEntryRecord } from '../../types/domain';

interface GbpConnectorStatus {
  mode: string;
  configured: boolean;
  geminiLookupAvailable?: boolean;
  note: string;
  requiredScopes: string[];
  checkedAt: string;
}

interface SearchGroundCandidate {
  title: string;
  url: string;
}

export function GoogleBusinessWorkspace() {
  const {
    snapshot,
    activeProject,
    activeUser,
    createBusinessEntry,
    updateBusinessEntry,
    deleteBusinessEntry,
  } = useAppState();

  const [connectorStatus, setConnectorStatus] = useState<GbpConnectorStatus | null>(null);

  // Business Finder & Link State
  const [searchName, setSearchName] = useState('');
  const [searchCity, setSearchCity] = useState('');
  const [pastedUrl, setPastedUrl] = useState('');
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [searchSummary, setSearchSummary] = useState('');
  const [searchCandidates, setSearchCandidates] = useState<SearchGroundCandidate[]>([]);
  const [searchNote, setSearchNote] = useState<string | null>(null);

  // Link Profile Form State
  const [profileName, setProfileName] = useState('');
  const [profileAddress, setProfileAddress] = useState('');
  const [profileCategory, setProfileCategory] = useState('Civil Engineering Consultant');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileWebsite, setProfileWebsite] = useState('');
  const [profileUrl, setProfileUrl] = useState('');
  const [profileSource, setProfileSource] = useState<'oauth-api' | 'google-search' | 'manual-link'>(
    'manual-link'
  );
  const [profileLocResource, setProfileLocResource] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Active Linked Profile Selection
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  // Draft Composer State
  const [kind, setKind] = useState<'GBP_POST' | 'GBP_REPLY'>('GBP_POST');
  const [refNo, setRefNo] = useState('GBP-POST-03');
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [notes, setNotes] = useState('');
  const [approveTarget, setApproveTarget] = useState<BusinessEntryRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessEntryRecord | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  useEffect(() => {
    let mounted = true;
    fetch('/api/connectors/google-business/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data) setConnectorStatus(data);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const linkedProfiles = useMemo(
    () => (snapshot?.businessEntries ?? []).filter((e) => e.kind === 'GBP_PROFILE'),
    [snapshot?.businessEntries]
  );

  const activeLinkedProfile = useMemo(() => {
    if (linkedProfiles.length === 0) return null;
    if (selectedProfileId) {
      const explicit = linkedProfiles.find((p) => p.id === selectedProfileId);
      if (explicit) return explicit;
    }
    return linkedProfiles.find((p) => p.status === 'Ready') ?? linkedProfiles[0];
  }, [linkedProfiles, selectedProfileId]);

  const activeProfileMeta = useMemo(
    () => (activeLinkedProfile ? parseGbpProfileNotes(activeLinkedProfile.notes) : null),
    [activeLinkedProfile]
  );

  useEffect(() => {
    if (activeLinkedProfile) {
      setCounterparty(
        activeLinkedProfile.counterparty
          ? `${activeLinkedProfile.title} (${activeLinkedProfile.counterparty})`
          : activeLinkedProfile.title
      );
    } else if (activeProject?.consultantName && !counterparty) {
      setCounterparty(activeProject.consultantName);
    }
  }, [activeLinkedProfile, activeProject?.consultantName]);

  const gbpEntries = useMemo(
    () =>
      (snapshot?.businessEntries ?? []).filter(
        (e) => e.kind === 'GBP_POST' || e.kind === 'GBP_REPLY'
      ),
    [snapshot?.businessEntries]
  );

  const summary = useMemo(
    () => summarizeBusinessAndCashflow(snapshot?.businessEntries ?? []),
    [snapshot?.businessEntries]
  );

  const finderLinks = useMemo(
    () =>
      buildGoogleBusinessFinderLinks(
        searchName || profileName || activeLinkedProfile?.title || activeProject?.consultantName || '',
        searchCity || profileAddress || activeLinkedProfile?.counterparty || '',
        profileUrl || activeProfileMeta?.profileUrl || undefined
      ),
    [
      searchName,
      profileName,
      activeLinkedProfile,
      activeProject?.consultantName,
      searchCity,
      profileAddress,
      profileUrl,
      activeProfileMeta?.profileUrl,
    ]
  );

  const handleParsePastedUrl = (value: string) => {
    setPastedUrl(value);
    const parsed = parseGoogleBusinessUrl(value);
    if (parsed.valid) {
      setProfileUrl(parsed.normalizedUrl);
      if (parsed.extractedName && !profileName.trim()) {
        setProfileName(parsed.extractedName);
      }
      if (parsed.placeId) {
        setProfileLocResource(`place_id:${parsed.placeId}`);
      } else if (parsed.cid) {
        setProfileLocResource(`cid:${parsed.cid}`);
      }
    }
  };

  const handleFindOnGoogle = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setSearchNote(null);
    setSearchSummary('');
    setSearchCandidates([]);

    const query = searchName.trim() || profileName.trim();
    if (query.length < 2) {
      setErrMsg('Enter your business name (at least 2 characters) to search.');
      return;
    }

    setSearchingWeb(true);
    try {
      const res = await fetch('/api/connectors/google-business/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, city: searchCity.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        summary?: string;
        candidates?: SearchGroundCandidate[];
        note?: string;
        error?: string;
      };
      if (!res.ok || data.ok === false) {
        setErrMsg(data.error || 'Business lookup request failed.');
      } else {
        setSearchSummary(data.summary ?? '');
        setSearchCandidates(data.candidates ?? []);
        setSearchNote(
          data.note ||
            ((data.candidates?.length ?? 0) > 0
              ? `Found ${data.candidates?.length} live Google Search result(s) for "${query}".`
              : 'Use the direct Google Search / Google Business Manager links below to verify and copy your listing URL.')
        );
        if (!profileName.trim()) setProfileName(query);
        if (!profileAddress.trim() && searchCity.trim()) setProfileAddress(searchCity.trim());
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to reach business lookup endpoint.');
    } finally {
      setSearchingWeb(false);
    }
  };

  const persistLinkedProfile = async (input: {
    name: string;
    address: string;
    category: string;
    phone: string;
    website: string;
    url: string;
    locationResourceName?: string;
    source: 'oauth-api' | 'google-search' | 'manual-link';
  }) => {
    setErrMsg(null);
    setFeedbackMsg(null);
    if (input.name.trim().length < 2) {
      setErrMsg('Business Name must be at least 2 characters.');
      return;
    }

    setSavingProfile(true);
    try {
      const ref = buildGbpProfileRefNo(input.name, linkedProfiles.length + 1);
      const formattedNotes = formatGbpProfileNotes({
        category: input.category,
        phone: input.phone,
        website: input.website,
        profileUrl: input.url,
        locationResourceName: input.locationResourceName,
        source: input.source,
      });

      const created = await createBusinessEntry({
        projectId: activeProject?.id,
        refNo: ref,
        kind: 'GBP_PROFILE',
        title: input.name.trim(),
        counterparty: input.address.trim() || 'Primary Location',
        amount: 0,
        status: 'Ready',
        notes: formattedNotes,
      });

      // Keep single clear primary Ready profile
      for (const existing of linkedProfiles) {
        if (existing.id !== created.id && existing.status === 'Ready') {
          await updateBusinessEntry(existing.id, { status: 'Draft' });
        }
      }

      setSelectedProfileId(created.id);
      setCounterparty(
        created.counterparty ? `${created.title} (${created.counterparty})` : created.title
      );
      setFeedbackMsg(
        `Linked "${created.title}" to Google Business Profile workspace (saved in local IndexedDB).`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save linked business profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveProfileForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistLinkedProfile({
      name: profileName,
      address: profileAddress,
      category: profileCategory,
      phone: profilePhone,
      website: profileWebsite,
      url: profileUrl,
      locationResourceName: profileLocResource,
      source: profileSource,
    });
  };

  const handleSetActiveProfile = async (profile: BusinessEntryRecord) => {
    setSelectedProfileId(profile.id);
    setFeedbackMsg(`Active Google Business Profile switched to "${profile.title}".`);
    if (canSave && profile.status !== 'Ready') {
      await updateBusinessEntry(profile.id, { status: 'Ready' });
      for (const other of linkedProfiles) {
        if (other.id !== profile.id && other.status === 'Ready') {
          await updateBusinessEntry(other.id, { status: 'Draft' });
        }
      }
    }
  };

  const handleDraftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedbackMsg(null);
    try {
      const targetProfile =
        counterparty.trim() ||
        (activeLinkedProfile
          ? `${activeLinkedProfile.title} (${activeLinkedProfile.counterparty})`
          : 'Unlinked Business Profile');
      await createBusinessEntry({
        projectId: activeProject?.id,
        refNo,
        kind,
        title,
        counterparty: targetProfile,
        amount: 0,
        status: 'Pending Approval',
        notes,
      });
      setTitle('');
      setNotes('');
      setFeedbackMsg(`Staged ${kind} draft "${refNo}" for "${targetProfile}".`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to stage GBP draft.');
    }
  };

  const columns: TableColumn<BusinessEntryRecord>[] = [
    { key: 'ref', header: 'Draft ID', render: (r) => <span className="text-[var(--cep-vector)]">{r.refNo}</span> },
    { key: 'kind', header: 'Channel', render: (r) => <StatusPill tone="neutral">{r.kind}</StatusPill> },
    { key: 'title', header: 'Headline / Context', render: (r) => <span className="font-sans text-[12px] font-medium">{r.title}</span> },
    {
      key: 'target',
      header: 'Linked Profile',
      render: (r) => <span className="font-sans text-[11px] text-[var(--cep-text-secondary)]">{r.counterparty}</span>,
    },
    {
      key: 'status',
      header: 'Approval State',
      render: (r) => (
        <StatusPill
          tone={r.status === 'Ready' ? 'ok' : r.status === 'Pending Approval' ? 'warn' : 'neutral'}
        >
          {r.status}
        </StatusPill>
      ),
    },
    {
      key: 'actions',
      header: 'Gate',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          {canSave && r.status !== 'Ready' ? (
            <button
              type="button"
              title="Human confirmation gate: mark ready"
              aria-label={`Approve GBP draft ${r.refNo}`}
              onClick={(e) => {
                e.stopPropagation();
                setApproveTarget(r);
              }}
              className="p-1 text-[var(--cep-ok)] hover:opacity-80 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {canSave ? (
            <button
              type="button"
              aria-label={`Delete GBP draft ${r.refNo}`}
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

  const isOAuthConnected = Boolean(connectorStatus?.configured);

  return (
    <div className="p-3 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
        <div>
          <p className="label-caps text-[var(--cep-vector)]">Module 19 · Google Business Profile</p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Find, Link &amp; Manage Your Google Business Profile
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone={activeLinkedProfile ? 'ok' : 'warn'}>
            {activeLinkedProfile ? `Linked: ${activeLinkedProfile.title}` : 'No Business Linked'}
          </StatusPill>
          <StatusPill tone={isOAuthConnected ? 'ok' : 'vector'}>
            {connectorStatus?.configured ? 'OAuth Configured' : 'Finder & Draft Mode'}
          </StatusPill>
        </div>
      </div>

      {/* Active Business Profile Banner */}
      <section
        aria-label="Active Linked Google Business Profile"
        className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px] flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Building2 className="h-4 w-4 text-[var(--cep-vector)] shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            {activeLinkedProfile ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-[var(--cep-text)]">
                    {activeLinkedProfile.title}
                  </span>
                  <StatusPill tone={activeLinkedProfile.syncState === 'synced' ? 'ok' : 'warn'}>
                    {activeLinkedProfile.syncState === 'synced' ? 'Synced' : 'Pending Sync'}
                  </StatusPill>
                  {activeProfileMeta?.category ? (
                    <span className="font-mono-tech text-[10px] text-[var(--cep-vector)]">
                      {activeProfileMeta.category}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--cep-text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-[var(--cep-text-muted)]" />
                    {activeLinkedProfile.counterparty}
                  </span>
                  {activeProfileMeta?.phone ? (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3 text-[var(--cep-text-muted)]" />
                      {activeProfileMeta.phone}
                    </span>
                  ) : null}
                  {activeProfileMeta?.website ? (
                    <a
                      href={sanitizeExternalHttpsUrl(activeProfileMeta.website) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--cep-vector)] hover:underline"
                    >
                      <Globe className="h-3 w-3" />
                      Website
                    </a>
                  ) : null}
                </div>
              </>
            ) : (
              <div>
                <p className="text-[12px] font-medium text-[var(--cep-text)]">
                  Your Google Business Profile is not linked yet.
                </p>
                <p className="text-[11px] text-[var(--cep-text-muted)]">
                  Search your business below, connect your Google Account, or paste your Google Maps / Business link to bind your real listing.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeProfileMeta?.profileUrl &&
          sanitizeExternalHttpsUrl(activeProfileMeta.profileUrl) ? (
            <a
              href={sanitizeExternalHttpsUrl(activeProfileMeta.profileUrl)!}
              target="_blank"
              rel="noopener noreferrer"
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-vector)] bg-[var(--cep-vector-bg)] text-[11px] font-mono-tech text-[var(--cep-vector)] hover:opacity-90"
            >
              <ExternalLink className="h-3 w-3" />
              Open My Profile
            </a>
          ) : null}
          <a
            href={finderLinks.gbpManagerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[11px] font-mono-tech text-[var(--cep-text)] hover:border-[var(--cep-vector)]"
          >
            <ExternalLink className="h-3 w-3 text-[var(--cep-vector)]" />
            Google Business Manager
          </a>
        </div>
      </section>

      {errMsg ? (
        <div
          role="alert"
          className="border border-[var(--cep-err)] bg-red-950/20 px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-err)]"
        >
          {errMsg}
        </div>
      ) : null}
      {feedbackMsg ? (
        <div className="border border-[var(--cep-ok)] bg-emerald-950/20 px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-ok)]">
          {feedbackMsg}
        </div>
      ) : null}

      {/* Find & Connect My Google Business Panel */}
      <section
        aria-label="Find and Connect Google Business Profile"
        className="grid grid-cols-1 xl:grid-cols-2 gap-3"
      >
        {/* Column 1: Search & Business Profile Finder */}
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="label-caps text-[var(--cep-vector)]">Step 1 · Find Your Business</p>
              <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                Search Google or Open Business Manager
              </h2>
            </div>
          </div>

          <form onSubmit={(e) => void handleFindOnGoogle(e)} className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="gbp-search-name"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Your Business Name
                </label>
                <input
                  id="gbp-search-name"
                  type="text"
                  value={searchName}
                  onChange={(e) => setSearchName(e.target.value)}
                  placeholder="e.g., Khattak Civil Consultants"
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
              <div>
                <label
                  htmlFor="gbp-search-city"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  City / Area
                </label>
                <input
                  id="gbp-search-city"
                  type="text"
                  value={searchCity}
                  onChange={(e) => setSearchCity(e.target.value)}
                  placeholder="e.g., Peshawar, Islamabad"
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <CommandButton type="submit" variant="secondary" size="sm" disabled={searchingWeb}>
                <Search className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                {searchingWeb ? 'Searching Google…' : 'Search My Business'}
              </CommandButton>

              <a
                href={finderLinks.googleSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[11px] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-text)]"
              >
                <ExternalLink className="h-3 w-3 text-[var(--cep-vector)]" />
                Open in Google Search
              </a>

              <a
                href={finderLinks.googleMapsSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[11px] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-text)]"
              >
                <ExternalLink className="h-3 w-3 text-[var(--cep-vector)]" />
                Find on Google Maps
              </a>

              <a
                href={finderLinks.createProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[11px] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-text)]"
              >
                <Plus className="h-3 w-3 text-[var(--cep-ok)]" />
                Create / Claim Listing
              </a>
            </div>
          </form>

          {searchNote ? (
            <p className="text-[11px] text-[var(--cep-text-muted)]">{searchNote}</p>
          ) : null}

          {searchSummary ? (
            <div className="border border-[var(--cep-border)] bg-[var(--cep-bg)] p-2.5 rounded-[4px] text-[11px] text-[var(--cep-text-secondary)] whitespace-pre-wrap max-h-36 overflow-y-auto">
              {searchSummary}
            </div>
          ) : null}

          {searchCandidates.length > 0 ? (
            <div className="space-y-1">
              <p className="label-caps text-[var(--cep-text-muted)]">
                Search Results — Click to Prefill Profile Link
              </p>
              <div className="divide-y divide-[var(--cep-border-subtle)] border border-[var(--cep-border)] rounded-[4px] max-h-40 overflow-y-auto">
                {searchCandidates.map((item, idx) => (
                  <div
                    key={`${item.url}-${idx}`}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-[var(--cep-bg)]"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[var(--cep-text)] truncate">
                        {item.title}
                      </p>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] font-mono-tech text-[var(--cep-vector)] hover:underline truncate block"
                      >
                        {item.url}
                      </a>
                    </div>
                    <CommandButton
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setProfileName(searchName.trim() || item.title);
                        setProfileAddress(searchCity.trim());
                        setProfileUrl(item.url);
                        setProfileSource('google-search');
                      }}
                    >
                      Select
                    </CommandButton>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Column 2: Paste Share URL & Save / Manage Linked Profiles */}
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-3">
          <div>
            <p className="label-caps text-[var(--cep-vector)]">Step 2 · Link &amp; Save Profile</p>
            <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
              Bind Your Google Business Profile URL or Details
            </h2>
          </div>

          <form onSubmit={(e) => void handleSaveProfileForm(e)} className="space-y-2">
            <div>
              <label
                htmlFor="gbp-paste-url"
                className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
              >
                Paste Google Business / Maps Share Link (Auto-Extracts Name &amp; Place ID)
              </label>
              <input
                id="gbp-paste-url"
                type="url"
                value={pastedUrl}
                onChange={(e) => handleParsePastedUrl(e.target.value)}
                placeholder="https://maps.google.com/?q=Your+Business+Name or share.google/..."
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="gbp-profile-name"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Business Name *
                </label>
                <input
                  id="gbp-profile-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Exact name on Google Business"
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
              <div>
                <label
                  htmlFor="gbp-profile-address"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  City / Address *
                </label>
                <input
                  id="gbp-profile-address"
                  type="text"
                  value={profileAddress}
                  onChange={(e) => setProfileAddress(e.target.value)}
                  placeholder="City, district, or street address"
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="gbp-profile-category"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Category
                </label>
                <input
                  id="gbp-profile-category"
                  type="text"
                  value={profileCategory}
                  onChange={(e) => setProfileCategory(e.target.value)}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
              <div>
                <label
                  htmlFor="gbp-profile-phone"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Phone
                </label>
                <input
                  id="gbp-profile-phone"
                  type="text"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="+92..."
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="gbp-profile-website"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Website
                </label>
                <input
                  id="gbp-profile-website"
                  type="text"
                  value={profileWebsite}
                  onChange={(e) => setProfileWebsite(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
              <div>
                <label
                  htmlFor="gbp-profile-url"
                  className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
                >
                  Google Business / Maps Profile URL
                </label>
                <input
                  id="gbp-profile-url"
                  type="text"
                  value={profileUrl}
                  onChange={(e) => setProfileUrl(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
                />
              </div>
            </div>

            <CommandButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={!canSave || savingProfile}
            >
              <Link2 className="h-3.5 w-3.5" />
              {savingProfile ? 'Saving Profile…' : 'Save & Link My Business Profile'}
            </CommandButton>
          </form>

          {linkedProfiles.length > 0 ? (
            <div className="space-y-1.5 pt-1 border-t border-[var(--cep-border-subtle)]">
              <p className="label-caps text-[var(--cep-text-muted)]">
                Saved Business Profiles ({linkedProfiles.length})
              </p>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {linkedProfiles.map((prof) => {
                  const isActive = activeLinkedProfile?.id === prof.id;
                  const meta = parseGbpProfileNotes(prof.notes);
                  const externalUrl = sanitizeExternalHttpsUrl(meta.profileUrl);
                  return (
                    <div
                      key={prof.id}
                      className={`px-2.5 py-1.5 rounded-[4px] border flex flex-wrap items-center justify-between gap-2 ${
                        isActive
                          ? 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)]'
                          : 'border-[var(--cep-border)] bg-[var(--cep-bg)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] font-medium text-[var(--cep-text)] truncate">
                            {prof.title}
                          </span>
                          <StatusPill tone={isActive ? 'ok' : 'neutral'}>
                            {isActive ? 'Active' : 'Saved'}
                          </StatusPill>
                        </div>
                        <p className="text-[10px] text-[var(--cep-text-muted)] truncate">
                          {prof.counterparty}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {!isActive ? (
                          <CommandButton
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleSetActiveProfile(prof)}
                          >
                            Use Profile
                          </CommandButton>
                        ) : null}
                        {externalUrl ? (
                          <a
                            href={externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${prof.title} profile link`}
                            className="p-1 text-[var(--cep-vector)] hover:opacity-80"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                        {canSave ? (
                          <button
                            type="button"
                            aria-label={`Remove linked profile ${prof.title}`}
                            onClick={() => setDeleteTarget(prof)}
                            className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-3 gap-2">
        <KpiCard label="Drafts" value={String(summary.gbpDraftCount)} subtext="Initial copywriting" />
        <KpiCard
          label="Pending Approval"
          value={String(summary.gbpPendingApprovalCount)}
          subtext="Requires human sign-off"
          accent="warn"
        />
        <KpiCard
          label="Approved / Ready"
          value={String(summary.gbpReadyCount)}
          subtext="Cleared for external publish"
          accent="ok"
        />
      </div>

      {/* Posts & Review Replies Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        <form
          onSubmit={(e) => void handleDraftSubmit(e)}
          className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 rounded-[4px] space-y-2.5"
        >
          <p className="label-caps text-[var(--cep-text-muted)]">Compose Post / Review Reply Draft</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="gbp-draft-ref"
                className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
              >
                Draft ID
              </label>
              <input
                id="gbp-draft-ref"
                type="text"
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                required
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              />
            </div>
            <div>
              <label
                htmlFor="gbp-draft-kind"
                className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
              >
                Type
              </label>
              <select
                id="gbp-draft-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as 'GBP_POST' | 'GBP_REPLY')}
                className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
              >
                <option value="GBP_POST">Practice Update Post</option>
                <option value="GBP_REPLY">Client Review Reply</option>
              </select>
            </div>
          </div>
          <div>
            <label
              htmlFor="gbp-draft-title"
              className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
            >
              Headline / Review Target
            </label>
            <input
              id="gbp-draft-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Bridge Abutment Quality Milestone"
              required
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div>
            <label
              htmlFor="gbp-draft-target"
              className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
            >
              Target Business Profile / Reviewer
            </label>
            <input
              id="gbp-draft-target"
              type="text"
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder="Link your Business Profile above or type target"
              className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <div>
            <label
              htmlFor="gbp-draft-body"
              className="block text-[11px] text-[var(--cep-text-secondary)] mb-1"
            >
              Draft Body Copy
            </label>
            <textarea
              id="gbp-draft-body"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Never auto-published without explicit human confirmation..."
              className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] text-[12px]"
            />
          </div>
          <CommandButton type="submit" variant="primary" size="sm" disabled={!canSave}>
            <Plus className="h-3.5 w-3.5" />
            Stage for Human Approval
          </CommandButton>
        </form>

        <div className="xl:col-span-2 space-y-2">
          <div className="flex items-center gap-2 text-[11px] text-[var(--cep-text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            <span>
              Every external post or review reply targets your linked profile and requires explicit human confirmation before Ready state.
            </span>
          </div>
          <DensityDataTable
            columns={columns}
            rows={gbpEntries}
            emptyTitle="No GBP drafts queued"
            emptyDescription="Create a practice milestone post or review reply draft."
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(approveTarget)}
        title="Confirm Human Approval Gate"
        description={`Confirm that "${approveTarget?.title ?? ''}" for "${approveTarget?.counterparty ?? ''}" has been reviewed by a Principal Engineer and is approved as Ready?`}
        confirmLabel="Approve as Ready"
        onCancel={() => setApproveTarget(null)}
        onConfirm={() => {
          if (approveTarget) {
            void updateBusinessEntry(approveTarget.id, { status: 'Ready' }).then(() =>
              setApproveTarget(null)
            );
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'GBP_PROFILE' ? 'Unlink Business Profile' : 'Delete Draft'}
        description={
          deleteTarget?.kind === 'GBP_PROFILE'
            ? `Remove linked business profile "${deleteTarget.title}" (${deleteTarget.refNo})?`
            : `Delete draft ${deleteTarget?.refNo ?? ''}?`
        }
        confirmLabel={deleteTarget?.kind === 'GBP_PROFILE' ? 'Remove Profile' : 'Delete'}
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
