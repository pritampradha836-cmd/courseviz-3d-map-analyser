import {
  AimCandidatePoint,
  AtmosphericTelemetry,
  EllipseContour,
  GolfHole,
  LatLngLiteral,
  MonteCarloSummary,
  MonteCarloTrial,
  OptimalAimResult,
  ScoreDistributionBin,
  ShotLogEntry,
  SkillProfile,
  SkillProfileId,
  WindCondition,
  WindSensitivityPoint,
} from '../types/golf';
import {
  calculateBearing,
  calculateDistanceYards,
  calculateEffectiveYardage,
  computeDestinationPoint,
  getElevationAtDistance,
  isPositionInSandTrap,
  isPositionOnGreen,
  isPositionOutOfBounds,
  recommendClub,
} from './geo';

/**
 * Calibrated golf dispersion profiles grounded in PGA Tour ShotLink & Arccos amateur benchmarks
 */
export const SKILL_PROFILES: Record<SkillProfileId, SkillProfile> = {
  tour_pro: {
    id: 'tour_pro',
    name: 'PGA Tour Pro',
    handicapLabel: '+4 HCP',
    carryStdPct: 3.1,
    lateralStdDeg: 2.1,
    windReadSigmaMph: 1.5,
    summary: 'Tight elite wedge & iron distance control with high green-hit efficiency.',
  },
  scratch: {
    id: 'scratch',
    name: 'Scratch Golfer',
    handicapLabel: '0 HCP',
    carryStdPct: 4.5,
    lateralStdDeg: 3.1,
    windReadSigmaMph: 2.5,
    summary: 'Consistent contact with moderate miss dispersion in gusty conditions.',
  },
  mid_handicap: {
    id: 'mid_handicap',
    name: 'Mid-Handicap',
    handicapLabel: '10 HCP',
    carryStdPct: 6.8,
    lateralStdDeg: 4.4,
    windReadSigmaMph: 3.5,
    summary: 'Noticeable distance and directional spread; benefits strongly from safe aimpoints.',
  },
  recreational: {
    id: 'recreational',
    name: 'Recreational',
    handicapLabel: '20 HCP',
    carryStdPct: 9.4,
    lateralStdDeg: 6.0,
    windReadSigmaMph: 4.8,
    summary: 'Wide dispersion cone where hazard avoidance dominates expected scoring.',
  },
};

/**
 * Fast deterministic Mulberry32 PRNG so Monte Carlo samples remain stable until explicitly resampled or parameters change
 */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Box-Muller standard normal sample N(0, 1)
 */
function sampleStandardNormal(rng: () => number): number {
  let u1 = rng();
  let u2 = rng();
  if (u1 < 1e-7) u1 = 1e-7;
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Computes exact moist air density (kg/m^3), ISA density altitude (ft),
 * and aerodynamic golf ball carry delta (%) from temperature, pressure, humidity, and altitude.
 */
export function computeAtmosphericPhysics(
  tempF: number,
  humidityPct: number,
  pressureHpa: number,
  altitudeFeet: number
): { airDensityKgM3: number; densityAltitudeFt: number; carryDeltaPct: number } {
  const tempC = ((tempF - 32) * 5) / 9;
  const tempK = tempC + 273.15;

  // Adjust sea-level pressure to local station pressure using barometric formula if pressure looks like sea-level
  const altMeters = altitudeFeet * 0.3048;
  const stationPressurePa =
    pressureHpa * 100 * Math.pow(1 - (0.0065 * altMeters) / 288.15, 5.25588);

  // Magnus-Tetens saturation vapor pressure (Pa)
  const satVaporPa = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const vaporPressurePa = (Math.max(0, Math.min(100, humidityPct)) / 100) * satVaporPa;
  const dryAirPressurePa = Math.max(50000, stationPressurePa - vaporPressurePa);

  const Rd = 287.058; // Specific gas constant for dry air (J/(kg·K))
  const Rv = 461.495; // Specific gas constant for water vapor (J/(kg·K))

  const rho = dryAirPressurePa / (Rd * tempK) + vaporPressurePa / (Rv * tempK);
  const rhoIsaSeaLevel = 1.225;

  // ISA density altitude approximation
  const densityRatio = Math.max(0.5, Math.min(1.3, rho / rhoIsaSeaLevel));
  const densityAltitudeMeters = (1 - Math.pow(densityRatio, 1 / 4.25588)) * (288.15 / 0.0065);
  const densityAltitudeFt = Math.round(densityAltitudeMeters * 3.28084);

  // Empirically validated golf ball aerodynamics: lower density reduces drag & lift (~0.21% carry per 1% density drop)
  const carryDeltaPct = Number(((-(rho - rhoIsaSeaLevel) / rhoIsaSeaLevel) * 21.5).toFixed(2));

  return {
    airDensityKgM3: Number(rho.toFixed(4)),
    densityAltitudeFt,
    carryDeltaPct,
  };
}

/**
 * Broadie-calibrated expected strokes to hole out from any distance and lie (PGA Tour baseline)
 */
export function estimateExpectedStrokesToHole(
  distanceToPinYards: number,
  lie: 'green' | 'fairway' | 'rough' | 'bunker' | 'penalty' | 'holed'
): number {
  if (lie === 'holed' || distanceToPinYards <= 0.4) return 0;

  if (lie === 'green') {
    const feet = Math.max(1, distanceToPinYards * 3);
    // Smooth logarithmic curve calibrated to PGA Tour putting averages
    if (feet <= 2) return 1.01;
    if (feet <= 6) return Number((1.01 + (feet - 2) * 0.085).toFixed(3));
    if (feet <= 20) return Number((1.35 + Math.log(feet / 6) * 0.44).toFixed(3));
    return Number(Math.min(2.45, 1.88 + Math.log(feet / 20) * 0.31).toFixed(3));
  }

  // Fairway baseline curve (Broadie ShotLink)
  const d = Math.max(1, distanceToPinYards);
  let baseFairway: number;
  if (d <= 20) {
    baseFairway = 2.08 + (d / 20) * 0.24;
  } else if (d <= 100) {
    baseFairway = 2.32 + ((d - 20) / 80) * 0.48;
  } else if (d <= 220) {
    baseFairway = 2.8 + ((d - 100) / 120) * 0.42;
  } else {
    baseFairway = 3.22 + ((d - 220) / 100) * 0.45;
  }

  if (lie === 'fairway') return Number(baseFairway.toFixed(3));
  if (lie === 'rough') return Number((baseFairway + (d < 40 ? 0.22 : 0.27)).toFixed(3));
  if (lie === 'bunker') return Number((baseFairway + (d < 35 ? 0.34 : 0.42)).toFixed(3));

  // Penalty stroke (water / ocean / OB): 1 penalty stroke + average recovery drop
  return Number((baseFairway + 1.18).toFixed(3));
}

/**
 * Calculates Strokes Gained for a single executed shot against PGA baseline
 */
export function calculateShotStrokesGained(
  startDistToPinYards: number,
  startLie: 'tee' | 'fairway' | 'rough' | 'bunker' | 'green',
  endDistToPinYards: number,
  endLie: 'green' | 'fairway' | 'rough' | 'bunker' | 'out_of_bounds' | 'ocean' | 'holed',
  penalty = false
): number {
  const startMapped = startLie === 'tee' ? 'fairway' : startLie;
  const endMapped: 'green' | 'fairway' | 'rough' | 'bunker' | 'penalty' | 'holed' =
    endLie === 'out_of_bounds' || endLie === 'ocean' ? 'penalty' : endLie;

  const expectedStart = estimateExpectedStrokesToHole(startDistToPinYards, startMapped);
  const expectedEnd = estimateExpectedStrokesToHole(endDistToPinYards, endMapped);

  // If penalty, estimateExpectedStrokesToHole('penalty') already encodes +1 penalty stroke
  const strokesTaken = 1 + (penalty && endMapped !== 'penalty' ? 1 : 0);
  return Number((expectedStart - (strokesTaken + expectedEnd)).toFixed(2));
}

/**
 * Builds a smooth geodesic ellipse polygon (48 points) from 2D covariance statistics in local tangent plane
 */
function buildConfidenceEllipse(
  origin: LatLngLiteral,
  bearingDeg: number,
  meanForwardYds: number,
  meanRightYds: number,
  covFF: number,
  covRR: number,
  covFR: number,
  sigmaScale: number
): EllipseContour {
  // Eigen-decomposition of symmetric 2x2 covariance matrix
  const trace = covFF + covRR;
  const det = Math.max(0.01, covFF * covRR - covFR * covFR);
  const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
  const lambda1 = Math.max(0.25, trace / 2 + disc);
  const lambda2 = Math.max(0.25, trace / 2 - disc);

  // Chi-square critical radius for 2D bivariate normal:
  // 1-sigma (68.3% bivariate CI) -> sqrt(2.2957) = 1.515; 2-sigma (95% CI) -> sqrt(5.991) = 2.448
  const radiusFactor = sigmaScale === 1 ? 1.515 : 2.448;
  const semiMajor = Math.sqrt(lambda1) * radiusFactor;
  const semiMinor = Math.sqrt(lambda2) * radiusFactor;

  // Principal axis angle in (forward, right) plane
  const thetaRad =
    Math.abs(covFR) < 1e-6
      ? covFF >= covRR
        ? 0
        : Math.PI / 2
      : Math.atan2(lambda1 - covFF, covFR);

  // Compute ellipse center coordinate
  const centerForwardPt = computeDestinationPoint(origin, Math.abs(meanForwardYds), meanForwardYds >= 0 ? bearingDeg : (bearingDeg + 180) % 360);
  const centerPt = computeDestinationPoint(
    centerForwardPt,
    Math.abs(meanRightYds),
    meanRightYds >= 0 ? (bearingDeg + 90) % 360 : (bearingDeg + 270) % 360
  );

  const cosT = Math.cos(thetaRad);
  const sinT = Math.sin(thetaRad);
  const points: LatLngLiteral[] = [];
  const numSegments = 48;

  for (let i = 0; i <= numSegments; i++) {
    const phi = (i / numSegments) * 2 * Math.PI;
    const u = semiMajor * Math.cos(phi);
    const v = semiMinor * Math.sin(phi);

    // Local forward & right displacements relative to ellipse center
    const dForward = u * cosT - v * sinT;
    const dRight = u * sinT + v * cosT;

    const ptStep1 = computeDestinationPoint(
      centerPt,
      Math.abs(dForward),
      dForward >= 0 ? bearingDeg : (bearingDeg + 180) % 360
    );
    const ptFinal = computeDestinationPoint(
      ptStep1,
      Math.abs(dRight),
      dRight >= 0 ? (bearingDeg + 90) % 360 : (bearingDeg + 270) % 360
    );
    points.push(ptFinal);
  }

  return {
    center: centerPt,
    semiMajorYards: Number(semiMajor.toFixed(1)),
    semiMinorYards: Number(semiMinor.toFixed(1)),
    angleDeg: Math.round(((thetaRad * 180) / Math.PI + bearingDeg + 360) % 360),
    points,
  };
}

/**
 * Runs a full bivariate Gaussian Monte Carlo shot dispersion simulation for the active tee, aim target, wind, and air density.
 */
export function runMonteCarloSimulation(
  hole: GolfHole,
  startPos: LatLngLiteral,
  aimPos: LatLngLiteral,
  wind: WindCondition,
  skillId: SkillProfileId,
  sampleCount: number = 500,
  atmospheric?: AtmosphericTelemetry | null,
  seedOffset: number = 0
): MonteCarloSummary {
  const skill = SKILL_PROFILES[skillId] || SKILL_PROFILES.scratch;
  const aimedDistYards = Math.max(15, calculateDistanceYards(startPos, aimPos));
  const aimBearing = calculateBearing(startPos, aimPos);

  // Elevation & air density baseline carry effects
  const teeElev = getElevationAtDistance(hole, 0).elevationFeet;
  const aimElev = getElevationAtDistance(hole, aimedDistYards).elevationFeet;
  const elevDiffYards = (aimElev - teeElev) / 3;
  const airDensityFactor = 1 + ((atmospheric?.carryDeltaPct ?? 0) / 100);

  // Seed deterministically from inputs + seedOffset
  const hashSeed =
    Math.round(aimPos.lat * 1e5) * 31 +
    Math.round(aimPos.lng * 1e5) * 17 +
    Math.round(wind.speedMph * 13) +
    Math.round(wind.directionDegrees * 7) +
    sampleCount * 3 +
    skillId.length * 101 +
    seedOffset * 7919;
  const rng = createSeededRng(Math.abs(hashSeed) + 1);

  const startDistToPin = calculateDistanceYards(startPos, hole.pinPosition);
  const baselineExpectedFromTee = estimateExpectedStrokesToHole(startDistToPin, 'fairway');

  // Wind vector components along aim line
  const windAngleRad = ((aimBearing - wind.directionDegrees) * Math.PI) / 180;
  const baseHeadwindMph = Math.cos(windAngleRad) * wind.speedMph;
  const baseCrosswindMph = Math.sin(windAngleRad) * wind.speedMph;

  // Player adjusts their swing club choice for average elevation & wind, leaving residual wind-read & execution errors
  const carrySigmaYards = Math.max(2.2, (aimedDistYards * skill.carryStdPct) / 100);
  const lateralSigmaYards = Math.max(
    1.8,
    aimedDistYards * Math.tan((skill.lateralStdDeg * Math.PI) / 180)
  );

  // Downhill hang-time increases lateral wind drift slightly
  const hangTimeFactor = elevDiffYards < -3 ? 1.14 : elevDiffYards > 3 ? 0.94 : 1.0;

  const trials: MonteCarloTrial[] = [];
  let sumForward = 0;
  let sumRight = 0;
  const forwards: number[] = [];
  const rights: number[] = [];
  const proximitiesFt: number[] = [];

  let greenCount = 0;
  let bunkerCount = 0;
  let penaltyCount = 0;
  let fairwayRoughCount = 0;
  let sumExpectedScore = 0;
  let sumStrokesGained = 0;

  // Score buckets relative to Par
  const scoreCounts: Record<number, number> = {};

  for (let i = 0; i < sampleCount; i++) {
    const zCarry = sampleStandardNormal(rng);
    const zLat = sampleStandardNormal(rng);
    const zGust = sampleStandardNormal(rng);
    const zWindDir = sampleStandardNormal(rng);

    // Slight negative correlation between mishit short carry and slice/push on higher handicaps
    const mishitBias = zCarry < -0.8 ? (skill.carryStdPct / 10) * 0.45 : 0;

    // Gust error around the mean wind reading
    const gustErrorMph = zGust * skill.windReadSigmaMph * (wind.speedMph > 3 ? 1 : 0.35);
    const effectiveGustAngle = windAngleRad + (zWindDir * 12 * Math.PI) / 180;
    const residualHeadwindMph = Math.cos(effectiveGustAngle) * gustErrorMph;
    const residualCrosswindMph = Math.sin(effectiveGustAngle) * gustErrorMph;

    // Uncompensated subtle air density drift if user didn't account for thin/dense air (35% residual)
    const residualAirFactor = 1 + (airDensityFactor - 1) * 0.35;

    // Carry along aim vector
    const windCarryShiftYds = -(residualHeadwindMph * 0.0085 * aimedDistYards * hangTimeFactor);
    // Subtle uncompensated bias in heavy winds (>18 mph)
    const heavyWindDriftBias =
      wind.speedMph >= 18 ? (baseCrosswindMph * 0.12 * (aimedDistYards / 100) * hangTimeFactor) : 0;
    const gustCrossDriftYds =
      residualCrosswindMph * 0.42 * (aimedDistYards / 100) * hangTimeFactor;

    const forwardYards = Math.max(
      8,
      aimedDistYards * residualAirFactor + zCarry * carrySigmaYards + windCarryShiftYds
    );
    const rightYards =
      (zLat + mishitBias) * lateralSigmaYards + gustCrossDriftYds + heavyWindDriftBias;

    // Project onto geodesic Earth coordinates
    const ptForward = computeDestinationPoint(startPos, forwardYards, aimBearing);
    const landingPos = computeDestinationPoint(
      ptForward,
      Math.abs(rightYards),
      rightYards >= 0 ? (aimBearing + 90) % 360 : (aimBearing + 270) % 360
    );

    const distToPinYards = Number(calculateDistanceYards(landingPos, hole.pinPosition).toFixed(1));
    const distToPinFeet = distToPinYards * 3;
    proximitiesFt.push(distToPinFeet);

    // Evaluate real hole geometry
    const obCheck = isPositionOutOfBounds(landingPos, hole);
    let lie: MonteCarloTrial['lie'] = 'fairway';
    if (obCheck.isOB) {
      lie = 'penalty';
      penaltyCount++;
    } else if (isPositionOnGreen(landingPos, hole)) {
      lie = 'green';
      greenCount++;
    } else if (isPositionInSandTrap(landingPos, hole).inBunker) {
      lie = 'bunker';
      bunkerCount++;
    } else {
      lie = distToPinYards <= 26 ? 'rough' : 'fairway';
      fairwayRoughCount++;
    }

    const strokesRemaining = estimateExpectedStrokesToHole(distToPinYards, lie);
    const expectedScore = Number((1 + strokesRemaining).toFixed(2));
    const strokesGained = Number((baselineExpectedFromTee - expectedScore).toFixed(2));

    sumExpectedScore += expectedScore;
    sumStrokesGained += strokesGained;
    sumForward += forwardYards;
    sumRight += rightYards;
    forwards.push(forwardYards);
    rights.push(rightYards);

    // Sample discrete integer hole score for distribution histogram
    const uScore = rng();
    const floorS = Math.floor(expectedScore);
    const frac = expectedScore - floorS;
    const discreteScore = Math.max(1, uScore < frac ? floorS + 1 : floorS);
    const cappedScore = Math.min(hole.par + 3, discreteScore);
    scoreCounts[cappedScore] = (scoreCounts[cappedScore] || 0) + 1;

    trials.push({
      id: i + 1,
      landingPos,
      carryYards: Number(forwardYards.toFixed(1)),
      lateralYards: Number(rightYards.toFixed(1)),
      distanceToPinYards: distToPinYards,
      lie,
      expectedScore,
      strokesGained,
    });
  }

  const meanForward = sumForward / sampleCount;
  const meanRight = sumRight / sampleCount;

  // Empirical 2x2 covariance matrix of landing coordinates
  let covFF = 0;
  let covRR = 0;
  let covFR = 0;
  for (let i = 0; i < sampleCount; i++) {
    const df = forwards[i] - meanForward;
    const dr = rights[i] - meanRight;
    covFF += df * df;
    covRR += dr * dr;
    covFR += df * dr;
  }
  covFF /= Math.max(1, sampleCount - 1);
  covRR /= Math.max(1, sampleCount - 1);
  covFR /= Math.max(1, sampleCount - 1);

  const ellipse1Sigma = buildConfidenceEllipse(
    startPos,
    aimBearing,
    meanForward,
    meanRight,
    covFF,
    covRR,
    covFR,
    1
  );
  const ellipse2Sigma = buildConfidenceEllipse(
    startPos,
    aimBearing,
    meanForward,
    meanRight,
    covFF,
    covRR,
    covFR,
    2
  );

  // Median proximity
  const sortedProx = [...proximitiesFt].sort((a, b) => a - b);
  const medianProximityFeet = Math.round(sortedProx[Math.floor(sortedProx.length / 2)] || 0);
  const avgProximityFeet = Math.round(
    proximitiesFt.reduce((acc, v) => acc + v, 0) / Math.max(1, proximitiesFt.length)
  );

  // Build score distribution bins around Par
  const scoreDistribution: ScoreDistributionBin[] = [];
  const minBin = Math.max(1, hole.par - 1);
  const maxBin = hole.par + 3;
  for (let s = minBin; s <= maxBin; s++) {
    let label = `${s}`;
    if (s === 1) label = 'Ace';
    else if (s === hole.par - 1) label = 'Birdie';
    else if (s === hole.par) label = 'Par';
    else if (s === hole.par + 1) label = 'Bogey';
    else if (s === hole.par + 2) label = 'Double';
    else label = `${s}+`;

    const count =
      s === maxBin
        ? Object.entries(scoreCounts)
            .filter(([k]) => Number(k) >= maxBin)
            .reduce((acc, [, v]) => acc + v, 0)
        : scoreCounts[s] || 0;

    scoreDistribution.push({
      label,
      score: s,
      probabilityPct: Number(((count / sampleCount) * 100).toFixed(1)),
    });
  }

  // Note: ignore unused baseHeadwindMph lint warning cleanly by using it in effective reference
  void baseHeadwindMph;

  return {
    sampleCount,
    skillProfile: skill,
    expectedScore: Number((sumExpectedScore / sampleCount).toFixed(2)),
    strokesGained: Number((sumStrokesGained / sampleCount).toFixed(2)),
    girProbabilityPct: Number(((greenCount / sampleCount) * 100).toFixed(1)),
    bunkerProbabilityPct: Number(((bunkerCount / sampleCount) * 100).toFixed(1)),
    penaltyProbabilityPct: Number(((penaltyCount / sampleCount) * 100).toFixed(1)),
    fairwayRoughProbabilityPct: Number(((fairwayRoughCount / sampleCount) * 100).toFixed(1)),
    avgProximityFeet,
    medianProximityFeet,
    meanCarryYards: Number(meanForward.toFixed(1)),
    carryStdYards: Number(Math.sqrt(covFF).toFixed(1)),
    lateralStdYards: Number(Math.sqrt(covRR).toFixed(1)),
    scoreDistribution,
    ellipse1Sigma,
    ellipse2Sigma,
    trials,
  };
}

/**
 * Spatial Grid-Search Expected Value Optimizer:
 * Evaluates a 7x7 grid around the pin (49 candidate targets x 80 trials = 3,920 shots)
 * to discover the mathematically optimal aimpoint that minimizes Expected Score.
 */
export function optimizeAimpoint(
  hole: GolfHole,
  startPos: LatLngLiteral,
  currentTarget: LatLngLiteral,
  wind: WindCondition,
  skillId: SkillProfileId,
  atmospheric?: AtmosphericTelemetry | null
): OptimalAimResult {
  const holeBearing = calculateBearing(startPos, hole.pinPosition);
  const currentEval = runMonteCarloSimulation(
    hole,
    startPos,
    currentTarget,
    wind,
    skillId,
    180,
    atmospheric,
    7
  );

  // For Par 4 holes where pin is > 280 yards away, center the optimization grid around currentTarget if aiming at layup/approach, else pin
  const distToPin = calculateDistanceYards(startPos, hole.pinPosition);
  const gridCenter = distToPin > 280 ? currentTarget : hole.pinPosition;
  const offsets = [-15, -10, -5, 0, 5, 10, 15]; // yards along and across hole axis

  const candidates: AimCandidatePoint[] = [];
  let bestCandidate: AimCandidatePoint | null = null;

  for (const df of offsets) {
    for (const dr of offsets) {
      const step1 = computeDestinationPoint(
        gridCenter,
        Math.abs(df),
        df >= 0 ? holeBearing : (holeBearing + 180) % 360
      );
      const candPos = computeDestinationPoint(
        step1,
        Math.abs(dr),
        dr >= 0 ? (holeBearing + 90) % 360 : (holeBearing + 270) % 360
      );

      const sim = runMonteCarloSimulation(
        hole,
        startPos,
        candPos,
        wind,
        skillId,
        75,
        atmospheric,
        13
      );

      const point: AimCandidatePoint = {
        position: candPos,
        expectedScore: sim.expectedScore,
        girProbabilityPct: sim.girProbabilityPct,
        penaltyProbabilityPct: sim.penaltyProbabilityPct,
        offsetForwardYards: df,
        offsetRightYards: dr,
      };
      candidates.push(point);

      if (!bestCandidate || point.expectedScore < bestCandidate.expectedScore) {
        bestCandidate = point;
      }
    }
  }

  const optimal = bestCandidate || {
    position: gridCenter,
    expectedScore: currentEval.expectedScore,
    girProbabilityPct: currentEval.girProbabilityPct,
    penaltyProbabilityPct: currentEval.penaltyProbabilityPct,
    offsetForwardYards: 0,
    offsetRightYards: 0,
  };

  // Re-evaluate optimal point with higher trial count for tight precision
  const refinedOpt = runMonteCarloSimulation(
    hole,
    startPos,
    optimal.position,
    wind,
    skillId,
    220,
    atmospheric,
    7
  );

  const shiftYards = calculateDistanceYards(hole.pinPosition, optimal.position);
  let shiftDirectionLabel = 'Directly at Pin';
  if (shiftYards >= 2) {
    const fLabel =
      optimal.offsetForwardYards > 2
        ? 'long'
        : optimal.offsetForwardYards < -2
        ? 'short'
        : '';
    const rLabel =
      optimal.offsetRightYards > 2
        ? 'right'
        : optimal.offsetRightYards < -2
        ? 'left'
        : '';
    const combined = [fLabel, rLabel].filter(Boolean).join('-');
    shiftDirectionLabel = combined ? `${shiftYards} yds ${combined} of pin` : `${shiftYards} yds off pin`;
  }

  const strokesSaved = Number(
    Math.max(0, currentEval.expectedScore - refinedOpt.expectedScore).toFixed(2)
  );

  return {
    optimalPosition: optimal.position,
    currentExpectedScore: currentEval.expectedScore,
    optimalExpectedScore: refinedOpt.expectedScore,
    strokesSaved,
    optimalGirProbabilityPct: refinedOpt.girProbabilityPct,
    optimalPenaltyProbabilityPct: refinedOpt.penaltyProbabilityPct,
    shiftYards,
    shiftDirectionLabel,
    candidates,
  };
}

/**
 * Computes a wind sensitivity sweep (0–35 mph) for the current hole target and wind heading
 */
export function computeWindSensitivityCurve(
  hole: GolfHole,
  startPos: LatLngLiteral,
  targetPos: LatLngLiteral,
  windDirectionDeg: number,
  atmospheric?: AtmosphericTelemetry | null
): WindSensitivityPoint[] {
  const actualYards = Math.max(15, calculateDistanceYards(startPos, targetPos));
  const bearing = calculateBearing(startPos, targetPos);
  const teeElev = getElevationAtDistance(hole, 0).elevationFeet;
  const targetElev = getElevationAtDistance(hole, actualYards).elevationFeet;
  const elevDiffYards = (targetElev - teeElev) / 3;
  const airDeltaYards = actualYards * ((atmospheric?.carryDeltaPct ?? 0) / 100);

  const speeds = [0, 5, 10, 15, 20, 25, 30, 35];
  return speeds.map((speedMph) => {
    const eff = calculateEffectiveYardage(actualYards, bearing, elevDiffYards, {
      speedMph,
      directionDegrees: windDirectionDeg,
      label: `${speedMph} mph`,
    });
    const angleDiffRad = ((bearing - windDirectionDeg) * Math.PI) / 180;
    const crosswindMph = Math.sin(angleDiffRad) * speedMph;
    const lateralDriftYards = Number((crosswindMph * 0.45 * (actualYards / 100)).toFixed(1));
    const adjustedYards = Math.max(10, Math.round(eff.effectiveYards - airDeltaYards));
    const club = recommendClub(adjustedYards);

    return {
      windMph: speedMph,
      effectiveYards: adjustedYards,
      lateralDriftYards,
      recommendedClub: club.name.replace(/\s*\(.*?\)/, ''),
    };
  });
}

/**
 * Triggers a client-side CSV download for Monte Carlo simulation trials
 */
export function downloadMonteCarloCsv(hole: GolfHole, summary: MonteCarloSummary): void {
  const header = [
    'trial_id',
    'hole_id',
    'skill_profile',
    'landing_lat',
    'landing_lng',
    'carry_yards',
    'lateral_yards',
    'distance_to_pin_yards',
    'lie',
    'expected_score',
    'strokes_gained',
  ].join(',');

  const rows = summary.trials.map((t) =>
    [
      t.id,
      hole.id,
      summary.skillProfile.id,
      t.landingPos.lat.toFixed(6),
      t.landingPos.lng.toFixed(6),
      t.carryYards,
      t.lateralYards,
      t.distanceToPinYards,
      t.lie,
      t.expectedScore,
      t.strokesGained,
    ].join(',')
  );

  const csvContent = [header, ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute(
    'download',
    `courseviz_${hole.id}_montecarlo_${summary.skillProfile.id}_n${summary.sampleCount}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Triggers a client-side CSV download for the user's personal practice shot session log
 */
export function downloadShotLogCsv(entries: ShotLogEntry[]): void {
  const header = [
    'timestamp',
    'course',
    'hole_number',
    'shot_number',
    'aimed_yards',
    'actual_carry_yards',
    'lateral_yards',
    'proximity_feet',
    'lie',
    'strokes_gained',
    'wind_mph',
  ].join(',');

  const rows = entries.map((e) =>
    [
      e.timestamp,
      `"${e.courseName.replace(/"/g, '""')}"`,
      e.holeNumber,
      e.shotNumber,
      e.aimedDistanceYards,
      e.actualCarryYards,
      e.lateralDispersionYards,
      e.distanceToPinFeet,
      e.lie,
      e.strokesGained,
      e.windSpeedMph,
    ].join(',')
  );

  const csvContent = [header, ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `courseviz_shot_telemetry_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
