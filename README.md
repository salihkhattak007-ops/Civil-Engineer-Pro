# CIVIL ENGINEER PRO

An offline-first civil engineering workbench built with React, TypeScript, Vite, Tailwind CSS, D3, Recharts, and Three.js. All project records, bills of quantities, calculations, survey networks, schedules, documents, and audit trails are stored locally in IndexedDB with JSON backup/restore and PDF/CSV/DXF/LandXML export.

## Core Capabilities

- **25 Integrated Engineering Modules**: Dashboard, Projects, Civil Engineering (Concrete Mix), Quantity Surveying (BOQ, MRS 2025, NSI Rate Analysis), Surveying & GIS (UTM converter + vector map), Topographic Survey & DTM, Structural Engineering (RCC beam SFD/BMD & BBS), Architecture (2D floor plan + DXF), CAD/BIM Exchange Hub, 3D Engineering Studio (Three.js), Roads & Highways, Geotechnical Engineering, Water & Environmental Hydraulics, Construction Management (CPM Gantt, EVM & voice-to-text Field Notes), QA/QC & HSE, Contracts & Procurement, Document Control, Reports & Exports, Business & Finance, Google Business, AI Center, Knowledge Hub, Automation & Workflows, Plugins & Extensions, and Settings.
- **Executive Dashboard Widgets**: Interactive D3 portfolio summary card, project schedule Gantt chart with CSV export, Engineering Unit Converter, Recharts cost analytics, Blueprint Drafting Mode, and Focus Mode.
- **2D Site Map Overlay**: Responsive canvas inside the Projects module supporting browser Geolocation pinning and tap-to-inspect project cards.
- **Offline-First Persistence & Governance**: IndexedDB storage with RBAC role switching, tamper-evident JSON backup/restore, zero-rate NSI governance, and local document/PDF archiving.

## Quick Start

### Prerequisites

- Node.js 20+ (Node 22 recommended)
- npm 10+

### Install & Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Optional Environment Variables

Copy `.env.example` to `.env` if you want to enable optional server-side AI providers in the AI Center module:

```bash
cp .env.example .env
```

The app runs fully offline in the browser without any external cloud accounts or API keys required.

## Available Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite development server on port 3000 |
| `npm run build` | Build static production bundle into `dist/` |
| `npm run preview` | Preview the production Vite build locally |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) and ESLint |
| `npm test` | Run deterministic unit tests via `tsx --test` |
| `npm run test:e2e` | Run Playwright end-to-end tests |

## GitHub Actions & GitHub Pages

This repository includes two GitHub Actions workflows:

- **CI (`.github/workflows/ci.yml`)**: Runs `npm ci`, `npm run lint`, `npm test`, and `npm run build` on pushes and pull requests to `main`.
- **GitHub Pages (`.github/workflows/static.yml`)**: Builds the static SPA with relative asset paths (`./dist`) and deploys it automatically to GitHub Pages on pushes to `main`.

To enable GitHub Pages after pushing to GitHub:
1. Open your repository **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow manually from the **Actions** tab).
