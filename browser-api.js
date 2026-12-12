const CostaBrowserApi = (() => {
  const TTL = 30 * 60000;
  const MAX_AGE = 24 * 3600000;
  const PREFIX = "costapulse-browser-v1:";

  function parseHourly(payload, fields) {
    const hourly = payload?.hourly;
    if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) throw new Error("Open-Meteo returned no hourly forecast.");
    for (const field of Object.values(fields)) {
      if (field in hourly && (!Array.isArray(hourly[field]) || hourly[field].length !== hourly.time.length)) {
        throw new Error("Invalid Open-Meteo forecast field format.");
      }
    }
    return hourly.time.map((timestamp, index) => {
      if (!Number.isFinite(timestamp) || !Number.isFinite(new Date(timestamp * 1000).getTime())
          || index && timestamp <= hourly.time[index - 1]) throw new Error("Invalid Open-Meteo forecast timestamp.");
      return { time: new Date(timestamp * 1000).toISOString(), ...Object.fromEntries(Object.entries(fields)
        .map(([key, field]) => [key, Number.isFinite(hourly[field]?.[index]) ? hourly[field][index] : null])) };
    });
  }

  function create({ config, fetcher = fetch, storage = localStorage, now = Date.now, visible = () => true, timeout = 25000 }) {
    const cached = new Map();
    const entries = new Map();
    const pending = new Map();
    let batch = null;
    let nextAttempt = now();
    let cacheError = false;
    const locations = config.locations;
    const response = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { "Content-Type": "application/json" }
    });
    const age = result => now() - Date.parse(result.fetched_at);
    const valid = result => result && result.source === "openmeteo" && result.data?.schema === config.schema
      && Array.isArray(result.data.weather) && result.data.weather.length
      && Array.isArray(result.data.marine) && result.data.marine.length && age(result) >= 0 && age(result) < MAX_AGE;

    function read(location) {
      if (cached.has(location)) return cached.get(location);
      try {
        const text = storage.getItem(PREFIX + location);
        if (!text) return null;
        const result = JSON.parse(text);
        if (!valid(result) || result.location !== location) return null;
        cached.set(location, result);
        entries.set(location, { last_success: result.fetched_at, data_updated: result.updated, error: result.error });
        return result;
      } catch (error) {
        cacheError = true;
        console.error("CostaPulse browser cache read failed:", error);
        return null;
      }
    }

    function envelope(result, error = null) {
      return { ...result, cache_age: Math.max(0, age(result) / 1000), stale: Boolean(error), error,
        data: { ...result.data, warnings: cacheError
          ? [...result.data.warnings, "Browser storage unavailable. Forecast caching may not survive closing this page."] : result.data.warnings } };
    }

    async function source(location, marine) {
      const fields = marine ? config.marine_fields : config.weather_fields;
      const params = new URLSearchParams({ latitude: location.lat, longitude: location.lon,
        hourly: Object.values(fields).join(","), timezone: "UTC", timeformat: "unixtime", forecast_days: 7 });
      if (marine) { params.set("cell_selection", "sea"); params.set("velocity_unit", "kmh"); }
      else params.set("wind_speed_unit", "kmh");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const result = await fetcher(`${marine ? "https://marine-api.open-meteo.com/v1/marine" : "https://api.open-meteo.com/v1/forecast"}?${params}`,
          { cache: "no-store", signal: controller.signal });
        if (!result.ok) throw new Error(`Open-Meteo HTTP ${result.status}`);
        return parseHourly(await result.json(), fields);
      } catch (error) {
        console.error(`Open-Meteo ${marine ? "marine" : "weather"} request failed:`, error);
        throw new Error(marine ? "Open-Meteo marine API request failed." : "Open-Meteo weather API request failed.");
      } finally {
        clearTimeout(timer);
      }
    }

    async function retrieve(locationId, force = false) {
      const place = locations.find(place => place.id === locationId);
      if (!place) throw new Error("Unknown source or location.");
      const previous = read(locationId);
      if (!force && valid(previous) && age(previous) < TTL) return envelope(previous, entries.get(locationId)?.error);
      if (pending.has(locationId)) return pending.get(locationId);
      const work = (async () => {
        try {
          const results = await Promise.allSettled([source(place, false), source(place, true)]);
          const failed = results.find(result => result.status === "rejected");
          if (failed) throw failed.reason;
          const [weatherRows, marine] = results.map(result => result.value);
          const weather = weatherRows.filter(row => Date.parse(row.time) >= now() - 3600000);
          if (!weather.some(row => Number.isFinite(row.wind) || Number.isFinite(row.temperature))) {
            throw new Error("No current forecast returned by the source.");
          }
          if (!marine.some(row => Date.parse(row.time) >= now() - 3 * 3600000
              && ["wave", "swell_direction", "swell_period"].some(key => Number.isFinite(row[key])))) {
            throw new Error("Marine data unavailable for the selected point.");
          }
          const unavailable = [[weather, config.weather_fields], [marine, config.marine_fields]]
            .flatMap(([rows, fields]) => Object.entries(fields).filter(([key]) => !rows.some(row => Number.isFinite(row[key])))
              .map(([, field]) => field));
          const timestamp = new Date(now()).toISOString();
          const result = { source: "openmeteo", location: locationId, fetched_at: timestamp, updated: timestamp,
            forecast_generated_at: null, cache_age: 0, stale: false, error: null,
            data: { schema: config.schema, weather, marine, warnings: [], unavailable } };
          cached.set(locationId, result);
          try {
            storage.setItem(PREFIX + locationId, JSON.stringify(result));
          } catch (error) {
            cacheError = true;
            console.error("CostaPulse browser cache write failed:", error);
          }
          entries.set(locationId, { last_success: timestamp, data_updated: timestamp, error: null });
          console.info(`CostaPulse update successful: Open-Meteo/${locationId} at ${timestamp}`);
          return envelope(result);
        } catch (error) {
          console.error(`CostaPulse update failed: Open-Meteo/${locationId}`, error);
          const status = entries.get(locationId) || {};
          entries.set(locationId, { ...status, error: error.message });
          if (valid(previous)) {
            const fallback = { ...previous, stale: true, error: error.message };
            cached.set(locationId, fallback);
            try { storage.setItem(PREFIX + locationId, JSON.stringify(fallback)); }
            catch (storageFailure) { cacheError = true; console.error("CostaPulse cached warning could not be saved:", storageFailure); }
            return envelope(fallback, error.message);
          }
          throw error;
        }
      })();
      pending.set(locationId, work);
      try { return await work; }
      finally { pending.delete(locationId); }
    }

    function startBatch(force) {
      if (batch) return;
      nextAttempt = Infinity;
      batch = (async () => {
        for (const location of locations) {
          try { await retrieve(location.id, force || Boolean(entries.get(location.id)?.error)); }
          catch (error) { console.error("CostaPulse browser batch location failed:", location.id, error); }
        }
      })().finally(() => {
        batch = null;
        nextAttempt = locations.some(place => entries.get(place.id)?.error) ? now() + 5 * 60000
          : Math.min(...locations.map(place => Date.parse(entries.get(place.id)?.last_success) + TTL));
      });
    }

    function status() {
      locations.forEach(place => read(place.id));
      const rows = locations.map(place => {
        const entry = entries.get(place.id) || {};
        return { source: "openmeteo", data_source: "openmeteo", location: place.id,
          last_success: entry.last_success || null, data_updated: entry.data_updated || null,
          error: entry.error || (!entry.last_success || now() - Date.parse(entry.last_success) >= MAX_AGE
            ? "No successful update in the last 24 hours." : null) };
      });
      const complete = rows.every(row => row.last_success);
      return { refresh_mode: "browser", scheduler_active: false, next_update: null,
        status: batch ? "Updating" : rows.some(row => row.error) ? "Error" : "Online",
        last_success: complete ? rows.map(row => row.last_success).sort()[0] : null, entries: rows };
    }

    return {
      async fetch(path, options = {}) {
        if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
        const url = new URL(path, "https://costapulse.invalid");
        if (url.pathname === "/api/locations") return response(locations);
        if (url.pathname === "/api/sources") return response([{ id: "openmeteo", name: "Open-Meteo" }]);
        if (url.pathname === "/api/update") {
          startBatch(true);
          return response({ status: "Updating" }, 202);
        }
        if (url.pathname === "/api/update-status") {
          if (!batch && now() >= nextAttempt && visible()) startBatch(false);
          return response(status());
        }
        if (url.pathname === "/api/forecast") {
          if ((url.searchParams.get("source") || "openmeteo") !== "openmeteo") return response({ error: "Unknown data source." }, 400);
          try {
            const result = await retrieve(url.searchParams.get("location") || "marbella", options.method === "POST");
            if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
            return response(result);
          } catch (error) {
            if (error.name === "AbortError") throw error;
            return response({ error: error.message, stale: true }, 503);
          }
        }
        return response({ error: "Unknown source or location." }, 404);
      }
    };
  }
  return { create, parseHourly };
})();

const CostaStaticApi = typeof document !== "undefined" && document.documentElement.dataset.edition === "static"
  ? CostaBrowserApi.create({ config: CostaBrowserConfig, visible: () => document.visibilityState === "visible" }) : null;

if (typeof module !== "undefined" && module.exports) module.exports = CostaBrowserApi;
