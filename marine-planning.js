const MarinePlanning = (() => {
  const HOUR = 3600000;
  const MARINE_CONDITION_LIMITS = {
    Excellent: { wave: 0.5, wind: 15 },
    Good: { wave: 1, wind: 20 },
    Moderate: { wave: 1.5, wind: 25 }
  };
  // Editable general guidance, not vessel-specific safety limits.
  const DEFAULT_THRESHOLDS = {
    wind: { caution: 10, unfavourable: 15 },
    gust: { caution: 15, unfavourable: 20 },
    wave: { caution: 0.5, unfavourable: 1 },
    swell: { caution: 0.5, unfavourable: 1 },
    wave_period: { caution: 5, unfavourable: 3 },
    swell_period: { caution: 6, unfavourable: 4 },
    visibility: { caution: 5, unfavourable: 3 },
    cautionWeatherCodes: [61, 63, 65, 71, 73, 80, 81, 82, 85],
    unfavourableWeatherCodes: [66, 67, 75, 86, 95, 96, 99]
  };
  const knownWeatherCodes = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
  const thunderCodes = [95, 96, 99];
  const labels = { wind: "Wind speed", gust: "Wind gusts", wave: "Wave height", swell: "Swell height",
    wave_period: "Short wave period", swell_period: "Short swell period", visibility: "Low visibility" };
  const lowerLimits = ["wave_period", "swell_period", "visibility"];
  const knots = kmh => Number.isFinite(kmh) ? kmh / 1.852 : null;
  const nauticalMiles = metres => Number.isFinite(metres) ? metres / 1852 : null;
  const compass = degrees => {
    if (!Number.isFinite(degrees)) return null;
    const normalized = ((degrees % 360) + 360) % 360;
    const points = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
    return `${points[Math.round(normalized / 22.5) % 16]} ${Math.round(normalized) % 360}\u00b0`;
  };
  const weatherRisk = code => knownWeatherCodes.includes(code) ? {
    thunderstorm: thunderCodes.includes(code), severe: DEFAULT_THRESHOLDS.unfavourableWeatherCodes.includes(code)
  } : { thunderstorm: null, severe: null };

  function validateThresholds(thresholds) {
    if (!thresholds || typeof thresholds !== "object" || Array.isArray(thresholds)) {
      throw new Error("Thresholds must be a configuration object.");
    }
    for (const key of Object.keys(labels)) {
      const rule = thresholds[key];
      if (!rule || !Number.isFinite(rule.caution) || !Number.isFinite(rule.unfavourable)
          || rule.caution < 0 || rule.unfavourable < 0
          || (lowerLimits.includes(key) ? rule.caution < rule.unfavourable : rule.caution > rule.unfavourable)) {
        throw new Error(`Invalid ${key} thresholds. Check numbers and caution/unfavourable ordering.`);
      }
    }
    for (const key of ["cautionWeatherCodes", "unfavourableWeatherCodes"]) {
      if (!Array.isArray(thresholds[key]) || thresholds[key].some(code => !knownWeatherCodes.includes(code))) {
        throw new Error(`Invalid WMO weather codes in ${key}.`);
      }
    }
    return thresholds;
  }

  function evaluate(row, thresholds = DEFAULT_THRESHOLDS) {
    validateThresholds(thresholds);
    const factors = [];
    const missing = [];
    let level = 0;
    const data = { ...row, wind: knots(row.wind), gust: knots(row.gust), visibility: nauticalMiles(row.visibility) };
    for (const [key, label] of Object.entries(labels)) {
      if (key === "wave_period" && row.wave === 0) continue;
      if (key === "swell_period" && row.swell === 0) continue;
      const measurement = data[key];
      if (!Number.isFinite(measurement) || measurement < 0) {
        missing.push(`${label}: unavailable`);
        continue;
      }
      const rule = thresholds[key];
      const lower = lowerLimits.includes(key);
      const severity = (lower ? measurement < rule.unfavourable : measurement > rule.unfavourable) ? 2
        : (lower ? measurement < rule.caution : measurement > rule.caution) ? 1 : 0;
      if (severity) {
        level = Math.max(level, severity);
        const unit = ["wind", "gust"].includes(key) ? "kn" : key === "visibility" ? "nm"
          : lower ? "s" : "m";
        factors.push(`${label}: ${measurement.toFixed(1)} ${unit}`);
      }
    }
    if (!knownWeatherCodes.includes(row.weather_code)) missing.push("Thunderstorm/severe-weather risk: unavailable");
    else if (thresholds.unfavourableWeatherCodes.includes(row.weather_code)) {
      level = 2;
      factors.push(thunderCodes.includes(row.weather_code) ? "Thunderstorm risk (WMO forecast)" : "Severe-weather risk (WMO forecast)");
    } else if (thresholds.cautionWeatherCodes.includes(row.weather_code)) {
      level = Math.max(level, 1);
      factors.push("Adverse weather (WMO forecast)");
    }
    return { status: missing.length ? "Data unavailable" : ["Favourable", "Caution", "Unfavourable"][level],
      factors: [...missing, ...factors] };
  }

  function timeline(weather, marine, start, count = 25) {
    const time = new Date(start).getTime();
    if (!Number.isFinite(time) || !Number.isInteger(count) || count < 1) throw new Error("Invalid timeline interval.");
    const weatherByTime = new Map(weather.map(row => [new Date(row.time).getTime(), row]));
    const marineByTime = new Map(marine.map(row => [new Date(row.time).getTime(), row]));
    const first = Math.floor(time / HOUR) * HOUR;
    return Array.from({ length: count }, (_, index) => {
      const hour = first + index * HOUR;
      return { ...weatherByTime.get(hour), ...marineByTime.get(hour), time: new Date(hour).toISOString() };
    });
  }

  function marineRating(windKnots, wave, limits = MARINE_CONDITION_LIMITS) {
    if (!limits || typeof limits !== "object" || Array.isArray(limits)) {
      throw new Error("Invalid marine condition limits: expected a configuration object.");
    }
    const levels = ["Excellent", "Good", "Moderate"];
    for (const [index, level] of levels.entries()) {
      const rule = limits[level];
      const previous = index ? limits[levels[index - 1]] : null;
      if (!rule || !Number.isFinite(rule.wind) || !Number.isFinite(rule.wave)
          || rule.wind <= 0 || rule.wave <= 0
          || (previous && (rule.wind <= previous.wind || rule.wave <= previous.wave))) {
        throw new Error("Invalid marine condition limits: use increasing positive wind/wave bounds.");
      }
    }
    if (!Number.isFinite(windKnots) || !Number.isFinite(wave) || windKnots < 0 || wave < 0) {
      return "Data unavailable";
    }
    return levels.find(level => windKnots < limits[level].wind && wave < limits[level].wave) || "Poor";
  }

  function marineOutlook(weather, marine, start, timeZone = "Europe/Madrid") {
    const dates = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const days = new Map();
    for (const row of timeline(weather, marine, start, 75)) {
      const date = dates.format(new Date(row.time));
      if (!days.has(date)) {
        if (days.size === 3) break;
        days.set(date, []);
      }
      days.get(date).push(row);
    }
    const range = (rows, key, convert = number => number) => {
      const values = rows.map(row => convert(row[key])).filter(Number.isFinite);
      return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
    };
    return Array.from(days.values(), rows => {
      const wind = range(rows, "wind", knots);
      const wave = range(rows, "wave");
      const peakWind = rows.reduce((peak, row) =>
        Number.isFinite(row.wind) && (!peak || row.wind > peak.wind) ? row : peak, null);
      const complete = rows.every(row => Number.isFinite(row.wind) && row.wind >= 0
        && Number.isFinite(row.wave) && row.wave >= 0);
      return { time: rows[0].time, samples: rows.length, wind, wave, windDirection: peakWind?.direction,
        wavePeriod: range(rows, "wave_period"), seaTemperature: range(rows, "sea_temperature"),
        rating: complete ? marineRating(wind.max, wave.max) : "Data unavailable" };
    });
  }

  function evaluateTrip(weather, marine, departure, duration, thresholds = DEFAULT_THRESHOLDS) {
    const start = new Date(departure).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0 || duration > 24) {
      throw new Error("Select a valid departure and trip duration between 0 and 24 hours.");
    }
    const end = start + duration * HOUR;
    // Assess every hourly interval overlapping the trip; do not interpolate missing samples.
    const hours = Math.ceil(end / HOUR) - Math.floor(start / HOUR);
    const rows = timeline(weather, marine, start, hours);
    const assessments = rows.map(row => ({ time: row.time, ...evaluate(row, thresholds) }));
    const missing = assessments.some(item => item.status === "Data unavailable");
    const outside = assessments.some(item => item.status === "Unfavourable");
    return {
      withinLimits: !missing && !outside,
      status: missing ? "Data unavailable" : outside ? "Unfavourable"
        : assessments.some(item => item.status === "Caution") ? "Caution" : "Favourable",
      departure: new Date(start).toISOString(), returnTime: new Date(end).toISOString(),
      assessments
    };
  }

  function bestBoatingWindow(weather, marine, now, duration, limits, timeZone = "Europe/Madrid") {
    const start = new Date(now).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0 || duration > 24) {
      throw new Error("Select a valid departure and trip duration between 0 and 24 hours.");
    }
    if (!limits || !Number.isFinite(limits.wind) || !Number.isFinite(limits.wave)
        || limits.wind < 0 || limits.wave < 0) {
      throw new Error("Check boat length, preferred limits and trip duration.");
    }
    const dates = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const today = dates.format(new Date(start));
    let best = null;
    let bestLoss = Infinity;
    let incomplete = false;
    for (let departure = Math.ceil(start / HOUR) * HOUR; dates.format(new Date(departure)) === today; departure += HOUR) {
      const end = departure + duration * HOUR;
      if (dates.format(new Date(end - 1)) !== today) break;
      const rows = timeline(weather, marine, departure, Math.ceil(duration));
      if (rows.some(row => !Number.isFinite(row.wind) || row.wind < 0 || !Number.isFinite(row.wave) || row.wave < 0)) {
        incomplete = true;
        continue;
      }
      const wind = Math.max(...rows.map(row => knots(row.wind)));
      const wave = Math.max(...rows.map(row => row.wave));
      if (wind > limits.wind || wave > limits.wave) continue;
      // Equal weights, using the worst values over every overlapping trip hour.
      const loss = ((limits.wind === 0 ? 0 : wind / limits.wind) + (limits.wave === 0 ? 0 : wave / limits.wave)) / 2;
      if (loss < bestLoss) {
        bestLoss = loss;
        best = { status: "available", departure: new Date(departure).toISOString(), returnTime: new Date(end).toISOString(),
          wind, wave, score: Math.round(100 * (1 - loss)) };
      }
    }
    return best ? { ...best, incomplete } : { status: incomplete ? "unavailable" : "no-window" };
  }

  return { DEFAULT_THRESHOLDS, MARINE_CONDITION_LIMITS, HOUR, knots, nauticalMiles, compass, weatherRisk,
    validateThresholds, evaluate, timeline, marineRating, marineOutlook, evaluateTrip, bestBoatingWindow };
})();

if (typeof module !== "undefined" && module.exports) module.exports = MarinePlanning;
