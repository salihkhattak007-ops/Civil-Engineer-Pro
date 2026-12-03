/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { Suspense, lazy } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { WorkbenchShell } from './components/shell/WorkbenchShell';
import { DashboardWorkspace } from './modules/dashboard/DashboardWorkspace';
import { getModuleById } from './modules/registry';
import { WorkspaceModuleView } from './modules/WorkspaceModuleView';
import { AppStateProvider, useAppState } from './state/AppStateContext';

const AiAgentsWorkspace = lazy(() =>
  import('./modules/ai/AiAgentsWorkspace').then((m) => ({ default: m.AiAgentsWorkspace }))
);
const AiCenterWorkspace = lazy(() =>
  import('./modules/ai/AiCenterWorkspace').then((m) => ({ default: m.AiCenterWorkspace }))
);
const ArchitectureWorkspace = lazy(() =>
  import('./modules/architecture/ArchitectureWorkspace').then((m) => ({ default: m.ArchitectureWorkspace }))
);
const AutomationCenterWorkspace = lazy(() =>
  import('./modules/automation/AutomationCenterWorkspace').then((m) => ({ default: m.AutomationCenterWorkspace }))
);
const BusinessManagementWorkspace = lazy(() =>
  import('./modules/business/BusinessManagementWorkspace').then((m) => ({ default: m.BusinessManagementWorkspace }))
);
const GoogleBusinessWorkspace = lazy(() =>
  import('./modules/business/GoogleBusinessWorkspace').then((m) => ({ default: m.GoogleBusinessWorkspace }))
);
const CadBimWorkspace = lazy(() =>
  import('./modules/cad/CadBimWorkspace').then((m) => ({ default: m.CadBimWorkspace }))
);
const CivilEngineeringWorkspace = lazy(() =>
  import('./modules/civil/CivilEngineeringWorkspace').then((m) => ({ default: m.CivilEngineeringWorkspace }))
);
const ConstructionManagementWorkspace = lazy(() =>
  import('./modules/construction/ConstructionManagementWorkspace').then((m) => ({
    default: m.ConstructionManagementWorkspace,
  }))
);
const ContractsProcurementWorkspace = lazy(() =>
  import('./modules/contracts/ContractsProcurementWorkspace').then((m) => ({
    default: m.ContractsProcurementWorkspace,
  }))
);
const DocumentsWorkspace = lazy(() =>
  import('./modules/documents/DocumentsWorkspace').then((m) => ({ default: m.DocumentsWorkspace }))
);
const GeotechnicalWorkspace = lazy(() =>
  import('./modules/geotech/GeotechnicalWorkspace').then((m) => ({ default: m.GeotechnicalWorkspace }))
);
const KnowledgeHubWorkspace = lazy(() =>
  import('./modules/knowledge/KnowledgeHubWorkspace').then((m) => ({ default: m.KnowledgeHubWorkspace }))
);
const PluginMarketplaceWorkspace = lazy(() =>
  import('./modules/plugins/PluginMarketplaceWorkspace').then((m) => ({
    default: m.PluginMarketplaceWorkspace,
  }))
);
const ProjectsFoundationWorkspace = lazy(() =>
  import('./modules/projects/ProjectsFoundationWorkspace').then((m) => ({
    default: m.ProjectsFoundationWorkspace,
  }))
);
const QaqcHseWorkspace = lazy(() =>
  import('./modules/qaqc/QaqcHseWorkspace').then((m) => ({ default: m.QaqcHseWorkspace }))
);
const QuantitySurveyingWorkspace = lazy(() =>
  import('./modules/qs/QuantitySurveyingWorkspace').then((m) => ({ default: m.QuantitySurveyingWorkspace }))
);
const RoadsHighwaysWorkspace = lazy(() =>
  import('./modules/roads/RoadsHighwaysWorkspace').then((m) => ({ default: m.RoadsHighwaysWorkspace }))
);
const SettingsWorkspace = lazy(() =>
  import('./modules/settings/SettingsWorkspace').then((m) => ({ default: m.SettingsWorkspace }))
);
const StructuralEngineeringWorkspace = lazy(() =>
  import('./modules/structural/StructuralEngineeringWorkspace').then((m) => ({
    default: m.StructuralEngineeringWorkspace,
  }))
);
const Studio3DWorkspace = lazy(() =>
  import('./modules/studio3d/Studio3DWorkspace').then((m) => ({ default: m.Studio3DWorkspace }))
);
const SurveyingGisWorkspace = lazy(() =>
  import('./modules/surveying/SurveyingGisWorkspace').then((m) => ({ default: m.SurveyingGisWorkspace }))
);
const TopographicSurveyWorkspace = lazy(() =>
  import('./modules/topography/TopographicSurveyWorkspace').then((m) => ({
    default: m.TopographicSurveyWorkspace,
  }))
);
const WaterEnvironmentalWorkspace = lazy(() =>
  import('./modules/water/WaterEnvironmentalWorkspace').then((m) => ({
    default: m.WaterEnvironmentalWorkspace,
  }))
);

function WorkspaceLoadingFallback() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div
        className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-4 py-3 rounded-[6px] text-[12.5px] font-medium text-[var(--cep-text-secondary)]"
        style={{ boxShadow: 'var(--cep-shadow-card)' }}
      >
        Loading engineering module…
      </div>
    </div>
  );
}

function ActiveModuleRouter() {
  const { loading, activeModule } = useAppState();

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div
          className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-4 py-3 rounded-[6px] text-[12.5px] font-medium text-[var(--cep-text-secondary)]"
          style={{ boxShadow: 'var(--cep-shadow-card)' }}
        >
          Initializing Civil Engineer Pro workspace…
        </div>
      </div>
    );
  }

  const renderModule = () => {
    if (activeModule === 'dashboard') return <DashboardWorkspace />;
    if (activeModule === 'projects') return <ProjectsFoundationWorkspace />;
    if (activeModule === 'civil-engineering') return <CivilEngineeringWorkspace />;
    if (activeModule === 'quantity-surveying') return <QuantitySurveyingWorkspace />;
    if (activeModule === 'surveying-gis') return <SurveyingGisWorkspace />;
    if (activeModule === 'topographic-survey') return <TopographicSurveyWorkspace />;
    if (activeModule === 'structural-engineering') return <StructuralEngineeringWorkspace />;
    if (activeModule === 'architecture') return <ArchitectureWorkspace />;
    if (activeModule === 'cad-bim') return <CadBimWorkspace />;
    if (activeModule === 'studio-3d') return <Studio3DWorkspace />;
    if (activeModule === 'roads-highways') return <RoadsHighwaysWorkspace />;
    if (activeModule === 'geotechnical') return <GeotechnicalWorkspace />;
    if (activeModule === 'water-environmental') return <WaterEnvironmentalWorkspace />;
    if (activeModule === 'construction-management') return <ConstructionManagementWorkspace />;
    if (activeModule === 'qaqc-hse') return <QaqcHseWorkspace />;
    if (activeModule === 'documents-reports') return <DocumentsWorkspace />;
    if (activeModule === 'contracts-procurement') return <ContractsProcurementWorkspace />;
    if (activeModule === 'business-management') return <BusinessManagementWorkspace />;
    if (activeModule === 'google-business') return <GoogleBusinessWorkspace />;
    if (activeModule === 'knowledge-hub') return <KnowledgeHubWorkspace />;
    if (activeModule === 'ai-center') return <AiCenterWorkspace />;
    if (activeModule === 'ai-agents') return <AiAgentsWorkspace />;
    if (activeModule === 'automation-center') return <AutomationCenterWorkspace />;
    if (activeModule === 'plugin-marketplace') return <PluginMarketplaceWorkspace />;
    if (activeModule === 'settings') return <SettingsWorkspace />;

    const mod = getModuleById(activeModule);
    return <WorkspaceModuleView module={mod} />;
  };

  return (
    <ErrorBoundary key={activeModule} inline>
      <Suspense fallback={<WorkspaceLoadingFallback />}>{renderModule()}</Suspense>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppStateProvider>
        <WorkbenchShell>
          <ActiveModuleRouter />
        </WorkbenchShell>
      </AppStateProvider>
    </ErrorBoundary>
  );
}
