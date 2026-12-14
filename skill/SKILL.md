---
name: courseviz-golf-analytics
description: Step-by-step workflow to integrate 2D/3D Google Maps golf course visualization, bivariate Monte Carlo shot dispersion ellipses, 7x7 expected-value aimpoint optimization, live course meteorology with ISA air density physics, on-demand elevation path profiling, and Strokes Gained telemetry into a buyer's React + TypeScript project.
version: 1.0.0
---

# CourseViz Golf Geospatial & Data Science Skill

## Overview
Use this skill to add interactive golf course geospatial visualization and quantitative shot analytics to an existing React + TypeScript (Vite or compatible) web application. Instead of shipping a monolithic application, follow the numbered steps below to wire only the required modules into the buyer's project using the accompanying reference document and plain-text templates.

## Permissions & Network Scope
Declare and respect the following boundaries when applying this skill in a buyer's project:

- **File Scope (Read/Write):** Buyer's project source directory (`src/`), environment example file (`.env.example`), and `package.json`. Never read or modify files outside the workspace.
- **Required Environment Variable:** `VITE_GOOGLE_MAPS_API_KEY` (supplied by the buyer in `.env.local` or deployment secrets; never hardcode API keys or secrets in source files).
- **Allowed Outbound Hosts:**
  - `https://maps.googleapis.com` (Google Maps JavaScript API, Photorealistic 3D Maps `maps3d`, Elevation Service)
  - `https://weather.googleapis.com` (Google Maps Platform Weather API current conditions, optional)
  - `https://api.open-meteo.com` (Zero-key meteorological fallback for temperature, humidity, barometric pressure, and wind)
- **Browser Storage:** Local-only `localStorage` persistence for personal shot telemetry logs (`courseviz_shot_log_v1`). No third-party analytics, no remote telemetry exfiltration, and no binary dependencies.

## Package Contents
- `SKILL.md` — Step-by-step agent implementation guide (this file)
- `references/data-science-models.md` — Type contracts, ISA air density equations, Broadie Strokes Gained baselines, and geodesic ellipse math
- `templates/analytics-engine.ts.template` — Seeded bivariate Monte Carlo simulator, 7x7 expected-value aim optimizer, wind sensitivity sweep, and CSV exporters
- `templates/weather-service.ts.template` — Course weather client (Google Weather API primary, Open-Meteo fallback, local climatology fallback) with 10-minute caching
- `templates/dispersion-overlay.tsx.template` — Imperative `useRef`-based React component rendering 1-sigma (68%) and 2-sigma (95%) confidence ellipses and optimal aim vectors on Google Maps

---

## Step-by-Step Implementation Guide

### Step 1: Inspect the Buyer's Project & Install Dependencies
1. Inspect the buyer's `package.json` to confirm React 18/19, TypeScript, and Tailwind CSS are present.
2. Add `@vis.gl/react-google-maps` and `lucide-react` if not already installed:
   - Run `npm install @vis.gl/react-google-maps lucide-react`
3. Ensure `.env.example` documents `VITE_GOOGLE_MAPS_API_KEY=` with an empty value. Do not create any UI prompt that asks end users to paste raw API keys into the browser.

### Step 2: Add Data Contracts & Course Geometry Types
1. Read `references/data-science-models.md` to review all TypeScript interfaces (`GolfHole`, `LatLngLiteral`, `WindCondition`, `SkillProfileId`, `AtmosphericTelemetry`, `MonteCarloSummary`, `OptimalAimResult`, `ShotLogEntry`).
2. Create or update `src/types/golf.ts` in the buyer's project with those types, adapting any existing hole or course schema fields the buyer already uses.
3. Verify the buyer's geodesic helper module (`src/utils/geo.ts`) exports:
   - `calculateDistanceYards(a, b)`
   - `calculateBearing(a, b)`
   - `computeDestinationPoint(origin, distanceYards, bearingDeg)`
   - `getElevationAtDistance(hole, distanceYards)`
   - `isPositionOnGreen(pos, hole)`
   - `isPositionInSandTrap(pos, hole)`
   - `isPositionOutOfBounds(pos, hole)`
   - `recommendClub(effectiveYards)`
   - `calculateEffectiveYardage(distYards, elevChangeYards, windSpeedMph, windAngleDeg)`
   If any helper is missing, implement it using standard Haversine / spherical-Earth formulas (Earth radius `6371000` meters, `1 yard = 0.9144 meters`).

### Step 3: Install the Data Science & Monte Carlo Engine
1. Copy `templates/analytics-engine.ts.template` into the buyer's project at `src/utils/analytics.ts`.
2. Verify import paths (`../types/golf` and `./geo`) match the buyer's folder structure.
3. Confirm the module exports:
   - `SKILL_PROFILES` (Tour Pro, Scratch, Mid-Handicap 10 HCP, Recreational 20 HCP)
   - `computeAtmosphericPhysics(tempF, humidityPct, pressureHpa, altitudeFeet)`
   - `estimateExpectedStrokesToHole(distanceToPinYards, lie)`
   - `calculateShotStrokesGained(startDist, startLie, endDist, endLie, penalty)`
   - `runMonteCarloSimulation(hole, startPos, aimPos, wind, skillId, sampleCount, atmospheric, seedOffset)`
   - `optimizeAimpoint(hole, startPos, currentTarget, wind, skillId, atmospheric)`
   - `computeWindSensitivityCurve(hole, startPos, targetPos, windDirDeg, atmospheric)`
   - `downloadMonteCarloCsv(summary, hole)` and `downloadShotLogCsv(entries)`

### Step 4: Wire Live Course Meteorology & Air Density
1. Copy `templates/weather-service.ts.template` into the buyer's project at `src/utils/weather.ts`.
2. In the buyer's root map state component (e.g., `src/App.tsx`), fetch meteorology inside a `useEffect` keyed strictly on primitive dependencies (`[selectedHole.id, apiKey, weatherRefreshTick]`) to prevent redundant API calls.
3. Feed the returned `AtmosphericTelemetry` object into both `runMonteCarloSimulation` and `optimizeAimpoint` so moist air density (`kg/m^3`), density altitude (`ft`), and carry delta (`%`) dynamically shift carry projections.
4. Provide a one-click "Sync Live Wind" action that writes `atmospheric.windSpeedMph` and `atmospheric.windDirDeg` into the active `WindCondition` state.

### Step 5: Add Two-Tier Google Maps Quota Defense
1. In the buyer's entrypoint (`src/main.tsx`), register global auth/quota failure interceptors before rendering React:
   - Attach `window.gm_authFailure` to dispatch `new CustomEvent('gmp-quota-exceeded')`.
   - Wrap `console.error` to detect `OverQuotaMapError` or `QuotaExceededError` and dispatch `gmp-quota-exceeded`.
2. In the buyer's root component (`src/App.tsx`), listen for `gmp-quota-exceeded` and display a dismissible sticky top warning banner explaining that the map quota limit was reached and linking to Google Maps API key documentation.
3. Ensure `weather.ts` and any `ElevationService` calls also dispatch `gmp-quota-exceeded` when encountering HTTP `429`, `OVER_QUERY_LIMIT`, or `RESOURCE_EXHAUSTED`.

### Step 6: Render 1-Sigma / 2-Sigma Dispersion Ellipses on Google Maps
1. Wrap the buyer's map viewport with `<APIProvider apiKey={import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''}>`.
2. Ensure the `<Map>` container has an explicit non-zero height (e.g., `min-h-[500px] w-full h-full`) and a `mapId` (e.g., `mapId="DEMO_MAP_ID"` or the buyer's Cloud Map ID).
3. Copy `templates/dispersion-overlay.tsx.template` to `src/components/DispersionMapOverlay.tsx`.
4. Mount `<DispersionMapOverlay />` inside `<Map>`. Keep all `google.maps.Polygon`, `google.maps.Circle`, and `google.maps.Polyline` instances in `useRef` (never `useState`) and call `.setMap(null)` in cleanup to prevent memory leaks.

### Step 7: Build the Analytics Lab UI & On-Demand Elevation Scanner
1. Mount the analytics drawer/panel **inside** `<APIProvider>` so `useMapsLibrary('elevation')` is available.
2. Expose four focused analytical views:
   - **Monte Carlo Dispersion:** Skill selector, sample count (`250` / `500` / `1000`), resample seed button, KPI grid (Expected Score, Strokes Gained, GIR%, Bunker%, Penalty%, Median Proximity), discrete score probability histogram, and CSV export.
   - **Aimpoint EV Optimizer:** 7x7 spatial heatmap colored by Expected Score relative to par, strokes-saved readout vs. current target, and a one-click "Apply Optimal Aim" button that updates the map target.
   - **Atmosphere & Terrain:** Live weather telemetry, air density & density altitude physics, 0-35 mph wind sensitivity table, and an on-demand **Scan Live Elevation Path** button using `new elevationLib.ElevationService().getElevationAlongPath({ path, samples: 24 })` (triggered strictly by user click, never inside a render loop).
   - **Personal Shot Log:** Local `localStorage` history of executed 2D/3D shots with Broadie Strokes Gained per shot, cumulative SG summary, clear button, and CSV export.
3. For numeric metrics, apply `tabular-nums` with a monospace font so columns stay aligned as wind or aimpoints change.

### Step 8: Verify & Test in the Buyer's Project
1. Run TypeScript typechecking (`npx tsc --noEmit`) and production build (`npm run build`) to confirm zero compile or type errors.
2. Verify in the browser:
   - Switching holes updates live weather and recomputes Monte Carlo dispersion ellipses cleanly without console errors.
   - Clicking "Apply Optimal Aim" moves the target marker and lowers `expectedScore`.
   - Clicking "Scan Live Elevation Path" invokes `ElevationService` once and renders the elevation profile.
   - Exporting CSV downloads valid comma-separated files with no unescaped newlines.
