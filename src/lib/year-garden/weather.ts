import type { GardenTimeOfDay, GardenWeather } from "./growth-3d";

export interface LiveWeatherSnapshot {
  locationLabel: string;
  temperatureC: number;
  wmoCode: number;
  isDay: boolean;
  windSpeedKmh: number;
  conditionLabel: string;
  gardenWeather: GardenWeather;
  gardenTime: GardenTimeOfDay;
  updatedAt: number;
  isLive: boolean;
}

const WEATHER_CACHE_KEY = "trckr-garden-weather-cache";
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export function mapWmoToGardenWeather(code: number): {
  weather: GardenWeather;
  label: string;
} {
  if (code === 0) return { weather: "sunny", label: "Clear" };
  if (code === 1) return { weather: "sunny", label: "Mostly Clear" };
  if (code === 2) return { weather: "mist", label: "Partly Cloudy" };
  if (code === 3) return { weather: "mist", label: "Overcast" };
  if (code === 45 || code === 48) return { weather: "mist", label: "Foggy Mist" };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { weather: "rain_sun", label: "Rain" };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { weather: "snow", label: "Snow" };
  }
  if (code >= 95 && code <= 99) {
    return { weather: "storm", label: "Thunderstorm" };
  }
  return { weather: "sunny", label: "Clear" };
}

export function mapClockToTimeOfDay(hour: number, isDay: boolean): GardenTimeOfDay {
  if (!isDay || hour < 5 || hour >= 20) return "night";
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 17 && hour < 20) return "dusk";
  return "afternoon";
}

export function fallbackCityFromTimezone(tz?: string): string {
  try {
    const resolved = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";
    const part = resolved.split("/").pop() ?? "Local";
    return part.replace(/_/g, " ");
  } catch {
    return "Local";
  }
}

export function readCachedWeather(): LiveWeatherSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveWeatherSnapshot;
    if (!parsed || typeof parsed.updatedAt !== "number") return null;
    if (Date.now() - parsed.updatedAt > WEATHER_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedWeather(snapshot: LiveWeatherSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/**
 * Fetches live local weather from Open-Meteo (zero API key required) using
 * browser geolocation, cached cleanly for 30 minutes in `localStorage`.
 */
export async function fetchLiveLocalWeather(options?: {
  forceRefresh?: boolean;
}): Promise<{ ok: true; data: LiveWeatherSnapshot } | { ok: false; error: string }> {
  if (!options?.forceRefresh) {
    const cached = readCachedWeather();
    if (cached) return { ok: true, data: cached };
  }

  if (typeof window === "undefined" || !("geolocation" in navigator)) {
    return { ok: false, error: "Location is unavailable in this browser." };
  }

  try {
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 7000,
        maximumAge: 15 * 60 * 1000,
      });
    });

    const lat = position.coords.latitude.toFixed(4);
    const lon = position.coords.longitude.toFixed(4);

    const weatherRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day,wind_speed_10m,precipitation&timezone=auto`,
    );
    if (!weatherRes.ok) {
      return { ok: false, error: "Could not reach weather service." };
    }
    const json = (await weatherRes.json()) as {
      timezone?: string;
      current?: {
        temperature_2m?: number;
        weather_code?: number;
        is_day?: number;
        wind_speed_10m?: number;
      };
    };

    const current = json.current ?? {};
    const temp = Math.round(Number(current.temperature_2m ?? 22));
    const wmo = Number(current.weather_code ?? 0);
    const isDay = Number(current.is_day ?? 1) === 1;
    const wind = Math.round(Number(current.wind_speed_10m ?? 0));
    const mapped = mapWmoToGardenWeather(wmo);

    // Optional lightweight city name lookup (falls back cleanly to timezone city).
    let locationLabel = fallbackCityFromTimezone(json.timezone);
    try {
      const geoRes = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      );
      if (geoRes.ok) {
        const geo = (await geoRes.json()) as {
          city?: string;
          locality?: string;
          principalSubdivision?: string;
        };
        const candidate = geo.city || geo.locality || geo.principalSubdivision;
        if (candidate && candidate.trim()) locationLabel = candidate.trim();
      }
    } catch {
      // Timezone city fallback already set.
    }

    const localHour = new Date().getHours();
    const gardenTime = mapClockToTimeOfDay(localHour, isDay);

    const snapshot: LiveWeatherSnapshot = {
      locationLabel,
      temperatureC: temp,
      wmoCode: wmo,
      isDay,
      windSpeedKmh: wind,
      conditionLabel: `${mapped.label}${isDay ? "" : " Night"}`,
      gardenWeather: mapped.weather,
      gardenTime,
      updatedAt: Date.now(),
      isLive: true,
    };

    writeCachedWeather(snapshot);
    return { ok: true, data: snapshot };
  } catch {
    return {
      ok: false,
      error: "Location permission denied — using manual weather mode.",
    };
  }
}
