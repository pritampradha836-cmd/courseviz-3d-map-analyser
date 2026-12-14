export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface Hazard {
  id: string;
  name: string;
  type: 'bunker' | 'water' | 'ocean' | 'rough' | 'out_of_bounds' | 'building';
  position: LatLngLiteral;
  description: string;
  dangerLevel: 'high' | 'medium' | 'low';
  radiusYards?: number;
  polyline?: string; // Encoded polyline boundary/contour
}

export interface HolePolyline {
  id: string;
  name?: string;
  encoded: string;
  strokeColor?: string;
  fillColor?: string;
}

export type ShotShape =
  | 'heavy-hook'
  | 'hook'
  | 'draw'
  | 'straight'
  | 'fade'
  | 'slice'
  | 'heavy-slice';

export interface PracticeShotConfig {
  shotIndex: 1 | 2;
  powerPercent: number; // 50 to 120
  shape: ShotShape;
}

export interface PracticeShotResult {
  shotNumber: number;
  startPos: LatLngLiteral;
  aimPos: LatLngLiteral;
  landingPos: LatLngLiteral;
  trajectory: LatLngLiteral[];
  aimedDistanceYards: number;
  actualCarryYards: number;
  lateralDispersionYards: number;
  distanceToPinYards: number;
  distanceToPinFeet: number;
  lie: 'green' | 'fairway' | 'bunker' | 'out_of_bounds' | 'rough' | 'ocean' | 'holed';
  hazardName?: string;
  feedbackTitle: string;
  feedbackDescription: string;
  penalty?: boolean;
}

export interface TeeOption {
  name: string;
  color: string;
  position: LatLngLiteral;
  yardageToPin: number;
}

export interface TargetWaypoint {
  id: string;
  name: string;
  position: LatLngLiteral;
  recommendedClub?: string;
  notes?: string;
}

export interface ElevationPoint {
  distanceYards: number;
  elevationFeet: number;
  label?: string;
}

export interface GreenContourData {
  fallLineHeading: number; // degrees (0-360) where gravitational break pulls
  slopePercent: number; // e.g. 2.8% slope
  fallLineDirection: string; // e.g. "Back-Right to Front-Left (toward Bay)"
  stimpRating: number; // e.g. 12.5 stimpmeter
  highSide: string;
  lowSide: string;
  ridgeDescription: string;
  tiers?: string[];
}

export interface GolfHole {
  id: string;
  courseName: string;
  locationLabel: string;
  holeNumber: number;
  holeName: string;
  par: number;
  yardage: number;
  handicap: number;
  altitudeFeet: number; // Course altitude above sea level for air density physics
  pgaScoringAverage: number; // Historical tournament scoring average
  description: string;
  history: string;
  caddieNotes: string;
  elevationChangeYards: number; // e.g. -12 for downhill, +10 for uphill
  elevationProfile?: ElevationPoint[];
  defaultHeading: number; // angle from tee to green
  defaultCenter: LatLngLiteral;
  defaultZoom: number;
  teeBox: LatLngLiteral;
  teeOptions: TeeOption[];
  pinPosition: LatLngLiteral;
  fairwayWaypoints: TargetWaypoint[];
  hazards: Hazard[];
  polylines?: HolePolyline[];
  greenDimensions: {
    depthYards: number;
    widthYards: number;
    slope: string;
  };
  greenContour?: GreenContourData;
  keyWindDirection: string;
  defaultLayupPosition?: LatLngLiteral;
  strategies?: {
    twoShot: HoleStrategyInfo;
    threeShot: HoleStrategyInfo;
  };
}

export type StrategyType = '2-shot' | '3-shot';

export interface StrategyShot {
  shotNumber: number;
  title: string;
  subtitle: string;
  targetName: string;
  targetPosition: LatLngLiteral;
  estimatedYards: number;
  recommendedClub: string;
  technique: string;
  risk: string;
  notes: string;
}

export interface HoleStrategyInfo {
  type: StrategyType;
  name: string;
  subtitle: string;
  targetScore: string;
  shotsCount: 2 | 3;
  caddieAdvice: string;
  idealConditions: string;
  recommendedLayup?: LatLngLiteral;
  layupPresets?: { id: string; name: string; position: LatLngLiteral; description: string }[];
  shots: StrategyShot[];
}

export interface Club {
  id: string;
  name: string;
  category: 'wood' | 'hybrid' | 'iron' | 'wedge' | 'putter';
  typicalCarryYards: number;
  loft: string;
  trajectory?: string;
  idealWindSpeed?: string;
}

export interface ClubRecommendation {
  primaryClub: Club;
  alternativeClub?: Club;
  shotTechnique: string;
  trajectoryTip: string;
  caddieNote: string;
}

export interface WindCondition {
  speedMph: number;
  directionDegrees: number; // 0 = North, 90 = East, 180 = South, 270 = West
  label: string;
}

// ============================================================================
// Data Science, Stochastic Dispersion & Atmospheric Telemetry Types
// ============================================================================

export type SkillProfileId = 'tour_pro' | 'scratch' | 'mid_handicap' | 'recreational';

export interface SkillProfile {
  id: SkillProfileId;
  name: string;
  handicapLabel: string;
  carryStdPct: number; // % standard deviation on carry distance
  lateralStdDeg: number; // degrees standard deviation on offline aim/spin
  windReadSigmaMph: number; // mph uncertainty in reading coastal/swirling gusts
  summary: string;
}

export interface AtmosphericTelemetry {
  tempF: number;
  humidityPct: number;
  pressureHpa: number;
  windSpeedMph: number;
  windDirDeg: number;
  windGustMph: number;
  conditionText: string;
  source: 'google-weather' | 'open-meteo' | 'model';
  airDensityKgM3: number;
  densityAltitudeFt: number;
  carryDeltaPct: number; // % carry adjustment vs ISA sea level (59°F, 1013.25 hPa, 50% RH)
  updatedAt: string;
}

export interface MonteCarloTrial {
  id: number;
  landingPos: LatLngLiteral;
  carryYards: number;
  lateralYards: number;
  distanceToPinYards: number;
  lie: 'green' | 'bunker' | 'penalty' | 'fairway' | 'rough';
  expectedScore: number;
  strokesGained: number;
}

export interface EllipseContour {
  center: LatLngLiteral;
  semiMajorYards: number;
  semiMinorYards: number;
  angleDeg: number;
  points: LatLngLiteral[];
}

export interface ScoreDistributionBin {
  label: string;
  score: number;
  probabilityPct: number;
}

export interface MonteCarloSummary {
  sampleCount: number;
  skillProfile: SkillProfile;
  expectedScore: number;
  strokesGained: number;
  girProbabilityPct: number;
  bunkerProbabilityPct: number;
  penaltyProbabilityPct: number;
  fairwayRoughProbabilityPct: number;
  avgProximityFeet: number;
  medianProximityFeet: number;
  meanCarryYards: number;
  carryStdYards: number;
  lateralStdYards: number;
  scoreDistribution: ScoreDistributionBin[];
  ellipse1Sigma: EllipseContour;
  ellipse2Sigma: EllipseContour;
  trials: MonteCarloTrial[];
}

export interface AimCandidatePoint {
  position: LatLngLiteral;
  expectedScore: number;
  girProbabilityPct: number;
  penaltyProbabilityPct: number;
  offsetForwardYards: number;
  offsetRightYards: number;
}

export interface OptimalAimResult {
  optimalPosition: LatLngLiteral;
  currentExpectedScore: number;
  optimalExpectedScore: number;
  strokesSaved: number;
  optimalGirProbabilityPct: number;
  optimalPenaltyProbabilityPct: number;
  shiftYards: number;
  shiftDirectionLabel: string;
  candidates: AimCandidatePoint[];
}

export interface WindSensitivityPoint {
  windMph: number;
  effectiveYards: number;
  lateralDriftYards: number;
  recommendedClub: string;
}

export interface ShotLogEntry {
  id: string;
  timestamp: string;
  holeId: string;
  courseName: string;
  holeNumber: number;
  shotNumber: number;
  aimedDistanceYards: number;
  actualCarryYards: number;
  lateralDispersionYards: number;
  distanceToPinFeet: number;
  lie: PracticeShotResult['lie'];
  strokesGained: number;
  windSpeedMph: number;
}
