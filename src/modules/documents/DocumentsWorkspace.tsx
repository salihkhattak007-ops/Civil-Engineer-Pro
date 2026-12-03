import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileCheck2,
  FileDown,
  FilePlus2,
  FileText,
  HardDriveUpload,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type PillTone,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import {
  DOCUMENT_ACCEPT_STRING,
  formatFileSize,
  VALID_DOCUMENT_STATUSES,
  VALID_DOCUMENT_TYPES,
  validateDocumentInput,
  validateUploadFile,
} from '../../services/domainValidators';
import { ROLE_LABELS, hasPermission } from '../../security/rbac';
import type { PdfExportResult } from '../../services/pdfReportExporter';
import { useAppState } from '../../state/AppStateContext';
import type { DocumentRecord, DocumentStatus, DocumentType } from '../../types/domain';

function docStatusTone(status: DocumentStatus): PillTone {
  if (status === 'Approved') return 'ok';
  if (status === 'Issued') return 'vector';
  if (status === 'In Review') return 'warn';
  return 'neutral';
}

function syncTone(syncState: DocumentRecord['syncState']): PillTone {
  if (syncState === 'synced') return 'ok';
  if (syncState === 'conflict') return 'err';
  return 'warn';
}

export function DocumentsWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createDocument,
    attachFileToDocument,
    deleteDocument,
  } = useAppState();

  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  const [registerOpen, setRegisterOpen] = useState(false);
  const [formProjectId, setFormProjectId] = useState<string>('');
  const [formDocNo, setFormDocNo] = useState<string>('');
  const [formType, setFormType] = useState<DocumentType>('Drawing');
  const [formStatus, setFormStatus] = useState<DocumentStatus>('Draft');
  const [formRevision, setFormRevision] = useState<string>('R0');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formFile, setFormFile] = useState<File | null>(null);
  const [formFileError, setFormFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [attachProgress, setAttachProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);
  const [archivingPdf, setArchivingPdf] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);

  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const modalFileInputRef = useRef<HTMLInputElement | null>(null);

  const documents = snapshot?.documents ?? [];
  const projects = snapshot?.projects ?? [];

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents
      .filter((doc) => {
        if (projectFilter !== 'ALL' && doc.projectId !== projectFilter) return false;
        if (typeFilter !== 'ALL' && doc.type !== typeFilter) return false;
        if (q) {
          const hay = `${doc.docNo} ${doc.title} ${doc.author} ${doc.fileName ?? ''} ${doc.type}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }, [documents, projectFilter, searchQuery, typeFilter]);

  const selectedDoc = useMemo(() => {
    if (selectedDocId) {
      const found = filteredDocuments.find((d) => d.id === selectedDocId);
      if (found) return found;
    }
    return filteredDocuments[0] ?? null;
  }, [filteredDocuments, selectedDocId]);

  if (!snapshot) return null;

  const canCreate = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const canApprove = activeUser ? hasPermission(activeUser.role, 'doc:approve') : false;
  const canDelete = activeUser
    ? hasPermission(activeUser.role, 'doc:approve') || hasPermission(activeUser.role, 'project:delete')
    : false;

  const attachedCount = documents.filter((d) => Boolean(d.storagePath || d.downloadUrl || d.fileName)).length;
  const pendingCount = documents.filter((d) => d.syncState === 'pending').length;
  const approvedCount = documents.filter((d) => d.status === 'Approved').length;

  const openRegisterModal = () => {
    const defaultProj =
      (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ?? projects[0]?.id ?? '';
    setFormProjectId(defaultProj);
    setFormDocNo(`CEP-DWG-2026-${String(documents.length + 101)}`);
    setFormType('Drawing');
    setFormStatus('Draft');
    setFormRevision('R0');
    setFormTitle('');
    setFormFile(null);
    setFormFileError(null);
    setFormError(null);
    setUploadProgress(null);
    setRegisterOpen(true);
  };

  const handleModalFileSelect = (file: File | null) => {
    setFormError(null);
    if (!file) {
      setFormFile(null);
      setFormFileError(null);
      return;
    }
    const validation = validateUploadFile(file, 'document');
    if (!validation.valid) {
      setFormFile(null);
      setFormFileError(validation.errors.join(' '));
      return;
    }
    setFormFile(file);
    setFormFileError(null);
  };

  const handleSubmitRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const metaErrors = validateDocumentInput({
      projectId: formProjectId,
      docNo: formDocNo,
      title: formTitle,
      revision: formRevision,
    });
    if (metaErrors.length > 0) {
      setFormError(metaErrors.join(' '));
      return;
    }
    if (formFileError) {
      setFormError(formFileError);
      return;
    }

    setSubmitting(true);
    setUploadProgress(formFile ? 5 : null);
    try {
      const created = await createDocument({
        projectId: formProjectId,
        docNo: formDocNo,
        type: formType,
        title: formTitle,
        revision: formRevision,
        status: formStatus,
        file: formFile,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setSelectedDocId(created.id);
      setRegisterOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: formFile
          ? `Attached '${created.fileName ?? formFile.name}' and registered ${created.docNo} in IndexedDB.`
          : `Registered ${created.docNo} in local IndexedDB register.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to register document.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleAttachToSelected = async (file: File | null) => {
    if (!file || !selectedDoc) return;
    setStatusMessage(null);
    const validation = validateUploadFile(file, 'document');
    if (!validation.valid) {
      setStatusMessage({ tone: 'err', text: validation.errors.join(' ') });
      return;
    }
    setAttachProgress(5);
    try {
      const updated = await attachFileToDocument(selectedDoc.id, file, (pct) =>
        setAttachProgress(pct)
      );
      setStatusMessage({
        tone: 'ok',
        text: `Attached '${updated.fileName ?? file.name}' (${formatFileSize(updated.fileSize)}) to ${updated.docNo}.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to upload file attachment.',
      });
    } finally {
      setAttachProgress(null);
      if (attachInputRef.current) attachInputRef.current.value = '';
    }
  };

  const confirmDeleteDoc = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setStatusMessage(null);
    try {
      await deleteDocument(target.id);
      if (selectedDocId === target.id) setSelectedDocId(null);
      setStatusMessage({
        tone: 'ok',
        text: `Deleted document ${target.docNo} (${target.title}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete document.',
      });
    }
  };

  const pdfActor = {
    name: activeUser?.name ?? 'Field Engineer',
    roleLabel: activeUser ? ROLE_LABELS[activeUser.role] : 'Engineer',
  };

  const handleExportRegisterPdf = async () => {
    setStatusMessage(null);
    try {
      const selectedFilterProject =
        projectFilter !== 'ALL' ? projectById.get(projectFilter) : null;
      const { generateDocumentRegisterPdf, downloadPdfResult } = await import(
        '../../services/pdfReportExporter'
      );
      const result = generateDocumentRegisterPdf({
        documents: filteredDocuments,
        projects,
        projectFilterLabel: selectedFilterProject
          ? `${selectedFilterProject.code} - ${selectedFilterProject.name}`
          : `All Projects (${projects.length})`,
        typeFilter,
        searchQuery,
        actor: pdfActor,
      });
      downloadPdfResult(result);
      setStatusMessage({
        tone: 'ok',
        text: `Exported ${result.filename} (${result.pageCount} page${result.pageCount > 1 ? 's' : ''}, ${formatFileSize(result.bytes.byteLength)}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to export Document Register PDF.',
      });
    }
  };

  const handleExportProjectSummaryPdf = async () => {
    setStatusMessage(null);
    try {
      const targetProjId = projectFilter !== 'ALL' ? projectFilter : null;
      const { generateProjectSummaryPdf, downloadPdfResult } = await import(
        '../../services/pdfReportExporter'
      );
      const result = generateProjectSummaryPdf({
        snapshot,
        projectId: targetProjId,
        actor: pdfActor,
      });
      downloadPdfResult(result);
      setStatusMessage({
        tone: 'ok',
        text: `Exported ${result.filename} (${result.pageCount} page${result.pageCount > 1 ? 's' : ''}, ${formatFileSize(result.bytes.byteLength)}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to export Project Summary PDF.',
      });
    }
  };

  const handleExportSelectedDocPdf = async () => {
    if (!selectedDoc) return;
    setStatusMessage(null);
    try {
      const { generateSingleDocumentSummaryPdf, downloadPdfResult } = await import(
        '../../services/pdfReportExporter'
      );
      const result = generateSingleDocumentSummaryPdf({
        document: selectedDoc,
        project: projectById.get(selectedDoc.projectId) ?? null,
        actor: pdfActor,
      });
      downloadPdfResult(result);
      setStatusMessage({
        tone: 'ok',
        text: `Exported ${result.filename} (${result.pageCount} page${result.pageCount > 1 ? 's' : ''}, ${formatFileSize(result.bytes.byteLength)}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to export Document Summary PDF.',
      });
    }
  };

  const archivePdfResultToRegister = async (
    result: PdfExportResult,
    docType: DocumentType
  ) => {
    const targetProjId =
      (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ?? projects[0]?.id;
    if (!targetProjId) {
      setStatusMessage({ tone: 'err', text: 'Select or create a project before archiving PDFs.' });
      return;
    }
    setArchivingPdf(true);
    setStatusMessage(null);
    try {
      const pdfBuffer = result.bytes.slice().buffer;
      const pdfFile = new File([pdfBuffer], result.filename, {
        type: 'application/pdf',
      });
      const created = await createDocument({
        projectId: targetProjId,
        docNo: `CEP-PDF-${Date.now().toString().slice(-6)}`,
        type: docType,
        title: result.title,
        revision: 'R0',
        status: 'Issued',
        file: pdfFile,
      });
      setSelectedDocId(created.id);
      setStatusMessage({
        tone: 'ok',
        text: `Archived '${created.fileName ?? result.filename}' (${formatFileSize(result.bytes.byteLength)}) to Document Register (${created.docNo}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to archive PDF report.',
      });
    } finally {
      setArchivingPdf(false);
    }
  };

  const handleArchiveProjectSummaryPdf = async () => {
    try {
      const targetProjId = projectFilter !== 'ALL' ? projectFilter : null;
      const { generateProjectSummaryPdf } = await import('../../services/pdfReportExporter');
      const result = generateProjectSummaryPdf({
        snapshot,
        projectId: targetProjId,
        actor: pdfActor,
      });
      await archivePdfResultToRegister(result, 'MPR');
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate Project Summary PDF.',
      });
    }
  };

  const columns: TableColumn<DocumentRecord>[] = [
    {
      key: 'docNo',
      header: 'Doc No.',
      render: (row) => (
        <span className="text-[var(--cep-vector)] whitespace-nowrap">{row.docNo}</span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => <span className="whitespace-nowrap">{row.type}</span>,
    },
    {
      key: 'title',
      header: 'Title',
      render: (row) => (
        <span className="font-sans text-[12px] font-medium text-[var(--cep-text)] truncate block max-w-[200px] lg:max-w-[240px]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'rev',
      header: 'Rev',
      render: (row) => <span className="whitespace-nowrap">{row.revision}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusPill tone={docStatusTone(row.status)}>{row.status}</StatusPill>,
    },
    {
      key: 'file',
      header: 'Storage File',
      render: (row) =>
        row.fileName ? (
          <span className="inline-flex items-center gap-1 text-[var(--cep-ok)] whitespace-nowrap">
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate max-w-[110px]">{row.fileName}</span>
            <span className="text-[var(--cep-text-unit)]">({formatFileSize(row.fileSize)})</span>
          </span>
        ) : (
          <span className="text-[var(--cep-text-muted)] whitespace-nowrap">Metadata only</span>
        ),
    },
    {
      key: 'sync',
      header: 'Sync',
      render: (row) => (
        <StatusPill tone={syncTone(row.syncState)}>
          {row.syncState === 'synced' ? 'Synced' : row.syncState === 'conflict' ? 'Conflict' : 'Pending'}
        </StatusPill>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1 whitespace-nowrap">
          {row.downloadUrl ? (
            <a
              href={row.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Download ${row.docNo}`}
              onClick={(e) => e.stopPropagation()}
              className="p-1 rounded-[3px] border border-[var(--cep-border)] text-[var(--cep-vector)] hover:border-[var(--cep-vector)]"
            >
              <Download className="h-3 w-3" />
            </a>
          ) : null}
          {canDelete ? (
            <button
              type="button"
              aria-label={`Delete ${row.docNo}`}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(row);
              }}
              className="p-1 rounded-[3px] border border-[var(--cep-border)] hover:border-[var(--cep-err)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const selectedProject = selectedDoc ? projectById.get(selectedDoc.projectId) : null;

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      {/* Header Ribbon */}
      <section className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-2.5 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              16 · DOCUMENTS &amp; REPORTS
            </span>
            <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Document Control &amp; Transmittal Register
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Transmittals, DPRs, RFIs, BOQ packages, and CAD/PDF attachments persisted in local IndexedDB.
          </p>
        </div>
        <div className="flex flex-wrap items-center lg:justify-end gap-2 lg:max-w-[52%]">
          <CommandButton
            variant="secondary"
            size="sm"
            data-testid="export-register-pdf-btn"
            onClick={() => void handleExportRegisterPdf()}
          >
            <FileDown className="h-3.5 w-3.5" />
            Export Register PDF
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            data-testid="export-project-pdf-btn"
            onClick={() => void handleExportProjectSummaryPdf()}
          >
            <FileDown className="h-3.5 w-3.5" />
            {projectFilter !== 'ALL' ? 'Export Project Summary PDF' : 'Export Portfolio Summary PDF'}
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            data-testid="archive-pdf-register-btn"
            disabled={!canCreate || projects.length === 0 || archivingPdf}
            onClick={() => void handleArchiveProjectSummaryPdf()}
          >
            <Upload className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            {archivingPdf ? 'Archiving PDF...' : 'Archive Summary PDF'}
          </CommandButton>
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canCreate || projects.length === 0}
            onClick={openRegisterModal}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Register / Attach Doc
          </CommandButton>
        </div>
      </section>

      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Registered Docs</div>
          <div className="font-mono-tech text-[18px] font-semibold text-[var(--cep-text)] tabular-nums mt-0.5">
            {documents.length}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Files Attached</div>
          <div className="font-mono-tech text-[18px] font-semibold text-[var(--cep-vector)] tabular-nums mt-0.5">
            {attachedCount}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Approved</div>
          <div className="font-mono-tech text-[18px] font-semibold text-[var(--cep-ok)] tabular-nums mt-0.5">
            {approvedCount}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Pending Sync</div>
          <div className="font-mono-tech text-[18px] font-semibold text-[var(--cep-warn)] tabular-nums mt-0.5">
            {pendingCount}
          </div>
        </div>
      </section>

      {/* Status Banner */}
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
          <button
            type="button"
            aria-label="Dismiss status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Filter Bar */}
      <section className="grid grid-cols-1 sm:grid-cols-12 gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] p-2.5 rounded-[4px]">
        <div className="sm:col-span-5 flex items-center gap-2">
          <label htmlFor="doc-project-filter" className="label-caps text-[var(--cep-text-muted)] shrink-0">
            Project
          </label>
          <select
            id="doc-project-filter"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-full h-7 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
          >
            <option value="ALL">All Projects ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3 flex items-center gap-2">
          <label htmlFor="doc-type-filter" className="label-caps text-[var(--cep-text-muted)] shrink-0">
            Type
          </label>
          <select
            id="doc-type-filter"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full h-7 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
          >
            <option value="ALL">All Types</option>
            {VALID_DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-4 relative flex items-center">
          <Search className="h-3.5 w-3.5 text-[var(--cep-text-muted)] absolute left-2.5 pointer-events-none" />
          <input
            type="search"
            aria-label="Search documents"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search doc no., title, or filename..."
            className="w-full h-7 pl-8 pr-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] placeholder:text-[var(--cep-text-muted)]"
          />
        </div>
      </section>

      {/* Main Full-Width Register Table + Bottom 2-Column Document Inspector */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="w-full min-w-0">
          <DensityDataTable
            columns={columns}
            rows={filteredDocuments}
            selectedId={selectedDoc?.id ?? null}
            onSelectRow={(row) => setSelectedDocId(row.id)}
            emptyTitle="No engineering documents match the active filter"
            emptyDescription="Register a new transmittal, drawing, DPR, or upload a PDF/CAD attachment to populate the register."
            emptyAction={
              canCreate ? (
                <CommandButton variant="primary" size="sm" onClick={openRegisterModal}>
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Register Document
                </CommandButton>
              ) : undefined
            }
          />
        </div>

        {/* Selected Document Inspector */}
        <aside className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5">
            <div className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              <span className="label-caps text-[var(--cep-text)]">Selected Document Inspector</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedDoc ? (
                <StatusPill tone={docStatusTone(selectedDoc.status)}>{selectedDoc.status}</StatusPill>
              ) : null}
              {selectedDoc ? (
                <CommandButton
                  variant="secondary"
                  size="sm"
                  data-testid="export-selected-doc-pdf-btn"
                  onClick={() => void handleExportSelectedDocPdf()}
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Export Doc PDF
                </CommandButton>
              ) : null}
              {selectedDoc?.downloadUrl ? (
                <a
                  href={selectedDoc.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[var(--cep-exec)] px-2.5 text-[12px] font-medium text-white hover:bg-[var(--cep-exec-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Open File
                </a>
              ) : null}
              {selectedDoc && canCreate ? (
                <>
                  <input
                    ref={attachInputRef}
                    type="file"
                    accept={DOCUMENT_ACCEPT_STRING}
                    className="hidden"
                    aria-label="Attach local file to selected document"
                    onChange={(e) => void handleAttachToSelected(e.target.files?.[0] ?? null)}
                  />
                  <CommandButton
                    variant="secondary"
                    size="sm"
                    disabled={attachProgress !== null}
                    onClick={() => attachInputRef.current?.click()}
                  >
                    <HardDriveUpload className="h-3.5 w-3.5" />
                    {selectedDoc.fileName ? 'Replace File' : 'Attach File'}
                  </CommandButton>
                </>
              ) : null}
              {selectedDoc && canDelete ? (
                <CommandButton
                  variant="destructive"
                  size="sm"
                  onClick={() => setDeleteTarget(selectedDoc)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </CommandButton>
              ) : null}
            </div>
          </div>

          {selectedDoc ? (
            <div>
              {attachProgress !== null ? (
                <div className="px-3 py-2 border-b border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60">
                  <div className="flex items-center justify-between text-[11px] font-mono-tech text-[var(--cep-vector)] mb-1">
                    <span>Attaching file...</span>
                    <span>{attachProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--cep-border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--cep-vector)] transition-all duration-150"
                      style={{ width: `${attachProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--cep-border-subtle)]">
                <div>
                  <PropertyGridRow label="Document No." value={selectedDoc.docNo} />
                  <PropertyGridRow
                    label="Project"
                    value={selectedProject ? `${selectedProject.code} · ${selectedProject.name}` : selectedDoc.projectId}
                    wrap
                    mono={false}
                  />
                  <PropertyGridRow label="Title" value={selectedDoc.title} wrap mono={false} />
                  <PropertyGridRow label="Type / Rev" value={`${selectedDoc.type} · ${selectedDoc.revision}`} />
                  <PropertyGridRow label="Author" value={selectedDoc.author} wrap mono={false} />
                </div>
                <div>
                  <PropertyGridRow
                    label="File Attachment"
                    value={selectedDoc.fileName ?? 'None (metadata only)'}
                    wrap
                  />
                  <PropertyGridRow label="File Size" value={formatFileSize(selectedDoc.fileSize)} />
                  <PropertyGridRow label="MIME Type" value={selectedDoc.mimeType ?? '—'} wrap />
                  <PropertyGridRow
                    label="Storage Path"
                    value={selectedDoc.storagePath ?? 'Local IndexedDB record'}
                    wrap
                  />
                  <PropertyGridRow
                    label="Sync State"
                    value={`${selectedDoc.syncState.toUpperCase()} (v${selectedDoc.version})`}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 text-[12px] text-[var(--cep-text-muted)]">
              Select a document row to inspect metadata or attach engineering files.
            </div>
          )}
        </aside>
      </section>

      {/* Register / Upload Document Modal */}
      {registerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-doc-modal-title"
        >
          <div
            className="w-full max-w-xl border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden"
            style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <FilePlus2 className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2
                  id="register-doc-modal-title"
                  className="text-[13px] font-semibold text-[var(--cep-text)]"
                >
                  Register Document &amp; Upload Attachment
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close document registration dialog"
                onClick={() => setRegisterOpen(false)}
                className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitRegister(e)} className="p-3 space-y-3">
              {formError ? (
                <div className="flex items-start gap-2 border border-[var(--cep-err)] bg-[var(--cep-err-bg)] px-2.5 py-2 rounded-[4px] text-[12px] text-[var(--cep-err)]">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="reg-doc-project"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Parent Project
                  </label>
                  <select
                    id="reg-doc-project"
                    value={formProjectId}
                    onChange={(e) => setFormProjectId(e.target.value)}
                    className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="reg-doc-no"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Document Number
                  </label>
                  <input
                    id="reg-doc-no"
                    type="text"
                    value={formDocNo}
                    onChange={(e) => setFormDocNo(e.target.value)}
                    placeholder="e.g. CEP-DWG-2026-101"
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-doc-rev"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Revision
                  </label>
                  <input
                    id="reg-doc-rev"
                    type="text"
                    value={formRevision}
                    onChange={(e) => setFormRevision(e.target.value)}
                    placeholder="R0"
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-doc-type"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Document Type
                  </label>
                  <select
                    id="reg-doc-type"
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as DocumentType)}
                    className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  >
                    {VALID_DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="reg-doc-status"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Workflow Status
                  </label>
                  <select
                    id="reg-doc-status"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as DocumentStatus)}
                    className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  >
                    {VALID_DOCUMENT_STATUSES.filter((st) => st !== 'Approved' || canApprove).map(
                      (st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="reg-doc-title"
                    className="block label-caps text-[var(--cep-text-muted)] mb-1"
                  >
                    Document Title
                  </label>
                  <input
                    id="reg-doc-title"
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Pier P4 Pile Cap Reinforcement General Arrangement"
                    className="w-full h-8 px-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div className="sm:col-span-2 border border-dashed border-[var(--cep-border)] bg-[var(--cep-canvas)]/50 p-2.5 rounded-[4px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="reg-doc-file"
                      className="label-caps text-[var(--cep-text-secondary)]"
                    >
                      Optional File Attachment (Max 25 MB · PDF, CAD, CSV, XLSX, Images)
                    </label>
                    {formFile ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleModalFileSelect(null);
                          if (modalFileInputRef.current) modalFileInputRef.current.value = '';
                        }}
                        className="text-[11px] text-[var(--cep-err)] hover:underline cursor-pointer"
                      >
                        Clear File
                      </button>
                    ) : null}
                  </div>
                  <input
                    ref={modalFileInputRef}
                    id="reg-doc-file"
                    type="file"
                    accept={DOCUMENT_ACCEPT_STRING}
                    onChange={(e) => handleModalFileSelect(e.target.files?.[0] ?? null)}
                    className="block w-full text-[12px] text-[var(--cep-text-secondary)] file:mr-2.5 file:py-1 file:px-2.5 file:rounded-[3px] file:border file:border-[var(--cep-border)] file:bg-[var(--cep-surface)] file:text-[11px] file:text-[var(--cep-text)]"
                  />
                  {formFile ? (
                    <div className="mt-1.5 font-mono-tech text-[11px] text-[var(--cep-ok)]">
                      Validated: {formFile.name} ({formatFileSize(formFile.size)})
                    </div>
                  ) : null}
                  {formFileError ? (
                    <div className="mt-1.5 text-[11px] text-[var(--cep-err)]">{formFileError}</div>
                  ) : null}
                </div>
              </div>

              {uploadProgress !== null ? (
                <div>
                  <div className="flex justify-between text-[11px] font-mono-tech text-[var(--cep-vector)] mb-1">
                    <span>Attaching file...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--cep-border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--cep-vector)] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton
                  variant="secondary"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setRegisterOpen(false)}
                >
                  Cancel
                </CommandButton>
                <CommandButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={submitting || Boolean(formFileError)}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {submitting
                    ? 'Saving...'
                    : formFile
                    ? 'Attach & Register'
                    : 'Register Document'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Engineering Document"
        description={
          deleteTarget
            ? `Delete document '${deleteTarget.docNo} — ${deleteTarget.title}' from the local IndexedDB register?`
            : ''
        }
        confirmLabel="Delete Document"
        destructive
        onConfirm={() => void confirmDeleteDoc()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
