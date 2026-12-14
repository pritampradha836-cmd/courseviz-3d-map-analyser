# Reference: Golf Data Science Models & Type Contracts

This reference document specifies the TypeScript interfaces and physical/statistical equations referenced by `SKILL.md`.

---

## 1. Core TypeScript Interfaces (`src/types/golf.ts`)

```ts
export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export type SkillProfileId = 'tour_pro' | 'scratch' | 'mid_handicap' | 'recreational';

export interface SkillProfile {
  id: SkillProfileId;
  name: string;
  handicapLabel: string;
  carryStdPct: number;
  lateralStdDeg: number;
  windReadSigmaMph: number;
  summary: string;
}

export interface WindCondition {
  speedMph: number;
  directionDegrees: number; // 0 = N, 90 = E, 180 = S, 270 = W
  label: string;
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
  carryDeltaPct: number;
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
  lie: 'green' | 'fairway' | 'bunker' | 'out_of_bounds' | 'rough' | 'ocean' | 'holed';
  strokesGained: number;
  windSpeedMph: number;
}
```

---

## 2. ISA Moist Air Density & Aerodynamic Carry Physics

Given temperature $T_F$ (degrees Fahrenheit), relative humidity $RH \in [0, 100]$, mean sea-level pressure $P_{hPa}$, and course elevation $h_{ft}$:

1. Convert temperature to Celsius and Kelvin:
   - $T_C = (T_F - 32) \times \frac{5}{9}$, $T_K = T_C + 273.15$
2. Convert sea-level pressure to local station pressure ($P_{st}$ in Pascals) via barometric lapse rate ($h_m = 0.3048 \cdot h_{ft}$):
   - $P_{st} = P_{hPa} \cdot 100 \cdot \left(1 - \frac{0.0065 \cdot h_m}{288.15}\right)^{5.25588}$
3. Compute saturation vapor pressure (Magnus-Tetens) and moist air density ($\rho$, $\text{kg/m}^3$):
   - $P_{sat} = 610.78 \cdot \exp\left(\frac{17.27 \cdot T_C}{T_C + 237.3}\right)$
   - $P_v = \frac{RH}{100} \cdot P_{sat}$, $P_d = \max(50000, P_{st} - P_v)$
   - $\rho = \frac{P_d}{287.058 \cdot T_K} + \frac{P_v}{461.495 \cdot T_K}$
4. Compute ISA density altitude ($h_{DA}$) and aerodynamic golf ball carry delta against standard sea-level density ($\rho_0 = 1.225\ \text{kg/m}^3$):
   - $h_{DA,ft} = 3.28084 \cdot \left(1 - \left(\frac{\rho}{\rho_0}\right)^{1/4.25588}\right) \cdot \frac{288.15}{0.0065}$
   - $\Delta \text{Carry}(\%) = -\frac{\rho - \rho_0}{\rho_0} \times 21.5$

---

## 3. Bivariate Covariance Confidence Ellipses

From empirical trial displacements $(f_i, r_i)$ in the local forward/right tangent plane:

1. Compute sample means $(\bar{f}, \bar{r})$ and $2 \times 2$ covariance matrix $\Sigma = \begin{pmatrix} C_{ff} & C_{fr} \\ C_{fr} & C_{rr} \end{pmatrix}$.
2. Compute eigenvalues $\lambda_1, \lambda_2$ and principal axis angle $\theta = \text{atan2}(\lambda_1 - C_{ff}, C_{fr})$.
3. Scale semi-axes using 2-DOF Chi-square critical values:
   - **1-sigma (68.3% bivariate CI):** $k_1 = \sqrt{2.2957} \approx 1.515$
   - **2-sigma (95.0% bivariate CI):** $k_2 = \sqrt{5.991} \approx 2.448$
4. Project 48 perimeter points back into WGS-84 coordinates via `computeDestinationPoint`.

---

## 4. Broadie-Style Strokes Gained Formula

For any shot transitioning from $(d_{\text{start}}, \text{lie}_{\text{start}})$ to $(d_{\text{end}}, \text{lie}_{\text{end}})$:

$$\text{SG} = E[\text{strokes} \mid d_{\text{start}}, \text{lie}_{\text{start}}] - \left(1 + E[\text{strokes} \mid d_{\text{end}}, \text{lie}_{\text{end}}]\right)$$

Penalty lies (`out_of_bounds`, `ocean`) add $+1.18$ expected strokes over equivalent fairway distance to capture both the penalty stroke and typical drop/recovery loss.
