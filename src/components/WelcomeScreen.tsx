import React, { useState } from 'react';
import { GolfHole } from '../types/golf';
import { useIsLandscapeMobile } from '../utils/useIsMobile';
import {
  Flag,
  Compass,
  Wind,
  Mountain,
  ArrowRight,
  Crosshair,
  ShieldAlert,
  BarChart3,
  CloudSun,
  MapPin,
} from 'lucide-react';

interface WelcomeScreenProps {
  holes: GolfHole[];
  onSelectHole: (hole: GolfHole, options?: { openDataLab?: boolean; start3D?: boolean }) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  holes,
  onSelectHole,
}) => {
  const [previewHoleId, setPreviewHoleId] = useState<string>(holes[0]?.id || 'pebble-beach-7');
  const isLandscapeMobile = useIsLandscapeMobile();

  const selectedCourseHole = holes.find((h) => h.id === previewHoleId) || holes[0];

  const elevProfile = selectedCourseHole.elevationProfile;
  const startElev = elevProfile?.[0]?.elevationFeet ?? 0;
  const endElev = elevProfile?.[elevProfile.length - 1]?.elevationFeet ?? 0;
  const elevDelta = Math.round(endElev - startElev);
  const elevLabel = elevDelta === 0 ? 'Level (0 ft)' : `${elevDelta > 0 ? '+' : ''}${elevDelta} ft`;

  return (
    <div
      id="welcome-screen"
      className={`relative w-full h-screen max-h-screen bg-[#131E12] text-[#F1EDE2] ${
        isLandscapeMobile
          ? 'p-2.5 px-4 overflow-y-auto'
          : 'p-4 sm:p-6 lg:px-10 lg:py-5 overflow-y-auto lg:overflow-hidden'
      } flex flex-col justify-between select-none`}
    >
      {/* Subtle topographic grid texture */}
      <div className="absolute inset-0 pointer-events-none opacity-15 bg-[radial-gradient(#8FB062_1px,transparent_1px)] [background-size:28px_28px]" />

      {/* Top Header */}
      <header
        className={`relative z-10 max-w-6xl w-full mx-auto flex items-center justify-between border-b border-[#2D3E2B] ${
          isLandscapeMobile ? 'pb-1.5' : 'pb-3'
        } flex-shrink-0`}
      >
        <div className="flex items-center gap-2.5">
          <div
            className={`${
              isLandscapeMobile ? 'w-7 h-7 rounded-lg' : 'w-9 h-9 rounded-xl'
            } bg-[#8FB062] flex items-center justify-center text-[#152014] flex-shrink-0`}
          >
            <Flag className={`${isLandscapeMobile ? 'w-3.5 h-3.5' : 'w-4 h-4'}`} />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={`${
                  isLandscapeMobile ? 'text-sm' : 'text-base sm:text-lg'
                } font-bold tracking-tight text-[#F1EDE2] font-serif-natural`}
              >
                CourseViz Analytics
              </span>
            </div>
            <p className={`${isLandscapeMobile ? 'text-[9px]' : 'text-[11px]'} text-[#A8B89F]`}>
              Satellite &amp; Photorealistic 3D Golf Telemetry Workbench
            </p>
          </div>
        </div>

        {!isLandscapeMobile && (
          <div className="hidden md:flex items-center gap-5 text-[11px] text-[#A8B89F]">
            <span className="flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#8FB062]" /> Monte Carlo Dispersion
            </span>
            <span className="flex items-center gap-1.5">
              <CloudSun className="w-3.5 h-3.5 text-[#8FB062]" /> Live Meteorology &amp; Air Density
            </span>
            <span className="flex items-center gap-1.5">
              <Mountain className="w-3.5 h-3.5 text-[#8FB062]" /> Elevation Path Scanner
            </span>
          </div>
        )}
      </header>

      {/* Main Content Area: 2-Column Championship Layout */}
      <main
        className={`relative z-10 max-w-6xl w-full mx-auto my-auto ${
          isLandscapeMobile ? 'py-2' : 'py-3 sm:py-4'
        } flex-1 flex items-center`}
      >
        <div
          className={`w-full grid ${
            isLandscapeMobile
              ? 'grid-cols-12 gap-4'
              : 'grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8'
          } items-center`}
        >
          {/* Left Column: Editorial Overview + 4-Hole Championship Selector */}
          <div
            className={`${
              isLandscapeMobile ? 'col-span-5' : 'lg:col-span-6'
            } flex flex-col justify-center text-left`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8FB062] mb-1.5">
              4 Iconic Championship Holes · Data Science Lab
            </p>

            <h1
              className={`${
                isLandscapeMobile
                  ? 'text-lg font-bold mb-1 leading-snug'
                  : 'text-2xl sm:text-3xl lg:text-4xl font-bold mb-2.5 leading-[1.15]'
              } tracking-tight text-[#F1EDE2] font-serif-natural`}
            >
              Read Every Yard, Wind Gust, and Expected Stroke
            </h1>

            <p
              className={`${
                isLandscapeMobile
                  ? 'text-[10px] text-[#BCC9B4] mb-2 line-clamp-2'
                  : 'text-xs sm:text-sm text-[#BCC9B4] mb-4 leading-relaxed'
              } max-w-xl`}
            >
              Simulate bivariate shot dispersion clouds on live Google Maps satellite imagery, optimize your aimpoint by expected score, pull real-time course weather and air density, and fly through Photorealistic 3D terrain.
            </p>

            {/* 4-Hole Interactive Selector Grid */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#A8B89F]">
                  Select Championship Hole
                </span>
                <span className="text-[10px] font-mono-data text-[#8FB062]">
                  {holes.length} Courses Loaded
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {holes.map((hole) => {
                  const isActive = hole.id === selectedCourseHole.id;
                  const shortCourse = hole.courseName
                    .replace('Golf Links', '')
                    .replace('Golf Club', '')
                    .replace('The Old Course at ', '')
                    .trim();
                  return (
                    <button
                      key={hole.id}
                      id={`welcome-hole-card-${hole.id}`}
                      type="button"
                      onClick={() => setPreviewHoleId(hole.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isActive
                          ? 'bg-[#223520] border-[#8FB062] text-[#F1EDE2]'
                          : 'bg-[#182417] border-[#2D3E2B] text-[#BCC9B4] hover:bg-[#1E2D1D] hover:border-[#496346]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-mono-data text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              isActive
                                ? 'bg-[#8FB062] text-[#152014]'
                                : 'bg-[#121A11] text-[#8FB062]'
                            }`}
                          >
                            #{hole.holeNumber}
                          </span>
                          <span className="text-xs font-bold truncate text-[#F1EDE2]">
                            {shortCourse}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#A8B89F] truncate mt-1">
                          {hole.holeName}
                        </div>
                      </div>
                      <div className="text-right font-mono-data flex-shrink-0">
                        <div className="text-xs font-bold text-[#F1EDE2]">{hole.yardage}y</div>
                        <div className="text-[10px] text-[#8FB062]">Par {hole.par}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Capability Strip (No Pill Clutter) */}
            {!isLandscapeMobile && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-[#2D3E2B] text-[11px] text-[#BCC9B4] max-w-xl">
                <div className="flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-[#8FB062] flex-shrink-0" />
                  <span>1σ / 2σ Dispersion Ellipses &amp; Aim Optimizer</span>
                </div>
                <div className="flex items-center gap-2">
                  <Wind className="w-3.5 h-3.5 text-[#8FB062] flex-shrink-0" />
                  <span>ISA Air Density &amp; Wind Sensitivity Matrix</span>
                </div>
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-3.5 h-3.5 text-[#8FB062] flex-shrink-0" />
                  <span>Strokes Gained Telemetry &amp; CSV Export</span>
                </div>
                <div className="flex items-center gap-2">
                  <Compass className="w-3.5 h-3.5 text-[#8FB062] flex-shrink-0" />
                  <span>Photorealistic 3D Tee-to-Green Play</span>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Selected Hole Dossier & Launch Actions */}
          <div
            className={`${
              isLandscapeMobile ? 'col-span-7' : 'lg:col-span-6'
            } flex flex-col justify-center`}
          >
            {selectedCourseHole && (
              <div
                id="welcome-selected-hole-dossier"
                className={`bg-[#182417] ${
                  isLandscapeMobile ? 'rounded-xl p-3' : 'rounded-2xl p-5 sm:p-6'
                } border border-[#2D3E2B] flex flex-col justify-between`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-[#A8B89F]">
                    <span className="flex items-center gap-1 font-medium text-[#8FB062]">
                      <MapPin className="w-3.5 h-3.5" />
                      {selectedCourseHole.locationLabel || selectedCourseHole.courseName}
                    </span>
                    <span className="font-mono-data font-semibold text-[#F1EDE2]">
                      Par {selectedCourseHole.par} · {selectedCourseHole.yardage} yds
                    </span>
                  </div>

                  <h2
                    className={`${
                      isLandscapeMobile ? 'text-lg' : 'text-2xl sm:text-[26px]'
                    } font-bold text-[#F1EDE2] font-serif-natural leading-tight mb-0.5`}
                  >
                    {selectedCourseHole.courseName}
                  </h2>
                  <p className="text-xs sm:text-sm font-semibold text-[#8FB062] mb-2.5">
                    Hole #{selectedCourseHole.holeNumber} — &ldquo;{selectedCourseHole.holeName}&rdquo;
                  </p>

                  <p
                    className={`${
                      isLandscapeMobile ? 'text-[10px] line-clamp-2 mb-2' : 'text-xs mb-4 leading-relaxed'
                    } text-[#BCC9B4]`}
                  >
                    {selectedCourseHole.description}
                  </p>

                  {/* Tabular Telemetry Strip */}
                  <div className="grid grid-cols-4 gap-2 py-2.5 mb-3.5 border-y border-[#2D3E2B] text-center">
                    <div className="bg-[#121A11] py-1.5 px-1 rounded-lg">
                      <span className="block text-[9px] uppercase tracking-wider text-[#A8B89F]">
                        Elevation
                      </span>
                      <span className="font-mono-data text-xs font-bold text-[#F1EDE2]">
                        {elevLabel}
                      </span>
                    </div>
                    <div className="bg-[#121A11] py-1.5 px-1 rounded-lg">
                      <span className="block text-[9px] uppercase tracking-wider text-[#A8B89F]">
                        Tour Avg
                      </span>
                      <span className="font-mono-data text-xs font-bold text-[#8FB062]">
                        {selectedCourseHole.pgaScoringAverage
                          ? selectedCourseHole.pgaScoringAverage.toFixed(2)
                          : selectedCourseHole.par.toFixed(2)}
                      </span>
                    </div>
                    <div className="bg-[#121A11] py-1.5 px-1 rounded-lg">
                      <span className="block text-[9px] uppercase tracking-wider text-[#A8B89F]">
                        Altitude
                      </span>
                      <span className="font-mono-data text-xs font-bold text-[#F1EDE2]">
                        {selectedCourseHole.altitudeFeet ?? 50} ft
                      </span>
                    </div>
                    <div className="bg-[#121A11] py-1.5 px-1 rounded-lg">
                      <span className="block text-[9px] uppercase tracking-wider text-[#A8B89F]">
                        Hazards
                      </span>
                      <span className="font-mono-data text-xs font-bold text-[#C2921D]">
                        {selectedCourseHole.hazards.length} Zones
                      </span>
                    </div>
                  </div>

                  {/* Key Hazards Summary */}
                  {!isLandscapeMobile && (
                    <div className="space-y-1.5 mb-5 text-[11px] text-[#BCC9B4]">
                      {selectedCourseHole.hazards.slice(0, 3).map((hz) => (
                        <div key={hz.id} className="flex items-start gap-2">
                          <ShieldAlert className="w-3.5 h-3.5 text-[#C2921D] flex-shrink-0 mt-0.5" />
                          <span className="leading-snug">
                            <strong className="text-[#F1EDE2]">{hz.name}:</strong> {hz.description}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary & Secondary Launch Actions */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    id="btn-welcome-launch-hole"
                    type="button"
                    onClick={() => onSelectHole(selectedCourseHole, { openDataLab: false, start3D: false })}
                    className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-[#8FB062] hover:bg-[#9EBF6F] text-[#152014] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Explore Hole #{selectedCourseHole.holeNumber}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    id="btn-welcome-launch-lab"
                    type="button"
                    onClick={() => onSelectHole(selectedCourseHole, { openDataLab: true, start3D: false })}
                    className="py-2.5 px-3.5 rounded-xl text-xs font-bold bg-[#243523] hover:bg-[#2F452E] text-[#F1EDE2] border border-[#3E583B] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-[#8FB062]" />
                    <span>Open Data Lab</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Footer Bar */}
      <footer
        className={`relative z-10 max-w-6xl w-full mx-auto ${
          isLandscapeMobile ? 'pt-1.5 text-[9px]' : 'pt-2.5 text-[11px]'
        } border-t border-[#2D3E2B] flex flex-row items-center justify-between gap-2 text-[#A8B89F] flex-shrink-0`}
      >
        <p>CourseViz Analytics — Tactical Satellite, 3D Terrain &amp; Shot Dispersion Lab</p>
        <p>Powered by Google Maps Platform &amp; Photorealistic 3D Tiles</p>
      </footer>
    </div>
  );
};
