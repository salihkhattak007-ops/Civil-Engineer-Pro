import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  Calculator,
  FileText,
  Sliders,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { BoqFileImportPanel } from './BoqFileImportPanel';
import type { ImportedBoqItem } from '../../engineering/boqFileImport';
import {
  CommandButton,
  DensityDataTable,
  StatusPill,
  type PillTone,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { validateBoqItemInput } from '../../services/domainValidators';
import { hasPermission } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type {
  BOQItemRecord,
  MRSRateRecord,
  RateSource,
  RateAnalysisRecord,
  RateAnalysisResourceEntry,
  RateAnalysisComponent,
  NSILifecycleStatus,
} from '../../types/domain';
import { evaluateRateAnalysis } from '../../engineering/rateAnalysis';
import { summarizeBoqValuation } from '../../engineering/quantitySurveying';

function syncTone(syncState: BOQItemRecord['syncState']): PillTone {
  if (syncState === 'synced') return 'ok';
  if (syncState === 'conflict') return 'err';
  return 'warn';
}

function verificationTone(status: RateSource): PillTone {
  if (status === 'Verified Official MRS Rate') return 'ok';
  if (status === 'Imported — Not Verified') return 'warn';
  if (status === 'Rejected' || status === 'Superseded') return 'err';
  return 'neutral';
}

function nsiLifecycleTone(status: NSILifecycleStatus): PillTone {
  if (status === 'Approved') return 'ok';
  if (status === 'Submitted for Review' || status === 'Analysis in Progress') return 'warn';
  if (status === 'Rejected' || status === 'Superseded') return 'err';
  return 'neutral';
}

export function QuantitySurveyingWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createBoqItem,
    importBoqItems,
    updateBoqItem,
    deleteBoqItem,
    importMRSRatesCSV,
    verifyMRSRate,
    insertMRSRateIntoBOQ,
    saveRateAnalysis,
    submitRateAnalysis,
    approveRateAnalysis,
    rejectRateAnalysis,
    deleteRateAnalysis,
  } = useAppState();

  const [activeTab, setActiveTab] = useState<'boq' | 'mrs' | 'rate-analysis'>('boq');

  // BOQ state
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'MRS' | 'NSI'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editingBoqItem, setEditingBoqItem] = useState<BOQItemRecord | null>(null);
  const [boqFileImportOpen, setBoqFileImportOpen] = useState(false);
  const [boqFileImporting, setBoqFileImporting] = useState(false);
  const [formProjectId, setFormProjectId] = useState('');
  const [formItemNo, setFormItemNo] = useState('');
  const [formCategory, setFormCategory] = useState('Concrete');
  const [formDescription, setFormDescription] = useState('');
  const [formUnit, setFormUnit] = useState('m³');
  const [formQty, setFormQty] = useState('120');
  const [formRate, setFormRate] = useState('24500');
  const [formIsNSI, setFormIsNSI] = useState(true);
  const [formMrsCode, setFormMrsCode] = useState('NSI-CONC-01');
  const [formRemarks, setFormRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // MRS Database state
  const [mrsSearchQuery, setMrsSearchQuery] = useState('');
  const [mrsDistrictFilter, setMrsDistrictFilter] = useState('ALL');
  const [mrsChapterFilter, _setMrsChapterFilter] = useState('ALL');
  const [mrsStatusFilter, setMrsStatusFilter] = useState('ALL');
  const [selectedMrsId, setSelectedMrsId] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState(
    'itemCode,department,chapter,description,unit,rateBasis,compositeRate,labourRate,pageReference\n06-050,Buildings & Roads,Chapter 6: Concrete,High strength structural concrete M35 including batching,m³,Per Cubic Metre,28500,7200,Page 98 Table 6.22\n01-040,Buildings & Roads,Chapter 1: Earthwork,Excavation in rock requiring blasting,100 CFT,Per 100 CFT,8400.00,5100.00,Page 24 Table 1.8'
  );
  const [importEdition, setImportEdition] = useState('2025 First Bi-Annual');
  const [importDistrict, setImportDistrict] = useState('Peshawar');
  const [importSourceDoc, setImportSourceDoc] = useState('KPK MRS 2025 First Bi-Annual Official Gazette PDF');
  const [importing, setImporting] = useState(false);

  const [verifyModalTarget, setVerifyModalTarget] = useState<MRSRateRecord | null>(null);
  const [verifyStatusVal, setVerifyStatusVal] = useState<RateSource>('Verified Official MRS Rate');
  const [verifyEvidenceText, setVerifyEvidenceText] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [insertModalTarget, setInsertModalTarget] = useState<MRSRateRecord | null>(null);
  const [insertProjectId, setInsertProjectId] = useState('');
  const [insertQuantity, setInsertQuantity] = useState('100');
  const [inserting, setInserting] = useState(false);

  // Rate Analysis state (Phase 5D)
  const [raSearchQuery, setRaSearchQuery] = useState('');
  const [raStatusFilter, setRaStatusFilter] = useState<string>('ALL');
  const [selectedRaId, setSelectedRaId] = useState<string | null>(null);

  const [raModalOpen, setRaModalOpen] = useState(false);
  const [raEditTarget, setRaEditTarget] = useState<RateAnalysisRecord | null>(null);
  const [raProjectId, setRaProjectId] = useState('');
  const [raBoqItemId, setRaBoqItemId] = useState<string | null>(null);
  const [raItemNo, setRaItemNo] = useState('NSI-01');
  const [raChapter, setRaChapter] = useState('Chapter 20 — Special Items');
  const [raDescription, setRaDescription] = useState('');
  const [raUnit, setRaUnit] = useState('m²');
  const [raUnitBasis, setRaUnitBasis] = useState('Per Square Metre');
  const [raSourceJustification, setRaSourceJustification] = useState('');
  const [raResources, setRaResources] = useState<RateAnalysisResourceEntry[]>([]);
  const [raComponents, setRaComponents] = useState<RateAnalysisComponent[]>([]);
  const [raFormError, setRaFormError] = useState<string | null>(null);
  const [raSubmitting, setRaSubmitting] = useState(false);

  const [raReviewModalTarget, setRaReviewModalTarget] = useState<RateAnalysisRecord | null>(null);
  const [raReviewAction, setRaReviewAction] = useState<'approve' | 'reject'>('approve');
  const [raReviewNotes, setRaReviewNotes] = useState('');
  const [raReviewError, setRaReviewError] = useState<string | null>(null);
  const [raReviewing, setRaReviewing] = useState(false);

  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BOQItemRecord | null>(null);

  const boqItems = useMemo(() => snapshot?.boqItems ?? [], [snapshot?.boqItems]);
  const mrsRates = useMemo(() => snapshot?.mrsRates ?? [], [snapshot?.mrsRates]);
  const rateAnalyses = useMemo(() => snapshot?.rateAnalyses ?? [], [snapshot?.rateAnalyses]);
  const projects = useMemo(() => snapshot?.projects ?? [], [snapshot?.projects]);
  const currency = snapshot?.settings.currency ?? 'PKR';

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return boqItems
      .filter((item) => {
        if (projectFilter !== 'ALL' && item.projectId !== projectFilter) return false;
        if (sourceFilter === 'MRS' && item.isNSI) return false;
        if (sourceFilter === 'NSI' && !item.isNSI) return false;
        if (q) {
          const hay = `${item.itemNo} ${item.category} ${item.description} ${item.mrsCode}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.itemNo.localeCompare(b.itemNo, undefined, { numeric: true }));
  }, [boqItems, projectFilter, searchQuery, sourceFilter]);

  const filteredMrsRates = useMemo(() => {
    const q = mrsSearchQuery.trim().toLowerCase();
    return mrsRates
      .filter((rate) => {
        if (mrsDistrictFilter !== 'ALL' && rate.district !== mrsDistrictFilter && rate.district !== 'All Districts') return false;
        if (mrsChapterFilter !== 'ALL' && rate.chapter !== mrsChapterFilter) return false;
        if (mrsStatusFilter !== 'ALL' && rate.verificationStatus !== mrsStatusFilter) return false;
        if (q) {
          const hay = `${rate.itemCode} ${rate.description} ${rate.chapter} ${rate.sourceDocument}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true }));
  }, [mrsRates, mrsDistrictFilter, mrsChapterFilter, mrsStatusFilter, mrsSearchQuery]);

  const filteredRateAnalyses = useMemo(() => {
    const q = raSearchQuery.trim().toLowerCase();
    return rateAnalyses
      .filter((ra) => {
        if (projectFilter !== 'ALL' && ra.projectId !== projectFilter) return false;
        if (raStatusFilter !== 'ALL' && ra.lifecycleStatus !== raStatusFilter) return false;
        if (q) {
          const hay = `${ra.itemNo} ${ra.description} ${ra.chapter} ${ra.sourceJustification}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.itemNo.localeCompare(b.itemNo, undefined, { numeric: true }));
  }, [rateAnalyses, projectFilter, raStatusFilter, raSearchQuery]);

  const selectedItem = useMemo(() => {
    if (selectedItemId) {
      const found = filteredItems.find((item) => item.id === selectedItemId);
      if (found) return found;
    }
    return filteredItems[0] ?? null;
  }, [filteredItems, selectedItemId]);

  const selectedMrsRate = useMemo(() => {
    if (selectedMrsId) {
      const found = filteredMrsRates.find((r) => r.id === selectedMrsId);
      if (found) return found;
    }
    return filteredMrsRates[0] ?? null;
  }, [filteredMrsRates, selectedMrsId]);

  const selectedRateAnalysis = useMemo(() => {
    if (selectedRaId) {
      const found = filteredRateAnalyses.find((r) => r.id === selectedRaId);
      if (found) return found;
    }
    return filteredRateAnalyses[0] ?? null;
  }, [filteredRateAnalyses, selectedRaId]);

  if (!snapshot) return null;

  const canEdit = activeUser ? hasPermission(activeUser.role, 'boq:edit') : false;
  const canApproveMrs = activeUser ? hasPermission(activeUser.role, 'doc:approve') : false;
  const canApproveRateAnalysis = activeUser ? hasPermission(activeUser.role, 'rate_analysis:approve') : false;

  const boqValuation = summarizeBoqValuation(filteredItems, {
    rateAnalyses,
    mrsRates,
  });
  const totalBoqValue = boqValuation.certifiedBoqAmount;
  const previewQty = Number.isFinite(Number(formQty)) ? Number(formQty) : 0;
  const previewRate = Number.isFinite(Number(formRate)) ? Number(formRate) : 0;
  const previewAmount = Math.max(0, previewQty * previewRate);

  const openAddModal = () => {
    const defaultProj =
      (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ?? projects[0]?.id ?? '';
    setEditingBoqItem(null);
    setFormProjectId(defaultProj);
    setFormItemNo(`${filteredItems.length + 1}.01`);
    setFormCategory('Concrete');
    setFormDescription('');
    setFormUnit('m³');
    setFormQty('100');
    setFormRate('26500');
    setFormIsNSI(true);
    setFormMrsCode(`NSI-CUSTOM-${filteredItems.length + 10}`);
    setFormRemarks('');
    setFormError(null);
    setAddOpen(true);
  };

  const openEditModal = (item: BOQItemRecord) => {
    setEditingBoqItem(item);
    setFormProjectId(item.projectId);
    setFormItemNo(item.itemNo);
    setFormCategory(item.category || item.chapter || 'General');
    setFormDescription(item.description);
    setFormUnit(item.unit);
    setFormQty(String(item.quantity));
    setFormRate(String(item.rate));
    setFormIsNSI(Boolean(item.isNSI));
    setFormMrsCode(item.mrsCode || '');
    setFormRemarks(item.remarks || '');
    setFormError(null);
    setAddOpen(true);
  };

  const handleImportBoqFile = async (payload: {
    projectId: string;
    sourceLabel: string;
    items: ImportedBoqItem[];
  }) => {
    setBoqFileImporting(true);
    setStatusMessage(null);
    try {
      const imported = await importBoqItems({
        projectId: payload.projectId,
        sourceLabel: payload.sourceLabel,
        items: payload.items.map((item) => ({
          itemNo: item.itemNo,
          category: item.category,
          chapter: item.chapter,
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          rate: item.rate,
          isNSI: item.isNSI,
          mrsCode: item.mrsCode,
          remarks: item.remarks,
        })),
      });
      if (imported[0]) {
        setSelectedItemId(imported[0].id);
      }
      setBoqFileImportOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Imported ${imported.length} BOQ item${imported.length === 1 ? '' : 's'} from ${payload.sourceLabel}. Rates are locked (Draft) until verified or approved.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to import BOQ items from file.',
      });
    } finally {
      setBoqFileImporting(false);
    }
  };

  const openNewRateAnalysis = () => {
    const defaultProj =
      (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ?? projects[0]?.id ?? '';
    setRaProjectId(defaultProj);
    setRaBoqItemId(null);
    setRaItemNo(`NSI-${filteredRateAnalyses.length + 1}`);
    setRaChapter('Chapter 20 — Special Items');
    setRaDescription('');
    setRaUnit('m²');
    setRaUnitBasis('Per Square Metre');
    setRaSourceJustification('Detailed rate analysis per technical specifications and market quotes.');
    setRaResources([
      {
        id: 'res-1',
        category: 'material',
        description: 'Specialist Waterproofing Membrane',
        unit: 'm²',
        quantity: 1,
        unitRate: 4500,
        totalAmount: 4500,
        source: 'Market Quotation',
      },
      {
        id: 'res-2',
        category: 'labour',
        description: 'Skilled Applicator',
        unit: 'Day',
        quantity: 0.5,
        unitRate: 3000,
        totalAmount: 1500,
        source: 'KPK MRS 2025',
      },
    ]);
    setRaComponents([
      {
        id: 'comp-1',
        name: 'Contractor Overhead & Profit',
        type: 'percentage',
        operation: 'addition',
        value: 15,
        basis: 'direct_cost',
        calculatedAmount: 900,
      },
      {
        id: 'comp-2',
        name: 'Provincial Sales Tax (PST)',
        type: 'percentage',
        operation: 'addition',
        value: 5,
        basis: 'direct_cost',
        calculatedAmount: 300,
      },
    ]);
    setRaEditTarget(null);
    setRaFormError(null);
    setRaModalOpen(true);
  };

  const openEditRateAnalysis = (ra: RateAnalysisRecord) => {
    setRaEditTarget(ra);
    setRaProjectId(ra.projectId);
    setRaBoqItemId(ra.boqItemId ?? null);
    setRaItemNo(ra.itemNo);
    setRaChapter(ra.chapter);
    setRaDescription(ra.description);
    setRaUnit(ra.unit);
    setRaUnitBasis(ra.unitBasis ?? 'Per Unit');
    setRaSourceJustification(ra.sourceJustification);
    setRaResources(JSON.parse(JSON.stringify(ra.resources)));
    setRaComponents(JSON.parse(JSON.stringify(ra.components)));
    setRaFormError(null);
    setRaModalOpen(true);
  };

  const handleSaveRateAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    setRaFormError(null);
    if (!raDescription.trim()) {
      setRaFormError('Description is required for rate analysis.');
      return;
    }
    if (!raSourceJustification.trim()) {
      setRaFormError('Source justification is required for rate analysis.');
      return;
    }
    setRaSubmitting(true);
    try {
      const saved = await saveRateAnalysis({
        id: raEditTarget?.id,
        projectId: raProjectId,
        boqItemId: raBoqItemId,
        itemNo: raItemNo,
        chapter: raChapter,
        description: raDescription,
        unit: raUnit,
        unitBasis: raUnitBasis,
        sourceJustification: raSourceJustification,
        resources: raResources,
        components: raComponents,
      });
      setSelectedRaId(saved.id);
      setRaModalOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: saved.previousRevisionId
          ? `Created Draft Revision v${saved.versionNo} (${saved.itemNo}) while preserving prior revision immutably.`
          : `Successfully saved Rate Analysis for ${saved.itemNo} (${formatCompactCurrency(saved.finalAnalyzedRate, currency)} / ${saved.unit}).`,
      });
    } catch (err) {
      setRaFormError(err instanceof Error ? err.message : 'Failed to save rate analysis.');
    } finally {
      setRaSubmitting(false);
    }
  };

  const handleReviewRateAnalysisSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!raReviewModalTarget) return;
    setRaReviewError(null);
    if (!raReviewNotes.trim()) {
      setRaReviewError(
        raReviewAction === 'approve'
          ? 'Mandatory approval verification notes are required.'
          : 'Mandatory rejection reason is required.'
      );
      return;
    }
    setRaReviewing(true);
    setStatusMessage(null);
    try {
      const targetId = raReviewModalTarget.id;
      if (raReviewAction === 'approve') {
        await approveRateAnalysis(targetId, raReviewNotes);
        setStatusMessage({
          tone: 'ok',
          text: `Approved Rate Analysis ${raReviewModalTarget.itemNo} (v${raReviewModalTarget.versionNo}). BOQ certification link updated.`,
        });
      } else {
        await rejectRateAnalysis(targetId, raReviewNotes);
        setStatusMessage({
          tone: 'ok',
          text: `Rejected Rate Analysis ${raReviewModalTarget.itemNo}. Excluded from certified totals.`,
        });
      }
      setRaReviewModalTarget(null);
      setRaReviewNotes('');
      setSelectedRaId(targetId);
    } catch (err) {
      setRaReviewError(err instanceof Error ? err.message : 'Failed to process rate analysis review.');
    } finally {
      setRaReviewing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const qty = Number(formQty);
    const rate = Number(formRate);
    const errs = validateBoqItemInput({
      projectId: formProjectId,
      itemNo: formItemNo,
      description: formDescription,
      unit: formUnit,
      quantity: qty,
      rate,
      isNSI: formIsNSI,
      mrsCode: formMrsCode,
    });
    if (errs.length > 0) {
      setFormError(errs.join(' '));
      return;
    }
    setSubmitting(true);
    try {
      if (editingBoqItem) {
        const updated = await updateBoqItem(editingBoqItem.id, {
          itemNo: formItemNo.trim(),
          category: formCategory.trim() || 'General',
          chapter: formCategory.trim() || editingBoqItem.chapter,
          description: formDescription.trim(),
          unit: formUnit.trim(),
          quantity: qty,
          rate,
          isNSI: formIsNSI,
          mrsCode: formMrsCode.trim(),
          remarks: formRemarks.trim(),
        });
        setSelectedItemId(updated.id);
        setEditingBoqItem(null);
        setAddOpen(false);
        setStatusMessage({
          tone: 'ok',
          text: updated.eligibleForCertification
            ? `Updated BOQ item ${updated.itemNo} (Certified: ${formatCompactCurrency(updated.amount, currency)}).`
            : `Updated BOQ item ${updated.itemNo} (Est. ${formatCompactCurrency(updated.quantity * updated.rate, currency)} — Draft, pending rate verification/approval).`,
        });
      } else {
        const created = await createBoqItem({
          projectId: formProjectId,
          itemNo: formItemNo,
          category: formCategory,
          description: formDescription,
          unit: formUnit,
          quantity: qty,
          rate,
          isNSI: formIsNSI,
          mrsCode: formMrsCode,
          remarks: formRemarks,
        });
        setSelectedItemId(created.id);
        setAddOpen(false);
        setStatusMessage({
          tone: 'ok',
          text: `Saved BOQ item ${created.itemNo} (Certified: ${formatCompactCurrency(created.amount, currency)} — Locked until rate approval) to IndexedDB.`,
        });
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : editingBoqItem
          ? 'Failed to update BOQ line item.'
          : 'Failed to create BOQ line item.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    setStatusMessage(null);
    try {
      const count = await importMRSRatesCSV(importCsvText, importEdition, importDistrict, importSourceDoc);
      setImportOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Successfully imported ${count} unverified MRS rate(s) for ${importDistrict} (${importEdition}). Marked as 'Imported — Not Verified'.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to import CSV rates.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyModalTarget) return;
    setVerifying(true);
    setStatusMessage(null);
    try {
      await verifyMRSRate(verifyModalTarget.id, verifyStatusVal, verifyEvidenceText);
      const targetId = verifyModalTarget.id;
      setVerifyModalTarget(null);
      setVerifyEvidenceText('');
      setStatusMessage({
        tone: 'ok',
        text: `Updated MRS item verification status to '${verifyStatusVal}' with documented evidence.`,
      });
      setSelectedMrsId(targetId);
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to verify rate.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleInsertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insertModalTarget) return;
    const qty = Number(insertQuantity) || 0;
    if (qty <= 0) {
      setStatusMessage({ tone: 'err', text: 'Takeoff quantity must be greater than zero.' });
      return;
    }
    setInserting(true);
    setStatusMessage(null);
    try {
      const inserted = await insertMRSRateIntoBOQ(
        insertProjectId || projects[0]?.id || '',
        insertModalTarget.id,
        qty,
        insertModalTarget.district,
        insertModalTarget.edition
      );
      setInsertModalTarget(null);
      setActiveTab('boq');
      setSelectedItemId(inserted.id);
      setStatusMessage({
        tone: 'ok',
        text: `Inserted MRS item ${inserted.mrsCode} into Project BOQ as Item ${inserted.itemNo} (Certified: ${formatCompactCurrency(inserted.amount, currency)}${inserted.eligibleForCertification ? '' : ' — Locked: Rate Verification Required'}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to insert MRS rate into BOQ.',
      });
    } finally {
      setInserting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setStatusMessage(null);
    try {
      await deleteBoqItem(target.id);
      if (selectedItemId === target.id) setSelectedItemId(null);
      setStatusMessage({
        tone: 'ok',
        text: `Removed BOQ item ${target.itemNo} from register.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete BOQ item.',
      });
    }
  };

  const columns: TableColumn<BOQItemRecord>[] = [
    {
      key: 'itemNo',
      header: 'No.',
      render: (row) => <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)]">{row.itemNo}</span>,
    },
    {
      key: 'category',
      header: 'Category / Chapter',
      render: (row) => (
        <div>
          <span className="text-[12px] font-medium text-[var(--cep-text)] block">{row.category}</span>
          <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)] block">{row.mrsCode}</span>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="text-[12px] text-[var(--cep-text)] line-clamp-2 max-w-[190px] xl:max-w-[230px]" title={row.description}>
          {row.description}
        </span>
      ),
    },
    {
      key: 'qty',
      header: 'Qty & Unit',
      render: (row) => (
        <span className="font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-nowrap">
          {row.quantity.toLocaleString()} {row.unit}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      render: (row) => (
        <span className="font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-nowrap">
          {row.rate.toLocaleString()} {currency}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Certified Amount',
      render: (row) => {
        const val = boqValuation.byItemId[row.id];
        const certifiedAmt = val ? val.certifiedAmount : row.eligibleForCertification ? row.amount : 0;
        const isLocked = val ? val.isRateLocked : row.isRateLocked || !row.eligibleForCertification;
        const statusText = val?.statusLabel ?? row.sourceOfRate ?? row.rateApprovalStatus ?? 'Draft';
        return (
          <div className="min-w-[100px]">
            <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)] whitespace-nowrap block">
              {formatCompactCurrency(certifiedAmt, currency)}
            </span>
            {isLocked && val && val.rawAmount > 0 ? (
              <span
                className="font-mono-tech text-[10px] leading-[13px] text-[var(--cep-warn)] block"
                title={`Locked (${statusText}) · Est. ${formatCompactCurrency(val.rawAmount, currency)}`}
              >
                Locked · Est. {formatCompactCurrency(val.rawAmount, currency)}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'source',
      header: 'Rate Source',
      render: (row) => <StatusPill tone={verificationTone(row.sourceOfRate ?? 'Imported — Not Verified')}>{row.sourceOfRate ?? 'MRS'}</StatusPill>,
    },
    {
      key: 'approval',
      header: 'Approval Status',
      render: (row) => (
        <StatusPill tone={row.rateApprovalStatus === 'Approved' ? 'ok' : 'warn'}>
          {row.rateApprovalStatus ?? 'Draft'}
        </StatusPill>
      ),
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: BOQItemRecord) => (
              <div className="flex items-center gap-1 whitespace-nowrap">
                <button
                  type="button"
                  title={`Edit BOQ item ${row.itemNo}`}
                  aria-label={`Edit BOQ item ${row.itemNo}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedItemId(row.id);
                    openEditModal(row);
                  }}
                  className="p-1 rounded border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text-secondary)] hover:text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer transition-colors"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title={`Delete BOQ item ${row.itemNo}`}
                  aria-label={`Delete BOQ item ${row.itemNo}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(row);
                  }}
                  className="p-1 rounded border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] hover:border-[var(--cep-err)] cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const mrsColumns: TableColumn<MRSRateRecord>[] = [
    {
      key: 'code',
      header: 'MRS Item Code',
      render: (row) => <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)]">{row.itemCode}</span>,
    },
    {
      key: 'chapter',
      header: 'Chapter & Department',
      render: (row) => (
        <div>
          <span className="text-[12px] font-medium text-[var(--cep-text)] block">{row.chapter}</span>
          <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)] block">{row.department} — {row.district}</span>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="text-[12px] text-[var(--cep-text)] line-clamp-2 max-w-[280px]" title={row.description}>
          {row.description}
        </span>
      ),
    },
    {
      key: 'basis',
      header: 'Rate Basis',
      render: (row) => (
        <span className="font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-nowrap">
          {row.unit} ({row.rateBasis})
        </span>
      ),
    },
    {
      key: 'rates',
      header: 'Composite / Labour',
      render: (row) => (
        <div className="font-mono-tech text-[11px] whitespace-nowrap">
          <span className="text-[var(--cep-text)] font-semibold">{row.compositeRate.toLocaleString()} {currency}</span>
          {row.labourRate !== undefined ? (
            <span className="text-[var(--cep-text-muted)] block text-[10px]">Lab: {row.labourRate.toLocaleString()}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source & Ref',
      render: (row) => (
        <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)] truncate block max-w-[130px]" title={`${row.sourceDocument} — ${row.pageReference}`}>
          {row.sourceDocument} ({row.pageReference})
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Verification Status',
      render: (row) => <StatusPill tone={verificationTone(row.verificationStatus)}>{row.verificationStatus}</StatusPill>,
    },
  ];

  const raColumns: TableColumn<RateAnalysisRecord>[] = [
    {
      key: 'itemNo',
      header: 'Item No.',
      render: (row) => <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)]">{row.itemNo}</span>,
    },
    {
      key: 'description',
      header: 'Description & Chapter',
      render: (row) => (
        <div>
          <span className="text-[12px] font-medium text-[var(--cep-text)] block">{row.description}</span>
          <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)] block">{row.chapter} (Rev v{row.versionNo})</span>
        </div>
      ),
    },
    {
      key: 'directCost',
      header: 'Direct Cost',
      render: (row) => (
        <span className="font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-nowrap">
          {formatCompactCurrency(row.directCost, currency)}
        </span>
      ),
    },
    {
      key: 'additions',
      header: 'Additions / Deductions',
      render: (row) => (
        <span className="font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-nowrap">
          +{formatCompactCurrency(row.additionsTotal, currency)} / -{formatCompactCurrency(row.deductionsTotal, currency)}
        </span>
      ),
    },
    {
      key: 'finalRate',
      header: 'Analyzed Rate',
      render: (row) => (
        <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)] whitespace-nowrap">
          {row.finalAnalyzedRate.toLocaleString()} {currency} / {row.unit}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Lifecycle Status',
      render: (row) => <StatusPill tone={nsiLifecycleTone(row.lifecycleStatus)}>{row.lifecycleStatus}</StatusPill>,
    },
  ];

  return (
    <div className="h-full flex flex-col space-y-3 p-3 overflow-y-auto">
      {/* Header */}
      <section className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cep-border)] pb-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[var(--cep-text)] tracking-tight">
            Quantity Surveying &amp; Cost Estimation Engine
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            KPK MRS 2025 Verified Rate Lookup, Bill of Quantities Register, and NSI Rate Analysis Workflow.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeTab === 'boq' ? (
            <>
              <CommandButton
                variant="secondary"
                size="sm"
                disabled={!canEdit || projects.length === 0}
                onClick={() => setBoqFileImportOpen(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                Import BOQ (PDF / Excel)
              </CommandButton>
              <CommandButton
                variant="primary"
                size="sm"
                disabled={!canEdit || projects.length === 0}
                onClick={openAddModal}
              >
                <Plus className="h-3.5 w-3.5" />
                Add BOQ Item
              </CommandButton>
            </>
          ) : activeTab === 'mrs' ? (
            <CommandButton
              variant="primary"
              size="sm"
              disabled={!canEdit}
              onClick={() => setImportOpen(true)}
            >
              <Upload className="h-3.5 w-3.5" />
              Import MRS Rates (CSV)
            </CommandButton>
          ) : (
            <CommandButton
              variant="primary"
              size="sm"
              disabled={!canEdit || projects.length === 0}
              onClick={openNewRateAnalysis}
            >
              <Calculator className="h-3.5 w-3.5" />
              New Rate Analysis
            </CommandButton>
          )}
        </div>
      </section>

      {/* Navigation Tabs */}
      <section className="flex items-center gap-2 border-b border-[var(--cep-border)] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('boq')}
          className={`px-3 py-1.5 text-[12px] font-medium rounded-[4px] cursor-pointer transition-colors ${
            activeTab === 'boq'
              ? 'bg-[var(--cep-vector)] text-white'
              : 'bg-[var(--cep-surface)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
          }`}
        >
          Bill of Quantities Register ({boqItems.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('mrs')}
          className={`px-3 py-1.5 text-[12px] font-medium rounded-[4px] cursor-pointer transition-colors ${
            activeTab === 'mrs'
              ? 'bg-[var(--cep-vector)] text-white'
              : 'bg-[var(--cep-surface)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
          }`}
        >
          KPK MRS 2025 Rate Database &amp; Verified Lookup ({mrsRates.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rate-analysis')}
          className={`px-3 py-1.5 text-[12px] font-medium rounded-[4px] cursor-pointer transition-colors ${
            activeTab === 'rate-analysis'
              ? 'bg-[var(--cep-vector)] text-white'
              : 'bg-[var(--cep-surface)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
          }`}
        >
          Rate Analysis &amp; NSI Management ({rateAnalyses.length})
        </button>
      </section>

      {statusMessage ? (
        <div
          className={`flex items-center justify-between gap-2 border px-3 py-2 rounded-[4px] text-[12px] ${
            statusMessage.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : statusMessage.tone === 'warn'
              ? 'border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {activeTab === 'boq' ? (
        <>
          {/* KPI Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Filtered Line Items</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">{filteredItems.length}</div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Certified BOQ Value</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5 font-mono-tech">
                {formatCompactCurrency(totalBoqValue, currency)}
              </div>
              <div className="text-[10px] font-mono-tech text-[var(--cep-text-muted)] mt-0.5">
                Raw Est: {formatCompactCurrency(boqValuation.rawBoqAmount, currency)} · Locked: {formatCompactCurrency(boqValuation.lockedBoqAmount, currency)}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Schedule Rate Items</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">
                {filteredItems.filter((i) => !i.isNSI).length}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">NSI Items (Analyzed)</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">
                {filteredItems.filter((i) => i.isNSI).length}
              </div>
            </div>
          </section>

          {/* Filter Bar */}
          <section className="flex flex-wrap items-center justify-between gap-2 bg-[var(--cep-surface)] border border-[var(--cep-border)] p-2 rounded-[4px]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
                <input
                  type="text"
                  placeholder="Search item no, code, description..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 pl-8 pr-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] w-64"
                />
              </div>

              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ALL">All Projects ({projects.length})</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'MRS' | 'NSI')}
                className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ALL">All Rate Sources</option>
                <option value="MRS">Schedule Rates (MRS)</option>
                <option value="NSI">Non-Schedule Items (NSI)</option>
              </select>
            </div>

            <div className="text-[11px] text-[var(--cep-text-muted)] font-mono-tech">
              Showing {filteredItems.length} of {boqItems.length} items
            </div>
          </section>

          {/* Main Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1 min-h-[420px]">
            <div className="lg:col-span-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden flex flex-col">
              <DensityDataTable
                columns={columns}
                rows={filteredItems}
                selectedId={selectedItem?.id}
                onSelectRow={(row) => setSelectedItemId(row.id)}
                emptyTitle="No BOQ items found matching filter criteria."
              />
            </div>

            {/* Inspector Panel */}
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 flex flex-col space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--cep-border)] pb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FileText className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
                  <h2 className="text-[13px] font-semibold text-[var(--cep-text)] truncate">
                    Item Specification &amp; Audit
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedItem && canEdit ? (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedItem)}
                      className="h-6 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[11px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                  ) : null}
                  {selectedItem ? (
                    <StatusPill tone={syncTone(selectedItem.syncState)}>{selectedItem.syncState}</StatusPill>
                  ) : null}
                </div>
              </div>

              {selectedItem ? (
                <div className="space-y-2.5 text-[12px] flex-1 overflow-y-auto pr-1">
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Item Number</span>
                    <span className="font-mono-tech font-bold text-[var(--cep-text)]">{selectedItem.itemNo}</span>
                  </div>
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Category / Chapter</span>
                    <span className="font-medium text-[var(--cep-text)] text-right">{selectedItem.category}</span>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-1">
                    <span className="text-[var(--cep-text-muted)] block text-[11px]">Description</span>
                    <p className="text-[var(--cep-text)] leading-relaxed">{selectedItem.description}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Quantity</span>
                      <span className="font-mono-tech font-semibold text-[var(--cep-text)]">{selectedItem.quantity.toLocaleString()} {selectedItem.unit}</span>
                    </div>
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Unit Rate</span>
                      <span className="font-mono-tech font-semibold text-[var(--cep-text)]">{selectedItem.rate.toLocaleString()} {currency}</span>
                    </div>
                  </div>
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Calculation Basis</span>
                    <span className="font-mono-tech text-[11px] text-[var(--cep-text)]">
                      {selectedItem.quantity.toLocaleString()} {selectedItem.unit} × {selectedItem.rate.toLocaleString()}
                    </span>
                  </div>
                  {(() => {
                    const selVal = boqValuation.byItemId[selectedItem.id];
                    const certifiedAmt = selVal ? selVal.certifiedAmount : selectedItem.eligibleForCertification ? selectedItem.amount : 0;
                    const lockedAmt = selVal ? selVal.lockedAmount : 0;
                    const isLocked = selVal ? selVal.isRateLocked : !selectedItem.eligibleForCertification;
                    return (
                      <>
                        <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                          <span className="text-[var(--cep-text-muted)]">Certified Line Amount</span>
                          <span className="font-mono-tech font-bold text-[var(--cep-vector)]">
                            {formatCompactCurrency(certifiedAmt, currency)}
                          </span>
                        </div>
                        {isLocked && lockedAmt > 0 ? (
                          <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                            <span className="text-[var(--cep-text-muted)]">Estimated Amount (Locked)</span>
                            <span className="font-mono-tech font-semibold text-[var(--cep-warn)]">
                              {formatCompactCurrency(selVal?.rawAmount ?? lockedAmt, currency)} · {selVal?.statusLabel ?? 'Locked'}
                            </span>
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Rate Basis / Source</span>
                    <StatusPill tone={verificationTone(selectedItem.sourceOfRate ?? 'Imported — Not Verified')}>
                      {selectedItem.sourceOfRate ?? 'MRS'}
                    </StatusPill>
                  </div>
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Rate Approval Status</span>
                    <StatusPill tone={selectedItem.rateApprovalStatus === 'Approved' ? 'ok' : 'warn'}>
                      {selectedItem.rateApprovalStatus ?? 'Draft'}
                    </StatusPill>
                  </div>
                  {selectedItem.remarks ? (
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-0.5">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Engineering Remarks</span>
                      <p className="text-[11px] text-[var(--cep-text)]">{selectedItem.remarks}</p>
                    </div>
                  ) : null}

                  {canEdit ? (
                    <div className="pt-2 flex items-center justify-end gap-2">
                      <CommandButton
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditModal(selectedItem)}
                      >
                        <Pencil className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                        Edit Item
                      </CommandButton>
                      <CommandButton
                        variant="secondary"
                        size="sm"
                        onClick={() => setDeleteTarget(selectedItem)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--cep-err)]" />
                        Delete Item
                      </CommandButton>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--cep-text-muted)]">
                  <BookOpen className="h-8 w-8 opacity-40 mb-2" />
                  <p className="text-[12px]">Select a BOQ line item to inspect specification and rate approval status.</p>
                </div>
              )}
            </div>
          </div>
        </>
      ) : activeTab === 'mrs' ? (
        <>
          {/* MRS KPI Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Total MRS Records</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">{mrsRates.length}</div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Verified Official Rates</div>
              <div className="text-[18px] font-semibold text-[var(--cep-ok)] mt-0.5">
                {mrsRates.filter((r) => r.verificationStatus === 'Verified Official MRS Rate').length}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Imported — Unverified</div>
              <div className="text-[18px] font-semibold text-[var(--cep-warn)] mt-0.5">
                {mrsRates.filter((r) => r.verificationStatus === 'Imported — Not Verified').length}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Districts Covered</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">
                {new Set(mrsRates.map((r) => r.district)).size}
              </div>
            </div>
          </section>

          {/* MRS Filter Bar */}
          <section className="flex flex-wrap items-center justify-between gap-2 bg-[var(--cep-surface)] border border-[var(--cep-border)] p-2 rounded-[4px]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
                <input
                  type="text"
                  placeholder="Search item code, description..."
                  value={mrsSearchQuery}
                  onChange={(e) => setMrsSearchQuery(e.target.value)}
                  className="h-8 pl-8 pr-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] w-64"
                />
              </div>

              <select
                value={mrsDistrictFilter}
                onChange={(e) => setMrsDistrictFilter(e.target.value)}
                className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ALL">All Districts</option>
                <option value="Peshawar">Peshawar</option>
                <option value="Mardan">Mardan</option>
                <option value="Swat">Swat</option>
                <option value="Abbottabad">Abbottabad</option>
                <option value="DI Khan">DI Khan</option>
              </select>

              <select
                value={mrsStatusFilter}
                onChange={(e) => setMrsStatusFilter(e.target.value)}
                className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ALL">All Verification Statuses</option>
                <option value="Verified Official MRS Rate">Verified Official MRS Rate</option>
                <option value="Imported — Not Verified">Imported — Not Verified</option>
                <option value="Rejected">Rejected</option>
                <option value="Superseded">Superseded</option>
              </select>
            </div>

            <div className="text-[11px] text-[var(--cep-text-muted)] font-mono-tech">
              Showing {filteredMrsRates.length} of {mrsRates.length} MRS records
            </div>
          </section>

          {/* MRS Main Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1 min-h-[420px]">
            <div className="lg:col-span-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden flex flex-col">
              <DensityDataTable
                columns={mrsColumns}
                rows={filteredMrsRates}
                selectedId={selectedMrsRate?.id}
                onSelectRow={(row) => setSelectedMrsId(row.id)}
                emptyTitle="No KPK MRS 2025 records found matching criteria."
              />
            </div>

            {/* MRS Inspector Panel */}
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 flex flex-col space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--cep-border)] pb-2">
                <div className="flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-[var(--cep-vector)]" />
                  <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                    Official Rate &amp; Evidence Audit
                  </h2>
                </div>
                {selectedMrsRate ? (
                  <StatusPill tone={verificationTone(selectedMrsRate.verificationStatus)}>
                    {selectedMrsRate.verificationStatus}
                  </StatusPill>
                ) : null}
              </div>

              {selectedMrsRate ? (
                <div className="space-y-2.5 text-[12px] flex-1 overflow-y-auto pr-1">
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Item Code</span>
                    <span className="font-mono-tech font-bold text-[var(--cep-text)]">{selectedMrsRate.itemCode}</span>
                  </div>
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Edition &amp; District</span>
                    <span className="font-medium text-[var(--cep-text)] text-right">{selectedMrsRate.edition} ({selectedMrsRate.district})</span>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-1">
                    <span className="text-[var(--cep-text-muted)] block text-[11px]">Description</span>
                    <p className="text-[var(--cep-text)] leading-relaxed">{selectedMrsRate.description}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Composite Rate</span>
                      <span className="font-mono-tech font-semibold text-[var(--cep-text)]">{selectedMrsRate.compositeRate.toLocaleString()} {currency}</span>
                    </div>
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Labour Component</span>
                      <span className="font-mono-tech font-semibold text-[var(--cep-text)]">{selectedMrsRate.labourRate !== undefined ? `${selectedMrsRate.labourRate.toLocaleString()} ${currency}` : 'N/A'}</span>
                    </div>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-1">
                    <span className="text-[var(--cep-text-muted)] block text-[10px]">Source Document &amp; Reference</span>
                    <p className="text-[11px] font-mono-tech text-[var(--cep-text)]">{selectedMrsRate.sourceDocument} — {selectedMrsRate.pageReference}</p>
                  </div>
                  {selectedMrsRate.verificationEvidence ? (
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-0.5">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Verification Record &amp; Evidence</span>
                      <p className="text-[11px] text-[var(--cep-text)]">{selectedMrsRate.verificationEvidence}</p>
                    </div>
                  ) : null}

                  <div className="pt-2 flex flex-col gap-2">
                    {canApproveMrs ? (
                      <CommandButton
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setVerifyModalTarget(selectedMrsRate);
                          setVerifyStatusVal(selectedMrsRate.verificationStatus);
                          setVerifyEvidenceText(selectedMrsRate.verificationEvidence ?? '');
                        }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[var(--cep-ok)]" />
                        Verify / Update Rate Status
                      </CommandButton>
                    ) : null}
                    <CommandButton
                      variant="primary"
                      size="sm"
                      disabled={!canEdit || projects.length === 0}
                      onClick={() => {
                        setInsertModalTarget(selectedMrsRate);
                        setInsertProjectId(projects[0]?.id ?? '');
                        setInsertQuantity('100');
                      }}
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                      Insert into BOQ Project
                    </CommandButton>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--cep-text-muted)]">
                  <Database className="h-8 w-8 opacity-40 mb-2" />
                  <p className="text-[12px]">Select an official MRS rate record to review its documentary evidence and insert into project BOQ.</p>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Rate Analysis KPI Strip (Phase 5D) */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Total Rate Analyses</div>
              <div className="text-[18px] font-semibold text-[var(--cep-text)] mt-0.5">{rateAnalyses.length}</div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Approved for Certification</div>
              <div className="text-[18px] font-semibold text-[var(--cep-ok)] mt-0.5">
                {rateAnalyses.filter((r) => r.lifecycleStatus === 'Approved').length}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Pending Review</div>
              <div className="text-[18px] font-semibold text-[var(--cep-warn)] mt-0.5">
                {rateAnalyses.filter((r) => r.lifecycleStatus === 'Submitted for Review' || r.lifecycleStatus === 'Draft').length}
              </div>
            </div>
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
              <div className="label-caps text-[var(--cep-text-muted)]">Rejected / Locked</div>
              <div className="text-[18px] font-semibold text-[var(--cep-err)] mt-0.5">
                {rateAnalyses.filter((r) => r.lifecycleStatus === 'Rejected' || r.lifecycleStatus === 'Superseded').length}
              </div>
            </div>
          </section>

          {/* Rate Analysis Filter Bar */}
          <section className="flex flex-wrap items-center justify-between gap-2 bg-[var(--cep-surface)] border border-[var(--cep-border)] p-2 rounded-[4px]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
                <input
                  type="text"
                  placeholder="Search item no, description..."
                  value={raSearchQuery}
                  onChange={(e) => setRaSearchQuery(e.target.value)}
                  className="h-8 pl-8 pr-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] w-64"
                />
              </div>

              <select
                value={raStatusFilter}
                onChange={(e) => setRaStatusFilter(e.target.value)}
                className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ALL">All Lifecycle Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Submitted for Review">Submitted for Review</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
                <option value="Superseded">Superseded</option>
              </select>
            </div>

            <div className="text-[11px] text-[var(--cep-text-muted)] font-mono-tech">
              Showing {filteredRateAnalyses.length} of {rateAnalyses.length} rate analyses
            </div>
          </section>

          {/* Rate Analysis Main Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1 min-h-[420px]">
            <div className="lg:col-span-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden flex flex-col">
              <DensityDataTable
                columns={raColumns}
                rows={filteredRateAnalyses}
                selectedId={selectedRateAnalysis?.id}
                onSelectRow={(row) => setSelectedRaId(row.id)}
                emptyTitle="No rate analyses found matching criteria."
              />
            </div>

            {/* Rate Analysis Inspector Panel */}
            <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 flex flex-col space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--cep-border)] pb-2">
                <div className="flex items-center gap-1.5">
                  <Calculator className="h-4 w-4 text-[var(--cep-vector)]" />
                  <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                    Rate Analysis &amp; NSI Safety Audit
                  </h2>
                </div>
                {selectedRateAnalysis ? (
                  <StatusPill tone={nsiLifecycleTone(selectedRateAnalysis.lifecycleStatus)}>
                    {selectedRateAnalysis.lifecycleStatus}
                  </StatusPill>
                ) : null}
              </div>

              {selectedRateAnalysis ? (
                <div className="space-y-2.5 text-[12px] flex-1 overflow-y-auto pr-1">
                  <div className="flex justify-between items-center bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                    <span className="text-[var(--cep-text-muted)]">Item No. / Version</span>
                    <span className="font-mono-tech font-bold text-[var(--cep-text)]">{selectedRateAnalysis.itemNo} (v{selectedRateAnalysis.versionNo})</span>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-1">
                    <span className="text-[var(--cep-text-muted)] block text-[11px]">Description</span>
                    <p className="text-[var(--cep-text)] leading-relaxed">{selectedRateAnalysis.description}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Direct Cost</span>
                      <span className="font-mono-tech font-semibold text-[var(--cep-text)]">{formatCompactCurrency(selectedRateAnalysis.directCost, currency)}</span>
                    </div>
                    <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px]">
                      <span className="text-[var(--cep-text-muted)] block text-[10px]">Analyzed Rate</span>
                      <span className="font-mono-tech font-bold text-[var(--cep-vector)]">{selectedRateAnalysis.finalAnalyzedRate.toLocaleString()} {currency}</span>
                    </div>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-1">
                    <span className="text-[var(--cep-text-muted)] block text-[10px]">Resources ({selectedRateAnalysis.resources.length}) &amp; Components ({selectedRateAnalysis.components.length})</span>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {selectedRateAnalysis.resources.map((res, i) => (
                        <div key={i} className="text-[11px] flex justify-between font-mono-tech">
                          <span className="truncate max-w-[160px]">{res.description}</span>
                          <span>{res.quantity} {res.unit} @ {res.unitRate}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-[var(--cep-canvas)] p-2 rounded-[4px] space-y-0.5">
                    <span className="text-[var(--cep-text-muted)] block text-[10px]">Justification &amp; Audit</span>
                    <p className="text-[11px] text-[var(--cep-text)]">{selectedRateAnalysis.sourceJustification}</p>
                    {selectedRateAnalysis.approvedBy ? (
                      <p className="text-[10px] font-mono-tech text-[var(--cep-ok)] mt-1">
                        Approved by {selectedRateAnalysis.approvedBy}: {selectedRateAnalysis.approvalNotes}
                      </p>
                    ) : null}
                    {selectedRateAnalysis.rejectedBy ? (
                      <p className="text-[10px] font-mono-tech text-[var(--cep-err)] mt-1">
                        Rejected by {selectedRateAnalysis.rejectedBy}: {selectedRateAnalysis.rejectionNotes}
                      </p>
                    ) : null}
                    {selectedRateAnalysis.previousRevisionId ? (
                      <p className="text-[10px] font-mono-tech text-[var(--cep-text-muted)] mt-1">
                        Prior Revision: {selectedRateAnalysis.previousRevisionId}
                      </p>
                    ) : null}
                    {selectedRateAnalysis.supersededByRevisionId ? (
                      <p className="text-[10px] font-mono-tech text-[var(--cep-warn)] mt-1">
                        Superseded By: {selectedRateAnalysis.supersededByRevisionId}
                      </p>
                    ) : null}
                  </div>

                  <div className="pt-2 flex flex-col gap-2">
                    {canEdit && selectedRateAnalysis.lifecycleStatus !== 'Submitted for Review' && selectedRateAnalysis.lifecycleStatus !== 'Reviewed' ? (
                      <CommandButton
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditRateAnalysis(selectedRateAnalysis)}
                      >
                        <Sliders className="h-3.5 w-3.5" />
                        {selectedRateAnalysis.lifecycleStatus === 'Approved' || selectedRateAnalysis.lifecycleStatus === 'Superseded'
                          ? 'Create New Revision (v' + (selectedRateAnalysis.versionNo + 1) + ')'
                          : 'Edit Rate Analysis'}
                      </CommandButton>
                    ) : null}
                    {canEdit && (selectedRateAnalysis.lifecycleStatus === 'Draft' || selectedRateAnalysis.lifecycleStatus === 'Rate Required' || selectedRateAnalysis.lifecycleStatus === 'Analysis in Progress') ? (
                      <CommandButton
                        variant="primary"
                        size="sm"
                        onClick={async () => {
                          try {
                            await submitRateAnalysis(selectedRateAnalysis.id);
                            setStatusMessage({
                              tone: 'ok',
                              text: `Submitted Rate Analysis ${selectedRateAnalysis.itemNo} (v${selectedRateAnalysis.versionNo}) for Principal Engineer review.`,
                            });
                          } catch (err) {
                            setStatusMessage({
                              tone: 'err',
                              text: err instanceof Error ? err.message : 'Failed to submit rate analysis.',
                            });
                          }
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Submit for Review
                      </CommandButton>
                    ) : null}
                    {canApproveRateAnalysis && (selectedRateAnalysis.lifecycleStatus === 'Submitted for Review' || selectedRateAnalysis.lifecycleStatus === 'Reviewed') ? (
                      <div className="grid grid-cols-2 gap-2">
                        <CommandButton
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setRaReviewModalTarget(selectedRateAnalysis);
                            setRaReviewAction('approve');
                            setRaReviewNotes('');
                            setRaReviewError(null);
                          }}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Approve Rate
                        </CommandButton>
                        <CommandButton
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setRaReviewModalTarget(selectedRateAnalysis);
                            setRaReviewAction('reject');
                            setRaReviewNotes('');
                            setRaReviewError(null);
                          }}
                        >
                          <ShieldAlert className="h-3.5 w-3.5 text-[var(--cep-err)]" />
                          Reject Rate
                        </CommandButton>
                      </div>
                    ) : null}
                    {canEdit && selectedRateAnalysis.lifecycleStatus !== 'Approved' && selectedRateAnalysis.lifecycleStatus !== 'Superseded' ? (
                      <div className="pt-1">
                        <CommandButton
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            try {
                              await deleteRateAnalysis(selectedRateAnalysis.id);
                              setSelectedRaId(null);
                            } catch (err) {
                              setStatusMessage({
                                tone: 'err',
                                text: err instanceof Error ? err.message : 'Failed to delete rate analysis.',
                              });
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--cep-err)]" />
                          Delete Rate Analysis
                        </CommandButton>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--cep-text-muted)]">
                  <Calculator className="h-8 w-8 opacity-40 mb-2" />
                  <p className="text-[12px]">Select a rate analysis record to inspect resource breakdown, additions, and review lifecycle status.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Add / Edit BOQ Item Modal */}
      {addOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-label={editingBoqItem ? 'Edit BOQ Line Item' : 'Add BOQ Line Item'}
        >
          <div className="w-full max-w-lg border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                {editingBoqItem ? (
                  <Pencil className="h-4 w-4 text-[var(--cep-vector)]" />
                ) : (
                  <Plus className="h-4 w-4 text-[var(--cep-vector)]" />
                )}
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  {editingBoqItem
                    ? `Edit BOQ Line Item (${editingBoqItem.itemNo})`
                    : 'Add BOQ Line Item'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  setEditingBoqItem(null);
                }}
                className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-3 space-y-3 text-[12px]">
              {formError ? (
                <div className="bg-[var(--cep-err-bg)] border border-[var(--cep-err)] text-[var(--cep-err)] p-2 rounded-[4px]">
                  {formError}
                </div>
              ) : null}

              {editingBoqItem && editingBoqItem.rateApprovalStatus === 'Approved' ? (
                <div className="bg-[var(--cep-canvas)] border border-[var(--cep-border)] text-[var(--cep-text-secondary)] px-2.5 py-1.5 rounded-[4px] text-[11px]">
                  Editing Item No., Category, Description, Unit, Quantity, or Remarks preserves approval. Changing Rate, MRS Code, or NSI resets status to Draft for re-verification.
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="boq-form-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">Target Project</label>
                  <select
                    id="boq-form-project"
                    value={formProjectId}
                    disabled={Boolean(editingBoqItem)}
                    onChange={(e) => setFormProjectId(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] disabled:opacity-65"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="boq-form-item-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">Item No.</label>
                  <input
                    id="boq-form-item-no"
                    type="text"
                    value={formItemNo}
                    onChange={(e) => setFormItemNo(e.target.value)}
                    className="w-full h-8 px-2 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="boq-form-category" className="block label-caps text-[var(--cep-text-muted)] mb-1">Category / Chapter</label>
                  <input
                    id="boq-form-category"
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="boq-form-mrs-code" className="block label-caps text-[var(--cep-text-muted)] mb-1">MRS Code / NSI Ref</label>
                  <input
                    id="boq-form-mrs-code"
                    type="text"
                    value={formMrsCode}
                    onChange={(e) => setFormMrsCode(e.target.value)}
                    className="w-full h-8 px-2 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="boq-form-description" className="block label-caps text-[var(--cep-text-muted)] mb-1">Item Description</label>
                <textarea
                  id="boq-form-description"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Detailed description of works..."
                  className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="boq-form-unit" className="block label-caps text-[var(--cep-text-muted)] mb-1">Unit</label>
                  <input
                    id="boq-form-unit"
                    type="text"
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="boq-form-qty" className="block label-caps text-[var(--cep-text-muted)] mb-1">Quantity</label>
                  <input
                    id="boq-form-qty"
                    type="number"
                    step="any"
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    className="w-full h-8 px-2 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="boq-form-rate" className="block label-caps text-[var(--cep-text-muted)] mb-1">Rate ({currency})</label>
                  <input
                    id="boq-form-rate"
                    type="number"
                    step="any"
                    value={formRate}
                    onChange={(e) => setFormRate(e.target.value)}
                    className="w-full h-8 px-2 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="boq-form-remarks" className="block label-caps text-[var(--cep-text-muted)] mb-1">Engineering Remarks (Optional)</label>
                <input
                  id="boq-form-remarks"
                  type="text"
                  value={formRemarks}
                  onChange={(e) => setFormRemarks(e.target.value)}
                  placeholder="Specification ref, revision note, or takeoff reference..."
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="flex items-center justify-between bg-[var(--cep-canvas)] p-2.5 rounded-[4px]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsNSI}
                    onChange={(e) => setFormIsNSI(e.target.checked)}
                    className="rounded border-[var(--cep-border)]"
                  />
                  <span className="font-medium text-[var(--cep-text)]">Non-Schedule Item (NSI) — Requires Rate Analysis Approval</span>
                </label>
                <span className="font-mono-tech font-semibold text-[var(--cep-vector)] tabular-nums">
                  Est: {formatCompactCurrency(previewAmount, currency)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setAddOpen(false);
                    setEditingBoqItem(null);
                  }}
                >
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={submitting}>
                  {editingBoqItem ? (
                    <Pencil className="h-3.5 w-3.5" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {submitting
                    ? 'Saving...'
                    : editingBoqItem
                    ? 'Save Changes'
                    : 'Save BOQ Item'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Import BOQ from File Modal (PDF / Excel / CSV) */}
      {boqFileImportOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto"
          role="dialog"
          aria-label="Import BOQ from PDF or Excel File"
        >
          <div
            className="w-full max-w-4xl border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden my-6"
            style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  Import BOQ from File (PDF / Excel / CSV)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setBoqFileImportOpen(false)}
                className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <BoqFileImportPanel
              projects={projects}
              defaultProjectId={
                (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ??
                projects[0]?.id ??
                ''
              }
              currency={currency}
              importing={boqFileImporting}
              onCancel={() => setBoqFileImportOpen(false)}
              onImport={handleImportBoqFile}
            />
          </div>
        </div>
      ) : null}

      {/* Rate Analysis Modal (Phase 5D) */}
      {raModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto" role="dialog" aria-label="Rate Analysis Editor">
          <div className="w-full max-w-2xl border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden my-6" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  {raEditTarget
                    ? raEditTarget.lifecycleStatus === 'Approved' || raEditTarget.lifecycleStatus === 'Superseded'
                      ? `New Rate Analysis Revision (${raEditTarget.itemNo} v${raEditTarget.versionNo + 1})`
                      : `Edit Rate Analysis (${raEditTarget.itemNo})`
                    : 'New Rate Analysis & NSI Estimation'}
                </h2>
              </div>
              <button type="button" onClick={() => setRaModalOpen(false)} className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveRateAnalysis(e)} className="p-3 space-y-3 text-[12px] max-h-[80vh] overflow-y-auto">
              {raFormError ? (
                <div className="bg-[var(--cep-err-bg)] border border-[var(--cep-err)] text-[var(--cep-err)] p-2 rounded-[4px]">
                  {raFormError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="ra-form-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">Target Project</label>
                  <select
                    id="ra-form-project"
                    value={raProjectId}
                    onChange={(e) => {
                      setRaProjectId(e.target.value);
                      setRaBoqItemId(null);
                    }}
                    disabled={Boolean(raEditTarget)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ra-form-item-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">Item No.</label>
                  <input
                    id="ra-form-item-no"
                    type="text"
                    value={raItemNo}
                    onChange={(e) => setRaItemNo(e.target.value)}
                    className="w-full h-8 px-2 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="ra-form-boq-link" className="block label-caps text-[var(--cep-text-muted)] mb-1">Linked BOQ NSI Item (Optional)</label>
                  <select
                    id="ra-form-boq-link"
                    value={raBoqItemId ?? ''}
                    onChange={(e) => setRaBoqItemId(e.target.value || null)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  >
                    <option value="">Standalone (No BOQ Item Linked)</option>
                    {boqItems
                      .filter((b) => b.projectId === raProjectId && b.isNSI)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.itemNo} — {b.description.slice(0, 48)}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ra-form-chapter" className="block label-caps text-[var(--cep-text-muted)] mb-1">Chapter</label>
                  <input
                    id="ra-form-chapter"
                    type="text"
                    value={raChapter}
                    onChange={(e) => setRaChapter(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="ra-form-unit" className="block label-caps text-[var(--cep-text-muted)] mb-1">Unit</label>
                  <input
                    id="ra-form-unit"
                    type="text"
                    value={raUnit}
                    onChange={(e) => setRaUnit(e.target.value)}
                    placeholder="m²"
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="ra-form-unit-basis" className="block label-caps text-[var(--cep-text-muted)] mb-1">Unit Basis</label>
                  <input
                    id="ra-form-unit-basis"
                    type="text"
                    value={raUnitBasis}
                    onChange={(e) => setRaUnitBasis(e.target.value)}
                    placeholder="Per Square Metre"
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ra-form-description" className="block label-caps text-[var(--cep-text-muted)] mb-1">Item Description</label>
                <textarea
                  id="ra-form-description"
                  rows={2}
                  value={raDescription}
                  onChange={(e) => setRaDescription(e.target.value)}
                  placeholder="Detailed technical description of NSI work item..."
                  className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              {/* Resources Section */}
              <div className="border border-[var(--cep-border)] p-2.5 rounded-[4px] space-y-2 bg-[var(--cep-canvas)]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--cep-text)]">Resource Breakdown (Material, Labour, Equipment)</span>
                  <CommandButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setRaResources([
                        ...raResources,
                        {
                          id: `res-${Date.now()}`,
                          category: 'material',
                          description: '',
                          unit: 'Unit',
                          quantity: 1,
                          unitRate: 0,
                          totalAmount: 0,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3 w-3" /> Add Resource
                  </CommandButton>
                </div>
                {raResources.map((res, index) => (
                  <div key={res.id} className="grid grid-cols-12 gap-1.5 items-center">
                    <select
                      value={res.category}
                      onChange={(e) => {
                        const copy = [...raResources];
                        copy[index] = {
                          ...copy[index],
                          category: e.target.value as RateAnalysisResourceEntry['category'],
                        };
                        setRaResources(copy);
                      }}
                      className="col-span-2 h-7 px-1 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    >
                      <option value="material">Material</option>
                      <option value="labour">Labour</option>
                      <option value="equipment">Equipment</option>
                      <option value="carriage">Carriage</option>
                      <option value="lead_lift">Lead &amp; Lift</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="text"
                      value={res.description}
                      onChange={(e) => {
                        const copy = [...raResources];
                        copy[index] = { ...copy[index], description: e.target.value };
                        setRaResources(copy);
                      }}
                      placeholder="Resource description..."
                      className="col-span-3 h-7 px-1.5 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <input
                      type="text"
                      value={res.unit}
                      onChange={(e) => {
                        const copy = [...raResources];
                        copy[index] = { ...copy[index], unit: e.target.value };
                        setRaResources(copy);
                      }}
                      placeholder="Unit"
                      className="col-span-1 h-7 px-1 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={Number.isFinite(res.quantity) ? res.quantity : ''}
                      onChange={(e) => {
                        const copy = [...raResources];
                        copy[index] = {
                          ...copy[index],
                          quantity: e.target.value === '' ? Number.NaN : Number(e.target.value),
                        };
                        setRaResources(copy);
                      }}
                      placeholder="Qty"
                      className="col-span-2 h-7 px-1 font-mono-tech text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={Number.isFinite(res.unitRate) ? res.unitRate : ''}
                      onChange={(e) => {
                        const copy = [...raResources];
                        copy[index] = {
                          ...copy[index],
                          unitRate: e.target.value === '' ? Number.NaN : Number(e.target.value),
                        };
                        setRaResources(copy);
                      }}
                      placeholder="Rate"
                      className="col-span-3 h-7 px-1 font-mono-tech text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <button
                      type="button"
                      onClick={() => setRaResources(raResources.filter((_, i) => i !== index))}
                      className="col-span-1 p-1 text-[var(--cep-err)] hover:opacity-75 flex justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Additions / Deductions Components */}
              <div className="border border-[var(--cep-border)] p-2.5 rounded-[4px] space-y-2 bg-[var(--cep-canvas)]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--cep-text)]">Rate Components (Overhead, Profit, Taxes, Deductions)</span>
                  <CommandButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setRaComponents([
                        ...raComponents,
                        {
                          id: `comp-${Date.now()}`,
                          name: 'Contractor Overhead & Profit',
                          type: 'percentage',
                          operation: 'addition',
                          value: 15,
                          basis: 'direct_cost',
                          calculatedAmount: 0,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3 w-3" /> Add Component
                  </CommandButton>
                </div>
                {raComponents.map((comp, index) => (
                  <div key={comp.id} className="grid grid-cols-12 gap-1.5 items-center">
                    <input
                      type="text"
                      value={comp.name}
                      onChange={(e) => {
                        const copy = [...raComponents];
                        copy[index] = { ...copy[index], name: e.target.value };
                        setRaComponents(copy);
                      }}
                      placeholder="Component name..."
                      className="col-span-3 h-7 px-1.5 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <select
                      value={comp.operation ?? 'addition'}
                      onChange={(e) => {
                        const copy = [...raComponents];
                        copy[index] = {
                          ...copy[index],
                          operation: e.target.value as 'addition' | 'deduction',
                        };
                        setRaComponents(copy);
                      }}
                      className="col-span-2 h-7 px-1 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    >
                      <option value="addition">Add (+)</option>
                      <option value="deduction">Deduct (-)</option>
                    </select>
                    <select
                      value={comp.type}
                      onChange={(e) => {
                        const copy = [...raComponents];
                        copy[index] = {
                          ...copy[index],
                          type: e.target.value as RateAnalysisComponent['type'],
                        };
                        setRaComponents(copy);
                      }}
                      className="col-span-2 h-7 px-1 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    >
                      <option value="percentage">%</option>
                      <option value="fixed">Fixed</option>
                    </select>
                    <select
                      value={comp.basis}
                      onChange={(e) => {
                        const copy = [...raComponents];
                        copy[index] = {
                          ...copy[index],
                          basis: e.target.value as RateAnalysisComponent['basis'],
                        };
                        setRaComponents(copy);
                      }}
                      className="col-span-2 h-7 px-1 text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    >
                      <option value="direct_cost">Direct Cost</option>
                      <option value="material_cost">Material</option>
                      <option value="labour_cost">Labour</option>
                      <option value="subtotal">Subtotal</option>
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={Number.isFinite(comp.value) ? comp.value : ''}
                      onChange={(e) => {
                        const copy = [...raComponents];
                        copy[index] = {
                          ...copy[index],
                          value: e.target.value === '' ? Number.NaN : Number(e.target.value),
                        };
                        setRaComponents(copy);
                      }}
                      placeholder="Value"
                      className="col-span-2 h-7 px-1 font-mono-tech text-[11px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                    />
                    <button
                      type="button"
                      onClick={() => setRaComponents(raComponents.filter((_, i) => i !== index))}
                      className="col-span-1 p-1 text-[var(--cep-err)] hover:opacity-75 flex justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label htmlFor="ra-form-justification" className="block label-caps text-[var(--cep-text-muted)] mb-1">Source Justification &amp; Market References</label>
                <textarea
                  id="ra-form-justification"
                  rows={2}
                  value={raSourceJustification}
                  onChange={(e) => setRaSourceJustification(e.target.value)}
                  className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              {/* Live Preview Summary */}
              {(() => {
                try {
                  const evalLive = evaluateRateAnalysis(raResources, raComponents, 'Draft');
                  return (
                    <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] p-2.5 rounded-[4px] font-mono-tech text-[11px] space-y-1">
                      <div className="flex justify-between"><span>Direct Cost:</span> <span>{evalLive.directCost.toLocaleString()} {currency}</span></div>
                      <div className="flex justify-between"><span>Additions / Deductions:</span> <span>+{evalLive.additionsTotal} / -{evalLive.deductionsTotal}</span></div>
                      <div className="flex justify-between font-bold text-[var(--cep-vector)] pt-1 border-t border-[var(--cep-border)]">
                        <span>Final Analyzed Rate:</span> <span>{evalLive.finalAnalyzedRate.toLocaleString()} {currency} / {raUnit}</span>
                      </div>
                    </div>
                  );
                } catch (err) {
                  return (
                    <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)] p-2.5 rounded-[4px] text-[11px]">
                      {err instanceof Error ? err.message : 'Invalid numeric input in rate breakdown.'}
                    </div>
                  );
                }
              })()}

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setRaModalOpen(false)}>
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={raSubmitting}>
                  <Calculator className="h-3.5 w-3.5" />
                  {raSubmitting ? 'Saving...' : 'Save Rate Analysis'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Review / Approval Modal (Phase 5D) */}
      {raReviewModalTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-label="Rate Analysis Review Decision">
          <div className="w-full max-w-md border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                {raReviewAction === 'approve' ? (
                  <ShieldCheck className="h-4 w-4 text-[var(--cep-ok)]" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[var(--cep-err)]" />
                )}
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  {raReviewAction === 'approve' ? 'Approve Rate Analysis' : 'Reject Rate Analysis'} ({raReviewModalTarget.itemNo})
                </h2>
              </div>
              <button type="button" onClick={() => setRaReviewModalTarget(null)} className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleReviewRateAnalysisSubmit(e)} className="p-3 space-y-3 text-[12px]">
              {raReviewError ? (
                <div className="bg-[var(--cep-err-bg)] border border-[var(--cep-err)] text-[var(--cep-err)] p-2 rounded-[4px]">
                  {raReviewError}
                </div>
              ) : null}
              <div>
                <label htmlFor="ra-review-notes" className="block label-caps text-[var(--cep-text-muted)] mb-1">Consultant Review Notes &amp; Justification</label>
                <textarea
                  id="ra-review-notes"
                  rows={3}
                  value={raReviewNotes}
                  onChange={(e) => setRaReviewNotes(e.target.value)}
                  placeholder={raReviewAction === 'approve' ? 'Approved per technical review of material resources and overheads.' : 'Rejected due to excessive material unit rates.'}
                  className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setRaReviewModalTarget(null)}>
                  Cancel
                </CommandButton>
                <CommandButton
                  type="submit"
                  variant={raReviewAction === 'approve' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={raReviewing}
                >
                  {raReviewAction === 'approve' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 text-[var(--cep-err)]" />
                  )}
                  {raReviewing ? 'Processing...' : raReviewAction === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Import MRS CSV Modal */}
      {importOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog">
          <div className="w-full max-w-lg border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  Import KPK MRS Rates (CSV)
                </h2>
              </div>
              <button type="button" onClick={() => setImportOpen(false)} className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleImportCsv(e)} className="p-3 space-y-3 text-[12px]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Schedule Edition</label>
                  <input
                    type="text"
                    value={importEdition}
                    onChange={(e) => setImportEdition(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
                <div>
                  <label className="block label-caps text-[var(--cep-text-muted)] mb-1">District</label>
                  <input
                    type="text"
                    value={importDistrict}
                    onChange={(e) => setImportDistrict(e.target.value)}
                    className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Source Document &amp; Gazette Ref</label>
                <input
                  type="text"
                  value={importSourceDoc}
                  onChange={(e) => setImportSourceDoc(e.target.value)}
                  className="w-full h-8 px-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">CSV Data (itemCode, department, chapter, description, unit, rateBasis, compositeRate, labourRate, pageRef)</label>
                <textarea
                  rows={5}
                  value={importCsvText}
                  onChange={(e) => setImportCsvText(e.target.value)}
                  className="w-full p-2 font-mono-tech text-[11px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setImportOpen(false)}>
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={importing}>
                  <Upload className="h-3.5 w-3.5" />
                  {importing ? 'Importing...' : 'Import & Tag Unverified'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Verify Rate Modal */}
      {verifyModalTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog">
          <div className="w-full max-w-md border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--cep-ok)]" />
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  Verify Official MRS Rate ({verifyModalTarget.itemCode})
                </h2>
              </div>
              <button type="button" onClick={() => setVerifyModalTarget(null)} className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleVerifySubmit(e)} className="p-3 space-y-3 text-[12px]">
              <div>
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Verification Status</label>
                <select
                  value={verifyStatusVal}
                  onChange={(e) => setVerifyStatusVal(e.target.value as RateSource)}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                >
                  <option value="Verified Official MRS Rate">Verified Official MRS Rate</option>
                  <option value="Imported — Not Verified">Imported — Not Verified</option>
                  <option value="Rejected">Rejected</option>
                  <option value="Superseded">Superseded</option>
                </select>
              </div>

              <div>
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Documentary Evidence &amp; Notes</label>
                <textarea
                  rows={3}
                  value={verifyEvidenceText}
                  onChange={(e) => setVerifyEvidenceText(e.target.value)}
                  placeholder="Cross-checked against KPK Finance Dept Notification No. ... Page ..."
                  className="w-full p-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setVerifyModalTarget(null)}>
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={verifying}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {verifying ? 'Saving...' : 'Confirm Verification'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Insert into BOQ Modal */}
      {insertModalTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog">
          <div className="w-full max-w-md border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden" style={{ boxShadow: 'var(--cep-shadow-flyout)' }}>
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <ArrowRight className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-semibold text-[var(--cep-text)]">
                  Insert MRS Item {insertModalTarget.itemCode} into BOQ
                </h2>
              </div>
              <button type="button" onClick={() => setInsertModalTarget(null)} className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleInsertSubmit(e)} className="p-3 space-y-3 text-[12px]">
              <div>
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Target Project</label>
                <select
                  value={insertProjectId}
                  onChange={(e) => setInsertProjectId(e.target.value)}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block label-caps text-[var(--cep-text-muted)] mb-1">Takeoff Quantity ({insertModalTarget.unit})</label>
                <input
                  type="number"
                  step="any"
                  value={insertQuantity}
                  onChange={(e) => setInsertQuantity(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono-tech rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>

              <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-2 rounded-[4px] text-[11px] space-y-1">
                <div><span className="text-[var(--cep-text-muted)]">Rate:</span> {insertModalTarget.compositeRate.toLocaleString()} {currency} per {insertModalTarget.unit}</div>
                <div><span className="text-[var(--cep-text-muted)]">Source:</span> {insertModalTarget.sourceDocument} ({insertModalTarget.pageReference})</div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setInsertModalTarget(null)}>
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={inserting}>
                  <Plus className="h-3.5 w-3.5" />
                  {inserting ? 'Inserting...' : 'Insert into BOQ'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete BOQ Item"
        description={
          deleteTarget
            ? `Remove BOQ Item ${deleteTarget.itemNo} (${deleteTarget.description})?`
            : ''
        }
        confirmLabel="Delete BOQ Item"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
