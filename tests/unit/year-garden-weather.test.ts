import { describe, expect, it } from "vitest";
import {
  fallbackCityFromTimezone,
  mapClockToTimeOfDay,
  mapWmoToGardenWeather,
} from "@/lib/year-garden/weather";

describe("year garden live weather mapping", () => {
  it("maps WMO codes to 3D garden weather effects accurately", () => {
    expect(mapWmoToGardenWeather(0).weather).toBe("sunny");
    expect(mapWmoToGardenWeather(3).weather).toBe("mist");
    expect(mapWmoToGardenWeather(61).weather).toBe("rain_sun");
    expect(mapWmoToGardenWeather(73).weather).toBe("snow");
    expect(mapWmoToGardenWeather(95).weather).toBe("storm");
  });

  it("maps local clock and is_day flags to garden lighting modes", () => {
    expect(mapClockToTimeOfDay(22, false)).toBe("night");
    expect(mapClockToTimeOfDay(7, true)).toBe("morning");
    expect(mapClockToTimeOfDay(14, true)).toBe("afternoon");
    expect(mapClockToTimeOfDay(18, true)).toBe("dusk");
  });

  it("extracts a clean fallback city name from IANA timezone", () => {
    expect(fallbackCityFromTimezone("Asia/Kolkata")).toBe("Kolkata");
    expect(fallbackCityFromTimezone("America/New_York")).toBe("New York");
  });
});
