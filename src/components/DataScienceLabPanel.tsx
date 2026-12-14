import React, { useState, useMemo, useRef } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  AtmosphericTelemetry,
  GolfHole,
  LatLngLiteral,
  MonteCarloSummary,
  OptimalAimResult,
  ShotLogEntry,
  SkillProfileId,
  WindCondition,
} from '../types/golf';
import {
  SKILL_PROFILES,
  computeWindSensitivityCurve,
  downloadMonteCarloCsv,
  downloadShotLogCsv,
} from '../utils/analytics';
import { calculateDistanceYards } from '../utils/geo';
import { formatWindDirectionLabel } from '../utils/weather';
import {
  Activity,
  CloudSun,
  Compass,
  Download,
  Eye,
  EyeOff,
  Mountain,
  RefreshCw,
  Target,
  Trash2,
  Wind,
  X,
  BarChart3,
  Check,
} from 'lucide-react';

interface LiveElevationSample {
  distanceYards: number;
  elevationFeet: number;
}

interface DataScienceLabPanelProps {
  isOpen: boolean;
  onClose: () => void;
  hole: GolfHole;
  teePosition: LatLngLiteral;
  targetPosition: LatLngLiteral;
  onSetTarget: (pos: LatLngLiteral) => void;
  wind: WindCondition;
  onUpdateWind: (wind: WindCondition) => void;
  skillProfileId: SkillProfileId;
  onSelectSkillProfile: (id: SkillProfileId) => void;
  sampleCount: number;
  onSelectSampleCount: (count: number) => void;
  onResample: () => void;
  showDispersionOnMap: boolean;
  onToggleDispersionOnMap: () => void;
  simulation: MonteCarloSummary;
  optimalAim: OptimalAimResult;
  atmospheric: AtmosphericTelemetry | null;
  isLoadingWeather: boolean;
  onRefreshWeather: () => void;
  shotLog: ShotLogEntry[];
  onClearShotLog: () => void;
  is3DMode: boolean;
}

export const DataScienceLabPanel: React.FC<DataScienceLabPanelProps> = ({
  isOpen,
  onClose,
  hole,
  teePosition,
  targetPosition,
  onSetTarget,
  wind,
  onUpdateWind,
  skillProfileId,
  onSelectSkillProfile,
  sampleCount,
  onSelectSampleCount,
  onResample,
  showDispersionOnMap,
  onToggleDispersionOnMap,
  simulation,
  optimalAim,
  atmospheric,
  isLoadingWeather,
  onRefreshWeather,
  shotLog,
  onClearShotLog,
  is3DMode,
}) => {
  const [activeTab, setActiveTab] = useState<'dispersion' | 'optimizer' | 'atmosphere' | 'telemetry'>('dispersion');
  const [windSynced, setWindSynced] = useState(false);

  // On-demand Google Maps JS ElevationService state
  const elevationLib = useMapsLibrary('elevation');
  const [liveElevationSamples, setLiveElevationSamples] = useState<LiveElevationSample[] | null>(null);
  const [elevationStatus, setElevationStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [elevationError, setElevationError] = useState<string | null>(null);
  const lastElevationHoleRef = useRef<string>(hole.id);

  // Reset live elevation cache if user switches holes
  if (lastElevationHoleRef.current !== hole.id) {
    lastElevationHoleRef.current = hole.id;
    if (liveElevationSamples !== null) {
      setLiveElevationSamples(null);
      setElevationStatus('idle');
      setElevationError(null);
    }
  }

  const windSweep = useMemo(
    () => computeWindSensitivityCurve(hole, teePosition, targetPosition, wind.directionDegrees, atmospheric),
    [hole, teePosition, targetPosition, wind.directionDegrees, atmospheric]
  );

  // Session telemetry aggregates
  const sessionStats = useMemo(() => {
    if (shotLog.length === 0) return null;
    const totalSg = shotLog.reduce((sum, s) => sum + s.strokesGained, 0);
    const avgSg = totalSg / shotLog.length;
    const avgProxFt = Math.round(shotLog.reduce((sum, s) => sum + s.distanceToPinFeet, 0) / shotLog.length);
    const avgLat = Number(
      (shotLog.reduce((sum, s) => sum + s.lateralDispersionYards, 0) / shotLog.length).toFixed(1)
    );
    const greensHit = shotLog.filter((s) => s.lie === 'green' || s.lie === 'holed').length;
    const girRate = Math.round((greensHit / shotLog.length) * 100);
    return {
      count: shotLog.length,
      avgSg: Number(avgSg.toFixed(2)),
      totalSg: Number(totalSg.toFixed(2)),
      avgProxFt,
      avgLat,
      girRate,
    };
  }, [shotLog]);

  // On-demand Google Maps ElevationService path query
  const handleScanLiveElevation = async () => {
    setElevationStatus('loading');
    setElevationError(null);
    try {
      const lib =
        elevationLib ||
        (typeof window !== 'undefined' && (window as any).google?.maps?.importLibrary
          ? await (window as any).google.maps.importLibrary('elevation')
          : null);

      if (!lib?.ElevationService) {
        throw new Error('Elevation library is not available yet.');
      }

      const elevator = new lib.ElevationService();
      const totalYards = Math.max(10, calculateDistanceYards(teePosition, targetPosition));
      const response = await elevator.getElevationAlongPath({
        path: [teePosition, targetPosition],
        samples: 24,
      });

      const results = response?.results;
      if (!results || results.length < 2) {
        throw new Error('No elevation samples returned for this path.');
      }

      const baseMeters = results[results.length - 1].elevation;
      const samples: LiveElevationSample[] = results.map((pt: any, idx: number) => ({
        distanceYards: Math.round((idx / (results.length - 1)) * totalYards),
        elevationFeet: Number(((pt.elevation - baseMeters) * 3.28084).toFixed(1)),
      }));

      setLiveElevationSamples(samples);
      setElevationStatus('success');
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setElevationStatus('error');
      setElevationError(
        'Live Elevation API is not enabled on this demo key or reached its limit. Curated tournament survey elevation remains active.'
      );
    }
  };

  const handleSyncLiveWind = () => {
    if (!atmospheric) return;
    onUpdateWind({
      speedMph: atmospheric.windSpeedMph,
      directionDegrees: atmospheric.windDirDeg,
      label: `Live ${formatWindDirectionLabel(atmospheric.windDirDeg)}`,
    });
    setWindSynced(true);
    setTimeout(() => setWindSynced(false), 1800);
  };

  if (!isOpen) return null;

  const maxHistProb = Math.max(10, ...simulation.scoreDistribution.map((b) => b.probabilityPct));
  const minOptScore = Math.min(...optimalAim.candidates.map((c) => c.expectedScore));
  const maxOptScore = Math.max(...optimalAim.candidates.map((c) => c.expectedScore));
  const scoreRange = Math.max(0.15, maxOptScore - minOptScore);

  const offsets = [-15, -10, -5, 0, 5, 10, 15];

  return (
    <aside
      id="data-science-lab-panel"
      aria-label="Shot Data Science Lab"
      className="fixed top-14 right-0 bottom-0 w-full sm:w-[460px] lg:w-[490px] z-30 bg-[#FDFCF9] border-l border-[#DED9CC] text-[#1B291A] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Top Panel Header */}
      <div className="px-5 py-3.5 border-b border-[#DED9CC] flex items-center justify-between gap-3 bg-[#F6F3EC] flex-shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#5C6353] flex items-center gap-1.5">
            <span>Hole #{hole.holeNumber}</span>
            <span aria-hidden="true">·</span>
            <span>Par {hole.par}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{hole.yardage} yds</span>
          </div>
          <h2 className="text-lg font-bold tracking-tight text-[#1B291A] font-serif-natural truncate">
            Shot Data Science Lab
          </h2>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {!is3DMode && (
            <button
              type="button"
              id="btn-toggle-dispersion-map"
              onClick={onToggleDispersionOnMap}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition border cursor-pointer whitespace-nowrap ${
                showDispersionOnMap
                  ? 'bg-[#1B291A] text-[#F1EDE2] border-[#1B291A]'
                  : 'bg-white text-[#2C3327] border-[#DED9CC] hover:bg-[#EBE7DD]'
              }`}
              title="Toggle 1-sigma and 2-sigma ellipses on the 2D satellite map"
            >
              {showDispersionOnMap ? <Eye className="w-3.5 h-3.5 text-[#8FB062]" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>Map Overlay</span>
            </button>
          )}
          <button
            type="button"
            id="btn-close-ds-lab"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white hover:bg-[#EBE7DD] text-[#5C6353] hover:text-[#1B291A] border border-[#DED9CC] transition cursor-pointer"
            aria-label="Close Data Science Lab"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Segmented Navigation Bar */}
      <div className="px-5 pt-3 pb-2 bg-[#FDFCF9] border-b border-[#EBE7DD] flex-shrink-0">
        <div role="tablist" aria-label="Analytics Sections" className="grid grid-cols-4 gap-1 bg-[#EBE7DD] p-1 rounded-xl">
          {[
            { id: 'dispersion', label: 'Monte Carlo', icon: Activity },
            { id: 'optimizer', label: 'Aim EV', icon: Target },
            { id: 'atmosphere', label: 'Atmosphere', icon: CloudSun },
            { id: 'telemetry', label: 'Shot Log', icon: BarChart3 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#1B291A] shadow-xs'
                    : 'text-[#5C6353] hover:text-[#1B291A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Analytical Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 overscroll-contain">
        {/* ================================================================= */}
        {/* TAB 1: MONTE CARLO DISPERSION & STROKES GAINED                    */}
        {/* ================================================================= */}
        {activeTab === 'dispersion' && (
          <div className="space-y-5">
            {/* Skill Profile & Sample Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#2C3327]">Player Dispersion Profile</span>
                <span className="text-[#5C6353] font-mono tabular-nums">
                  {simulation.skillProfile.handicapLabel} · σ {simulation.skillProfile.carryStdPct}% / {simulation.skillProfile.lateralStdDeg}°
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 bg-[#EBE7DD] p-1 rounded-xl">
                {(Object.keys(SKILL_PROFILES) as SkillProfileId[]).map((id) => {
                  const prof = SKILL_PROFILES[id];
                  const active = skillProfileId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectSkillProfile(id)}
                      className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer truncate ${
                        active ? 'bg-[#1B291A] text-[#F1EDE2] shadow-xs' : 'text-[#5C6353] hover:text-[#1B291A]'
                      }`}
                    >
                      {prof.name.replace('PGA ', '').replace(' Golfer', '')}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1 text-xs text-[#5C6353]">
                  <span>Trials:</span>
                  {[250, 500, 1000].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => onSelectSampleCount(n)}
                      className={`px-2 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold transition cursor-pointer ${
                        sampleCount === n
                          ? 'bg-[#8FB062] text-[#152014]'
                          : 'bg-[#EBE7DD] text-[#5C6353] hover:text-[#1B291A]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onResample}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#F1EDE2] hover:bg-[#E0DBCF] text-[#1B291A] border border-[#DED9CC] flex items-center gap-1 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Resample</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadMonteCarloCsv(hole, simulation)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#F1EDE2] hover:bg-[#E0DBCF] text-[#1B291A] border border-[#DED9CC] flex items-center gap-1 transition cursor-pointer"
                    title="Download all simulated shot trials as CSV"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 4-Column Quantitative KPI Strip (Flat Single-Elevation) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#DED9CC] border border-[#DED9CC] rounded-xl overflow-hidden">
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Expected Score</div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                  {simulation.expectedScore.toFixed(2)}
                </div>
                <div className="text-[11px] text-[#5C6353] font-mono tabular-nums">
                  PGA {hole.pgaScoringAverage.toFixed(2)}
                </div>
              </div>
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Strokes Gained</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                    simulation.strokesGained >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {simulation.strokesGained >= 0 ? `+${simulation.strokesGained.toFixed(2)}` : simulation.strokesGained.toFixed(2)}
                </div>
                <div className="text-[11px] text-[#5C6353]">vs Tour baseline</div>
              </div>
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Green Hit (GIR)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#16A34A] mt-0.5">
                  {simulation.girProbabilityPct}%
                </div>
                <div className="text-[11px] text-[#5C6353] font-mono tabular-nums">
                  Med {simulation.medianProximityFeet} ft
                </div>
              </div>
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Hazard / OB</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                    simulation.penaltyProbabilityPct >= 15
                      ? 'text-[#DC2626]'
                      : simulation.penaltyProbabilityPct >= 5
                      ? 'text-[#D97706]'
                      : 'text-[#1B291A]'
                  }`}
                >
                  {simulation.penaltyProbabilityPct}%
                </div>
                <div className="text-[11px] text-[#5C6353] font-mono tabular-nums">
                  Sand {simulation.bunkerProbabilityPct}%
                </div>
              </div>
            </div>

            {/* Landing Outcome Breakdown Bar */}
            <div className="space-y-2 border-t border-[#EBE7DD] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1B291A]">Landing Zone Probability Distribution</span>
                <span className="text-[#5C6353] font-mono tabular-nums">N = {simulation.sampleCount}</span>
              </div>
              <div className="h-3.5 w-full rounded-md overflow-hidden flex bg-[#EBE7DD]">
                {simulation.girProbabilityPct > 0 && (
                  <div
                    style={{ width: `${simulation.girProbabilityPct}%` }}
                    className="bg-[#16A34A] transition-all"
                    title={`Green: ${simulation.girProbabilityPct}%`}
                  />
                )}
                {simulation.fairwayRoughProbabilityPct > 0 && (
                  <div
                    style={{ width: `${simulation.fairwayRoughProbabilityPct}%` }}
                    className="bg-[#94A3B8] transition-all"
                    title={`Fairway/Rough: ${simulation.fairwayRoughProbabilityPct}%`}
                  />
                )}
                {simulation.bunkerProbabilityPct > 0 && (
                  <div
                    style={{ width: `${simulation.bunkerProbabilityPct}%` }}
                    className="bg-[#D97706] transition-all"
                    title={`Bunker: ${simulation.bunkerProbabilityPct}%`}
                  />
                )}
                {simulation.penaltyProbabilityPct > 0 && (
                  <div
                    style={{ width: `${simulation.penaltyProbabilityPct}%` }}
                    className="bg-[#DC2626] transition-all"
                    title={`Water / OB Penalty: ${simulation.penaltyProbabilityPct}%`}
                  />
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                <div className="flex items-center justify-between sm:block">
                  <span className="text-[#16A34A] font-semibold">Green</span>
                  <span className="font-mono tabular-nums text-[#1B291A] sm:block">{simulation.girProbabilityPct}%</span>
                </div>
                <div className="flex items-center justify-between sm:block">
                  <span className="text-[#64748B] font-semibold">Fringe / Rough</span>
                  <span className="font-mono tabular-nums text-[#1B291A] sm:block">{simulation.fairwayRoughProbabilityPct}%</span>
                </div>
                <div className="flex items-center justify-between sm:block">
                  <span className="text-[#D97706] font-semibold">Bunker</span>
                  <span className="font-mono tabular-nums text-[#1B291A] sm:block">{simulation.bunkerProbabilityPct}%</span>
                </div>
                <div className="flex items-center justify-between sm:block">
                  <span className="text-[#DC2626] font-semibold">Water / OB</span>
                  <span className="font-mono tabular-nums text-[#1B291A] sm:block">{simulation.penaltyProbabilityPct}%</span>
                </div>
              </div>
            </div>

            {/* Score Distribution Histogram (SVG) */}
            <div className="space-y-2 border-t border-[#EBE7DD] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1B291A]">Simulated Hole Score Distribution</span>
                <span className="text-[#5C6353] font-mono tabular-nums">Par {hole.par}</span>
              </div>
              <div className="bg-white border border-[#DED9CC] rounded-xl p-3">
                <svg viewBox="0 0 380 120" className="w-full h-auto" role="img" aria-label="Hole Score Probability Histogram">
                  {simulation.scoreDistribution.map((bin, idx) => {
                    const colWidth = 360 / simulation.scoreDistribution.length;
                    const barW = Math.min(44, colWidth - 16);
                    const x = 10 + idx * colWidth + (colWidth - barW) / 2;
                    const barH = Math.max(3, (bin.probabilityPct / maxHistProb) * 74);
                    const y = 94 - barH;
                    const fill =
                      bin.score < hole.par
                        ? '#16A34A'
                        : bin.score === hole.par
                        ? '#4B6B2F'
                        : bin.score === hole.par + 1
                        ? '#D97706'
                        : '#DC2626';

                    return (
                      <g key={bin.score}>
                        <rect x={x} y={y} width={barW} height={barH} rx="4" fill={fill} opacity="0.9" />
                        <text
                          x={x + barW / 2}
                          y={y - 5}
                          textAnchor="middle"
                          className="fill-[#1B291A] text-[10px] font-mono font-semibold"
                        >
                          {bin.probabilityPct}%
                        </text>
                        <text
                          x={x + barW / 2}
                          y={110}
                          textAnchor="middle"
                          className="fill-[#5C6353] text-[10px] font-semibold"
                        >
                          {bin.label}
                        </text>
                      </g>
                    );
                  })}
                  <line x1="8" y1="95" x2="372" y2="95" stroke="#DED9CC" strokeWidth="1" />
                </svg>
              </div>
            </div>

            {/* Covariance & Confidence Ellipse Telemetry Table */}
            <div className="space-y-2 border-t border-[#EBE7DD] pt-4">
              <span className="text-xs font-semibold text-[#1B291A] block">
                Bivariate Gaussian Dispersion Parameters
              </span>
              <div className="border border-[#DED9CC] rounded-xl overflow-hidden bg-white text-xs">
                <table className="w-full border-collapse">
                  <tbody className="divide-y divide-[#EBE7DD]">
                    <tr>
                      <td className="px-3 py-2 text-[#5C6353]">Mean Carry / Std Dev (σ)</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                        {simulation.meanCarryYards} yds ± {simulation.carryStdYards} yds
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-[#5C6353]">Lateral Dispersion (σ)</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                        ± {simulation.lateralStdYards} yds
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-[#5C6353]">1σ Core Ellipse (68% CI)</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                        {simulation.ellipse1Sigma.semiMajorYards} × {simulation.ellipse1Sigma.semiMinorYards} yds
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-[#5C6353]">2σ Outer Ellipse (95% CI)</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                        {simulation.ellipse2Sigma.semiMajorYards} × {simulation.ellipse2Sigma.semiMinorYards} yds
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-[#5C6353]">Mean / Median Proximity</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                        {simulation.avgProximityFeet} ft / {simulation.medianProximityFeet} ft
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: EXPECTED VALUE AIMPOINT OPTIMIZER                          */}
        {/* ================================================================= */}
        {activeTab === 'optimizer' && (
          <div className="space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#1B291A]">Expected Score Surface Optimizer</h3>
              <p className="text-xs text-[#5C6353] leading-relaxed">
                Evaluates a 7×7 spatial aim grid around the green under your{' '}
                <strong className="text-[#1B291A]">{simulation.skillProfile.name}</strong> dispersion and{' '}
                <strong className="text-[#1B291A]">{wind.speedMph} mph</strong> wind to find the aimpoint that minimizes expected strokes.
              </p>
            </div>

            {/* Current vs Optimal Comparison */}
            <div className="grid grid-cols-3 gap-px bg-[#DED9CC] border border-[#DED9CC] rounded-xl overflow-hidden">
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Current Aim EV</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                  {optimalAim.currentExpectedScore.toFixed(2)}
                </div>
              </div>
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Optimal Aim EV</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A] mt-0.5">
                  {optimalAim.optimalExpectedScore.toFixed(2)}
                </div>
              </div>
              <div className="bg-white p-3">
                <div className="text-[11px] text-[#5C6353]">Strokes Saved</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A] mt-0.5">
                  -{optimalAim.strokesSaved.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Recommendation Summary & Apply Action */}
            <div className="bg-[#F6F3EC] border border-[#DED9CC] rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#5C6353]">Recommended Target Offset</div>
                  <div className="text-base font-bold text-[#1B291A] mt-0.5">{optimalAim.shiftDirectionLabel}</div>
                  <div className="text-xs text-[#5C6353] mt-1 font-mono tabular-nums">
                    Optimal GIR {optimalAim.optimalGirProbabilityPct}% · Penalty Risk {optimalAim.optimalPenaltyProbabilityPct}%
                  </div>
                </div>
              </div>
              <button
                type="button"
                id="btn-apply-optimal-aim"
                onClick={() => onSetTarget(optimalAim.optimalPosition)}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[#1B291A] hover:bg-[#2A3E29] text-[#F1EDE2] flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Target className="w-3.5 h-3.5 text-[#8FB062]" />
                <span>Apply Optimal Aim to Map</span>
              </button>
            </div>

            {/* Interactive 7x7 Expected Score Contour Heatmap */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1B291A]">7×7 Expected Score Heatmap (±15 yds)</span>
                <span className="text-[#5C6353]">Click any cell to aim</span>
              </div>

              <div className="bg-white border border-[#DED9CC] rounded-xl p-3">
                <div className="text-center text-[10px] font-semibold text-[#5C6353] mb-1.5">
                  Long of Pin (+15y) ↑
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {[...offsets].reverse().map((df) =>
                    offsets.map((dr) => {
                      const cell = optimalAim.candidates.find(
                        (c) => c.offsetForwardYards === df && c.offsetRightYards === dr
                      );
                      if (!cell) return null;
                      const norm = (cell.expectedScore - minOptScore) / scoreRange;
                      const isOptimal =
                        Math.abs(cell.position.lat - optimalAim.optimalPosition.lat) < 0.00001 &&
                        Math.abs(cell.position.lng - optimalAim.optimalPosition.lng) < 0.00001;
                      const isPin = df === 0 && dr === 0;

                      // Smooth green -> amber -> crimson risk palette
                      const bgStyle =
                        norm < 0.25
                          ? 'bg-[#166534] text-white'
                          : norm < 0.5
                          ? 'bg-[#4D7C0F] text-white'
                          : norm < 0.72
                          ? 'bg-[#D97706] text-white'
                          : 'bg-[#B91C1C] text-white';

                      return (
                        <button
                          key={`${df}_${dr}`}
                          type="button"
                          onClick={() => onSetTarget(cell.position)}
                          className={`aspect-square rounded-md flex flex-col items-center justify-center text-[10px] font-mono tabular-nums transition hover:scale-105 cursor-pointer relative ${bgStyle} ${
                            isOptimal ? 'ring-2 ring-[#FACC15] ring-offset-1' : ''
                          }`}
                          title={`Offset ${df >= 0 ? `+${df}` : df}y forward, ${dr >= 0 ? `+${dr}` : dr}y right · E[Score]: ${cell.expectedScore.toFixed(2)} · GIR: ${cell.girProbabilityPct}% · Penalty: ${cell.penaltyProbabilityPct}%`}
                        >
                          <span className="font-bold leading-none">{cell.expectedScore.toFixed(2)}</span>
                          {isOptimal && <span className="text-[8px] font-sans font-bold text-[#FACC15] mt-0.5">OPT</span>}
                          {!isOptimal && isPin && <span className="text-[8px] font-sans font-bold opacity-85 mt-0.5">PIN</span>}
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#5C6353] mt-2 font-mono">
                  <span>← Left (-15y)</span>
                  <span>Short (-15y) ↓</span>
                  <span>Right (+15y) →</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: LIVE WEATHER, AIR DENSITY & GOOGLE ELEVATION               */}
        {/* ================================================================= */}
        {activeTab === 'atmosphere' && (
          <div className="space-y-5">
            {/* Live Weather Telemetry Header */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#1B291A]">Live Course Meteorology</h3>
                  <div className="text-xs text-[#5C6353] flex items-center gap-1.5 mt-0.5">
                    <span>{hole.locationLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {atmospheric?.source === 'google-weather'
                        ? 'Google Weather API'
                        : atmospheric?.source === 'open-meteo'
                        ? 'Open-Meteo Live'
                        : 'Regional Baseline'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRefreshWeather}
                  disabled={isLoadingWeather}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#F1EDE2] hover:bg-[#E0DBCF] text-[#1B291A] border border-[#DED9CC] flex items-center gap-1 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingWeather ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {atmospheric ? (
                <>
                  <div className="grid grid-cols-3 gap-px bg-[#DED9CC] border border-[#DED9CC] rounded-xl overflow-hidden">
                    <div className="bg-white p-3">
                      <div className="text-[11px] text-[#5C6353]">Temperature</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                        {atmospheric.tempF}°F
                      </div>
                      <div className="text-[11px] text-[#5C6353] truncate">{atmospheric.conditionText}</div>
                    </div>
                    <div className="bg-white p-3">
                      <div className="text-[11px] text-[#5C6353]">Live Wind</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                        {atmospheric.windSpeedMph} mph
                      </div>
                      <div className="text-[11px] text-[#5C6353] font-mono tabular-nums">
                        Gust {atmospheric.windGustMph} · {formatWindDirectionLabel(atmospheric.windDirDeg)}
                      </div>
                    </div>
                    <div className="bg-white p-3">
                      <div className="text-[11px] text-[#5C6353]">Barometer / RH</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                        {atmospheric.pressureHpa}
                      </div>
                      <div className="text-[11px] text-[#5C6353] font-mono tabular-nums">
                        hPa · {atmospheric.humidityPct}% RH
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    id="btn-sync-live-wind"
                    onClick={handleSyncLiveWind}
                    className="w-full py-2 px-3 rounded-xl text-xs font-bold bg-[#8FB062] hover:bg-[#7CA352] text-[#152014] flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    {windSynced ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Synced Live Wind ({atmospheric.windSpeedMph} mph) to Physics Engine</span>
                      </>
                    ) : (
                      <>
                        <Wind className="w-3.5 h-3.5" />
                        <span>Apply Live Wind ({atmospheric.windSpeedMph} mph {formatWindDirectionLabel(atmospheric.windDirDeg)})</span>
                      </>
                    )}
                  </button>

                  {/* ISA Air Density Physics Readout */}
                  <div className="border border-[#DED9CC] rounded-xl overflow-hidden bg-white text-xs">
                    <table className="w-full border-collapse">
                      <tbody className="divide-y divide-[#EBE7DD]">
                        <tr>
                          <td className="px-3 py-2 text-[#5C6353]">Moist Air Density (ρ)</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                            {atmospheric.airDensityKgM3} kg/m³
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-[#5C6353]">ISA Density Altitude</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                            {atmospheric.densityAltitudeFt.toLocaleString()} ft (Elev {hole.altitudeFeet} ft)
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-[#5C6353]">Aerodynamic Carry Delta</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1B291A]">
                            {atmospheric.carryDeltaPct >= 0 ? `+${atmospheric.carryDeltaPct}%` : `${atmospheric.carryDeltaPct}%`} vs Sea Level ISA
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-xl border border-[#DED9CC] bg-white text-xs text-[#5C6353]">
                  Loading live meteorological observations...
                </div>
              )}
            </div>

            {/* Wind Sensitivity Sweep Table & Curve */}
            <div className="space-y-2 border-t border-[#EBE7DD] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1B291A]">Wind Sensitivity Matrix (0–35 mph)</span>
                <span className="text-[#5C6353] font-mono tabular-nums">
                  From {formatWindDirectionLabel(wind.directionDegrees)}
                </span>
              </div>
              <div className="border border-[#DED9CC] rounded-xl overflow-hidden bg-white text-xs">
                <table className="w-full border-collapse">
                  <thead className="bg-[#F6F3EC] text-[#5C6353] border-b border-[#DED9CC]">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Wind</th>
                      <th className="px-3 py-2 text-right font-semibold">Plays Like</th>
                      <th className="px-3 py-2 text-right font-semibold">Drift</th>
                      <th className="px-3 py-2 text-right font-semibold">Club</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBE7DD]">
                    {windSweep.map((row) => {
                      const isNearCurrent = Math.abs(row.windMph - wind.speedMph) <= 2;
                      return (
                        <tr
                          key={row.windMph}
                          onClick={() =>
                            onUpdateWind({
                              ...wind,
                              speedMph: row.windMph,
                              label: row.windMph === 0 ? 'Calm' : `${row.windMph} mph Sweep`,
                            })
                          }
                          className={`cursor-pointer transition ${
                            isNearCurrent ? 'bg-[#8FB062]/15 font-semibold' : 'hover:bg-[#F6F3EC]'
                          }`}
                        >
                          <td className="px-3 py-1.5 font-mono tabular-nums text-[#1B291A]">{row.windMph} mph</td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[#1B291A]">
                            {row.effectiveYards} yds
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[#5C6353]">
                            {row.lateralDriftYards === 0
                              ? '0.0y'
                              : `${Math.abs(row.lateralDriftYards)}y ${row.lateralDriftYards > 0 ? 'R' : 'L'}`}
                          </td>
                          <td className="px-3 py-1.5 text-right text-[#2C3327]">{row.recommendedClub}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Live Google Maps Elevation Path Sampler */}
            <div className="space-y-2.5 border-t border-[#EBE7DD] pt-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#1B291A] block">
                    Google Maps Elevation Path Sampler
                  </span>
                  <span className="text-[11px] text-[#5C6353]">
                    Query 24 real terrain samples along your Tee-to-Target vector
                  </span>
                </div>
                <button
                  type="button"
                  id="btn-scan-google-elevation"
                  onClick={handleScanLiveElevation}
                  disabled={elevationStatus === 'loading'}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1B291A] hover:bg-[#2B4029] text-[#F1EDE2] flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Mountain className="w-3.5 h-3.5 text-[#8FB062]" />
                  <span>{elevationStatus === 'loading' ? 'Sampling...' : 'Scan Terrain'}</span>
                </button>
              </div>

              {elevationError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
                  {elevationError}
                </div>
              )}

              {liveElevationSamples && liveElevationSamples.length > 1 && (
                <div className="bg-white border border-[#DED9CC] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1B291A]">Live Google Elevation Profile (Rel. to Target)</span>
                    <span className="font-mono tabular-nums text-[#5A7A3A] font-semibold">
                      Net {(liveElevationSamples[liveElevationSamples.length - 1].elevationFeet - liveElevationSamples[0].elevationFeet).toFixed(1)} ft
                    </span>
                  </div>
                  <svg viewBox="0 0 360 90" className="w-full h-auto" role="img" aria-label="Live Google Elevation Path">
                    {(() => {
                      const vals = liveElevationSamples.map((s) => s.elevationFeet);
                      const minE = Math.min(...vals);
                      const maxE = Math.max(...vals);
                      const rangeE = Math.max(4, maxE - minE);
                      const maxD = liveElevationSamples[liveElevationSamples.length - 1].distanceYards || 1;
                      const pts = liveElevationSamples
                        .map((s) => {
                          const x = 16 + (s.distanceYards / maxD) * 328;
                          const y = 72 - ((s.elevationFeet - minE) / rangeE) * 54;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return (
                        <>
                          <polyline fill="none" stroke="#4B6B2F" strokeWidth="2.5" points={pts} />
                          <text x="16" y="86" className="fill-[#5C6353] text-[9px] font-mono">
                            Tee ({liveElevationSamples[0].elevationFeet} ft)
                          </text>
                          <text x="344" y="86" textAnchor="end" className="fill-[#5C6353] text-[9px] font-mono">
                            Target ({liveElevationSamples[liveElevationSamples.length - 1].distanceYards}y · 0 ft)
                          </text>
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: PERSONAL SHOT TELEMETRY LOG                                */}
        {/* ================================================================= */}
        {activeTab === 'telemetry' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#1B291A]">Personal Shot Telemetry</h3>
                <p className="text-xs text-[#5C6353]">
                  Logged automatically from 2D Practice Shot Studio and 3D Shot Play.
                </p>
              </div>
              {shotLog.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadShotLogCsv(shotLog)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#F1EDE2] hover:bg-[#E0DBCF] text-[#1B291A] border border-[#DED9CC] flex items-center gap-1 transition cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearShotLog}
                    className="p-1.5 rounded-lg bg-[#F1EDE2] hover:bg-rose-50 text-[#5C6353] hover:text-rose-700 border border-[#DED9CC] transition cursor-pointer"
                    title="Clear saved telemetry log"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {sessionStats ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#DED9CC] border border-[#DED9CC] rounded-xl overflow-hidden">
                  <div className="bg-white p-3">
                    <div className="text-[11px] text-[#5C6353]">Shots</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                      {sessionStats.count}
                    </div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-[11px] text-[#5C6353]">Avg SG</div>
                    <div
                      className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                        sessionStats.avgSg >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {sessionStats.avgSg >= 0 ? `+${sessionStats.avgSg}` : sessionStats.avgSg}
                    </div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-[11px] text-[#5C6353]">Avg Prox</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                      {sessionStats.avgProxFt} ft
                    </div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-[11px] text-[#5C6353]">Lateral Bias</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[#1B291A] mt-0.5">
                      {sessionStats.avgLat === 0
                        ? '0y'
                        : `${Math.abs(sessionStats.avgLat)}y ${sessionStats.avgLat > 0 ? 'R' : 'L'}`}
                    </div>
                  </div>
                </div>

                <div className="border border-[#DED9CC] rounded-xl overflow-hidden bg-white text-xs">
                  <table className="w-full border-collapse">
                    <thead className="bg-[#F6F3EC] text-[#5C6353] border-b border-[#DED9CC]">
                      <tr>
                        <th className="px-2.5 py-2 text-left font-semibold">Hole</th>
                        <th className="px-2.5 py-2 text-right font-semibold">Carry</th>
                        <th className="px-2.5 py-2 text-right font-semibold">Prox</th>
                        <th className="px-2.5 py-2 text-left font-semibold">Lie</th>
                        <th className="px-2.5 py-2 text-right font-semibold">SG</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EBE7DD]">
                      {shotLog.slice(0, 30).map((entry) => (
                        <tr key={entry.id} className="hover:bg-[#F6F3EC]">
                          <td className="px-2.5 py-1.5 text-[#1B291A] font-medium truncate max-w-[115px]">
                            #{entry.holeNumber} {entry.courseName.split(' ')[0]}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[#1B291A]">
                            {entry.actualCarryYards}y
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[#5C6353]">
                            {entry.distanceToPinFeet} ft
                          </td>
                          <td className="px-2.5 py-1.5 capitalize text-[#2C3327]">{entry.lie.replace('_', ' ')}</td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-mono tabular-nums font-semibold ${
                              entry.strokesGained >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {entry.strokesGained >= 0 ? `+${entry.strokesGained.toFixed(2)}` : entry.strokesGained.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="bg-white border border-[#DED9CC] rounded-xl p-6 text-center space-y-2">
                <Compass className="w-7 h-7 text-[#8FB062] mx-auto" />
                <div className="text-sm font-bold text-[#1B291A]">No Practice Shots Recorded Yet</div>
                <p className="text-xs text-[#5C6353] max-w-xs mx-auto leading-relaxed">
                  Launch Practice Shot Studio on the 2D map or hit a shot in Photorealistic 3D View to capture live carry, dispersion, and Strokes Gained telemetry here.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
