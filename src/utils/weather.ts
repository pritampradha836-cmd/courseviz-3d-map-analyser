import { AtmosphericTelemetry, GolfHole } from '../types/golf';
import { computeAtmosphericPhysics } from './analytics';

const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute client cache to respect free API quotas
const weatherCache: Record<string, { data: AtmosphericTelemetry; fetchedAt: number }> = {};

function compassLabelFromDegrees(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

function wmoCodeToCondition(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code >= 45 && code <= 48) return 'Coastal Fog';
  if (code >= 51 && code <= 57) return 'Light Drizzle';
  if (code >= 61 && code <= 65) return 'Rain Showers';
  if (code >= 80 && code <= 82) return 'Passing Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Fair Conditions';
}

/**
 * Fetches live real-time meteorological telemetry for a golf hole's GPS coordinates.
 * Primary: Google Maps Platform Weather API (when enabled on key);
 * Seamless zero-key fallback: Open-Meteo real-time meteorological forecast API.
 */
export async function fetchCourseWeather(
  hole: GolfHole,
  apiKey?: string,
  forceRefresh = false
): Promise<AtmosphericTelemetry> {
  const cacheKey = hole.id;
  const cached = weatherCache[cacheKey];
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) {
    return cached.data;
  }

  const lat = hole.pinPosition.lat;
  const lng = hole.pinPosition.lng;

  // 1. Attempt Google Maps Platform Weather API if key is present
  if (apiKey && apiKey.length > 10) {
    try {
      const url = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
      url.searchParams.append('key', apiKey);
      url.searchParams.append('location.latitude', String(lat));
      url.searchParams.append('location.longitude', String(lng));
      url.searchParams.append('unitsSystem', 'IMPERIAL');

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });

      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      } else if (res.ok) {
        const json = await res.json();
        if (json?.error?.status === 'RESOURCE_EXHAUSTED') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        } else if (json?.temperature && json?.wind) {
          const tempF = Math.round(json.temperature.degrees ?? 65);
          const humidityPct = Math.round(json.relativeHumidity ?? 60);
          const pressureHpa = Number((json.airPressure?.meanSeaLevelMillibars ?? 1013.25).toFixed(1));
          const windSpeedMph = Math.round(json.wind.speed?.value ?? 10);
          const windGustMph = Math.round(json.wind.gust?.value ?? Math.max(windSpeedMph + 4, windSpeedMph));
          const windDirDeg = Math.round(json.wind.direction?.degrees ?? 270);
          const conditionText = json.weatherCondition?.description?.text || 'Clear';

          const physics = computeAtmosphericPhysics(tempF, humidityPct, pressureHpa, hole.altitudeFeet);
          const telemetry: AtmosphericTelemetry = {
            tempF,
            humidityPct,
            pressureHpa,
            windSpeedMph,
            windDirDeg,
            windGustMph,
            conditionText,
            source: 'google-weather',
            ...physics,
            updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          };
          weatherCache[cacheKey] = { data: telemetry, fetchedAt: Date.now() };
          return telemetry;
        }
      }
    } catch {
      // Fall through cleanly to free Open-Meteo real-time API
    }
  }

  // 2. Fallback to Open-Meteo free real-time weather API (CORS-enabled, zero API key required)
  try {
    const omUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph`;
    const res = await fetch(omUrl);
    if (res.ok) {
      const json = await res.json();
      const cur = json?.current;
      if (cur) {
        const tempF = Math.round(cur.temperature_2m ?? 64);
        const humidityPct = Math.round(cur.relative_humidity_2m ?? 65);
        const pressureHpa = Number((cur.surface_pressure ?? 1014).toFixed(1));
        const windSpeedMph = Math.round(cur.wind_speed_10m ?? 10);
        const windGustMph = Math.round(cur.wind_gusts_10m ?? windSpeedMph + 5);
        const windDirDeg = Math.round(cur.wind_direction_10m ?? 260);
        const conditionText = wmoCodeToCondition(Number(cur.weather_code ?? 0));

        const physics = computeAtmosphericPhysics(tempF, humidityPct, pressureHpa, hole.altitudeFeet);
        const telemetry: AtmosphericTelemetry = {
          tempF,
          humidityPct,
          pressureHpa,
          windSpeedMph,
          windDirDeg,
          windGustMph,
          conditionText,
          source: 'open-meteo',
          ...physics,
          updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        weatherCache[cacheKey] = { data: telemetry, fetchedAt: Date.now() };
        return telemetry;
      }
    }
  } catch {
    // Fall through to regional climatological model if offline
  }

  // 3. Offline regional climatological baseline
  const defaultTemp = hole.id === 'st-andrews-17' ? 54 : hole.id === 'tpc-sawgrass-17' ? 76 : hole.id === 'augusta-12' ? 72 : 61;
  const defaultWind = hole.id === 'st-andrews-17' ? 16 : hole.id === 'pebble-beach-7' ? 12 : 9;
  const defaultDir = hole.id === 'tpc-sawgrass-17' ? 140 : 270;
  const physics = computeAtmosphericPhysics(defaultTemp, 68, 1014.5, hole.altitudeFeet);

  return {
    tempF: defaultTemp,
    humidityPct: 68,
    pressureHpa: 1014.5,
    windSpeedMph: defaultWind,
    windDirDeg: defaultDir,
    windGustMph: defaultWind + 6,
    conditionText: `Climatology (${compassLabelFromDegrees(defaultDir)} Breeze)`,
    source: 'model',
    ...physics,
    updatedAt: 'Local Baseline',
  };
}

export function formatWindDirectionLabel(deg: number): string {
  return `${compassLabelFromDegrees(deg)} (${Math.round(((deg % 360) + 360) % 360)}°)`;
}
