const $ = id => document.getElementById(id);
const t = (key, params) => CostaI18n.t(key, params);
const apiFetch = (path, options) => typeof CostaStaticApi !== "undefined" && CostaStaticApi
  ? CostaStaticApi.fetch(path, options) : fetch(path, options);
const madrid = "Europe/Madrid";
const dateKey = date => new Intl.DateTimeFormat("en-CA", { timeZone: madrid, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const hourLabel = date => new Intl.DateTimeFormat(CostaI18n.locale, { timeZone: madrid, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
const value = (number, unit = "", digits = 0) => Number.isFinite(number)
  ? `${new Intl.NumberFormat(CostaI18n.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)}${unit}` : "—";
const direction = number => Number.isFinite(number) ? CostaI18n.compass(number) : "—";
const metrics = [
  ["☼", "Temperature", "temperature", "°C"],
  ["↗", "Wind", "wind", " km/h"],
  ["➤", "Wind direction", "direction", ""],
  ["≈", "Wave height", "wave", " m"],
  ["☁", "Cloud cover", "clouds", "%"],
  ["☂", "Rain probability", "rain", "%"],
  ["☀", "UV index", "uv", ""]
];
let places = [];
let currentChart = null;
let requestId = 0;
let controller;
let displayedUpdate = null;
let checkingUpdates = false;
let updatingAll = false;
let startingUpdate = false;
let displayedForecast = null;
let displayedSelection = null;
let marineChartInstances = [];
let lastUpdateReport = null;
let lastStatusError = null;
let lastLoadError = null;
let configuredSources = [];
const marineValue = (number, unit = "", digits = 1) => Number.isFinite(number) ? value(number, unit, digits) : t("Unavailable");
const marineDirection = number => CostaI18n.compass(number);
const marineHour = time => new Intl.DateTimeFormat(CostaI18n.locale, {
  timeZone: madrid, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short"
}).format(new Date(time));
const formatTimestamp = timestamp => timestamp ? new Intl.DateTimeFormat(CostaI18n.locale, {
  timeZone: madrid, dateStyle: "short", timeStyle: "medium"
}).format(new Date(timestamp)) : "—";

function showNotice(message, error = false) {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
}

function setMetrics(weather = {}, marine = {}) {
  const data = { ...weather, ...marine };
  $("metrics").replaceChildren(...metrics.map(([icon, label, key, unit]) => {
    const item = document.createElement("article");
    item.className = "metric";
    const iconElement = document.createElement("div");
    iconElement.className = "metric-icon";
    iconElement.textContent = icon;
    const caption = document.createElement("label");
    caption.textContent = t(label);
    const number = document.createElement("strong");
    number.textContent = key === "direction" ? direction(data[key]) : key === "wind"
      ? value(MarinePlanning.knots(data[key]), " kn", 1) : value(data[key], unit, key === "wave" ? 1 : 0);
    if (key === "wind" && Number.isFinite(data[key])) {
      const secondary = document.createElement("small");
      secondary.textContent = ` (${value(data[key], " km/h", 1)})`;
      number.append(secondary);
    }
    item.append(iconElement, caption, number);
    return item;
  }));
}

function nearest(rows, target, tolerance = 3 * 3600000) {
  let best = null;
  let difference = Infinity;
  for (const row of rows) {
    const distance = Math.abs(new Date(row.time).getTime() - target.getTime());
    if (distance < difference) { best = row; difference = distance; }
  }
  return difference <= tolerance ? best : null;
}

function renderMarine(weather, marine, now) {
  const wave = nearest(marine, now) || {};
  const current = nearest(weather, now) || {};
  const fields = [
    ["Wave height", value(wave.wave, " m", 1)],
    ["Swell direction", direction(wave.swell_direction)],
    ["Swell period", value(wave.swell_period, " s", 1)],
    ["Wind gusts", value(MarinePlanning.knots(current.gust), " kn", 1)],
    ["Sea temperature", value(wave.sea_temperature, "°C", 1)]
  ];
  $("marine").replaceChildren(...fields.map(([label, content]) => {
    const div = document.createElement("div");
    const small = document.createElement("small");
    const strong = document.createElement("strong");
    small.textContent = t(label);
    strong.textContent = content;
    div.append(small, strong);
    return div;
  }));
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  $("marineHours").replaceChildren(...Array.from({ length: 8 }, (_, index) => {
    const timestamp = new Date(start.getTime() + (index + 1) * 3600000);
    const row = nearest(weather, timestamp, 5 * 60000) || {};
    const span = document.createElement("span");
    const small = document.createElement("small");
    small.textContent = hourLabel(timestamp);
    span.append(small, document.createTextNode(value(MarinePlanning.knots(row.wind), " kn", 1)));
    const detail = document.createElement("em");
    detail.textContent = `${direction(row.direction)} · ${t("gusts")} ${value(MarinePlanning.knots(row.gust), " kn", 1)}`;
    span.append(detail);
    return span;
  }));
}

function createMarineCard([label, content, secondary]) {
  const card = document.createElement("article");
  card.className = "marine-card";
  const title = document.createElement("small");
  title.textContent = t(label);
  const number = document.createElement("strong");
  number.textContent = content;
  card.append(title, number);
  if (secondary) {
    const detail = document.createElement("span");
    detail.textContent = secondary;
    card.append(detail);
  }
  return card;
}

function setMarineRating(element, rating) {
  const icons = { Excellent: "✅", Good: "🟢", Moderate: "🟡", Poor: "🔴" };
  element.textContent = `${t(rating)}${icons[rating] ? ` ${icons[rating]}` : ""}`;
  element.dataset.status = rating;
}

function renderMarineOverview(weather, marine, now) {
  const row = MarinePlanning.timeline(weather, marine, now, 1)[0];
  const place = places.find(place => place.id === $("location").value);
  $("marineOverviewLocation").textContent = place
    ? `${placeName(place)} · ${value(place.lat, "", 4)}° ${t("N")}, ${value(Math.abs(place.lon), "", 4)}° ${t("W")}` : t("SELECTED MARINA");
  const stale = displayedForecast?.stale;
  const rating = stale ? "Data unavailable" : MarinePlanning.marineRating(MarinePlanning.knots(row.wind), row.wave);
  setMarineRating($("marineRating"), rating);
  $("marineOverviewNotice").textContent = !displayedForecast
    ? t("Marine data is not available yet. Try Update Now or select another location.")
    : stale ? t("The API is temporarily unavailable. The last successful forecast is displayed; the rating is unverified. Try Update Now.")
      : t("{hour} · Open-Meteo model forecast · Last Updated: {updated} · 30 min. cache",
        { hour: marineHour(row.time), updated: formatTimestamp(displayedForecast.updated) });
  $("marineOverview").replaceChildren(...[
    ["Wind speed", marineValue(MarinePlanning.knots(row.wind), " kn", 2), marineValue(row.wind, " km/h")],
    ["Wind direction", marineDirection(row.direction)],
    ["Wave height", marineValue(row.wave, " m", 2)],
    ["Wave period", marineValue(row.wave_period, " s")],
    ["Sea surface temperature", marineValue(row.sea_temperature, "°C")]
  ].map(createMarineCard));
  const interval = (range, unit, digits = 1) => !range ? t("Unavailable")
    : range.min === range.max ? marineValue(range.max, unit, digits)
      : `${value(range.min, "", digits)}–${value(range.max, unit, digits)}`;
  $("marineOutlook").replaceChildren(...MarinePlanning.marineOutlook(weather, marine, now, madrid).map((day, index) => {
    const card = document.createElement("article");
    card.className = "marine-card";
    const title = document.createElement("h4");
    title.textContent = index === 0 ? t("Today") : new Intl.DateTimeFormat(CostaI18n.locale, {
      timeZone: madrid, weekday: "short", day: "numeric", month: "short"
    }).format(new Date(day.time));
    const status = document.createElement("span");
    status.className = "status-pill marine-rating";
    setMarineRating(status, stale ? "Data unavailable" : day.rating);
    const list = document.createElement("dl");
    for (const [label, content] of [
      ["Wind speed", interval(day.wind, " kn", 2)],
      ["Wind direction (at peak wind)", marineDirection(day.windDirection)],
      ["Wave height", interval(day.wave, " m", 2)],
      ["Wave period", interval(day.wavePeriod, " s")],
      ["Sea surface temperature", interval(day.seaTemperature, "°C")]
    ]) {
      const name = document.createElement("dt");
      name.textContent = t(label);
      const number = document.createElement("dd");
      number.textContent = content;
      list.append(name, number);
    }
    card.append(title, status, list);
    return card;
  }));
}

function renderMarineCards(row, updated) {
  const risk = MarinePlanning.weatherRisk(row.weather_code);
  const fields = [
    ["Wind speed", marineValue(MarinePlanning.knots(row.wind), " kn"), marineValue(row.wind, " km/h")],
    ["Wind gusts", marineValue(MarinePlanning.knots(row.gust), " kn"), marineValue(row.gust, " km/h")],
    ["Wind direction (from)", marineDirection(row.direction)],
    ["Significant wave height", marineValue(row.wave, " m")],
    ["Wave direction (from)", marineDirection(row.wave_direction)],
    ["Wave period", marineValue(row.wave_period, " s")],
    ["Wind-wave height", marineValue(row.wind_wave, " m")],
    ["Swell height", marineValue(row.swell, " m")],
    ["Swell direction (from)", marineDirection(row.swell_direction)],
    ["Swell period", marineValue(row.swell_period, " s")],
    ["Sea-surface temperature", marineValue(row.sea_temperature, "°C")],
    ["Ocean-current speed", marineValue(MarinePlanning.knots(row.current_speed), " kn"), marineValue(row.current_speed, " km/h")],
    ["Ocean-current direction (towards)", marineDirection(row.current_direction)],
    ["Visibility", marineValue(MarinePlanning.nauticalMiles(row.visibility), " nm"), marineValue(Number.isFinite(row.visibility) ? row.visibility / 1000 : null, " km")],
    ["Rain and thunderstorm risk", marineValue(row.rain, "%", 0),
      t(risk.thunderstorm === null ? "Thunderstorm risk unavailable" : risk.thunderstorm ? "Thunderstorm signal (WMO forecast)"
        : risk.severe ? "Severe-weather signal (WMO forecast)" : "No thunderstorm signal in this model hour")],
    ["Last successful update", updated ? formatTimestamp(updated) : t("Unavailable")],
    ["Wave peak period", marineValue(row.wave_peak_period, " s")],
    ["Wind-wave direction (from)", marineDirection(row.wind_wave_direction)],
    ["Wind-wave period", marineValue(row.wind_wave_period, " s")],
    ["Swell peak period", marineValue(row.swell_peak_period, " s")],
    ["Modelled sea level (MSL)", marineValue(row.sea_level, " m", 2), t("Not local harbour tide times")],
    ["Surface pressure", marineValue(row.pressure, " hPa", 0)],
    ["Cloud cover / weather code", marineValue(row.clouds, "%", 0), Number.isFinite(row.weather_code) ? t("WMO code {code}", { code: row.weather_code }) : t("Weather code unavailable")]
  ];
  $("marineCards").replaceChildren(...fields.map(createMarineCard));
}

function renderMarineCharts(rows) {
  for (const chart of marineChartInstances) chart.destroy();
  marineChartInstances = [];
  const groups = [
    ["Wind and gusts", "kn", [["Wind", row => MarinePlanning.knots(row.wind)], ["Gusts", row => MarinePlanning.knots(row.gust)]]],
    ["Wave and swell height", "m", [["Wave", row => row.wave], ["Swell", row => row.swell]]],
    ["Wave and swell period", "s", [["Wave", row => row.wave_period], ["Swell", row => row.swell_period]]],
    ["Wind and wave direction (from)", "degrees", [["Wind", row => row.direction], ["Wave", row => row.wave_direction]]],
    ["Visibility", "nm", [["Visibility", row => MarinePlanning.nauticalMiles(row.visibility)]]],
    ["Ocean-current speed", "kn", [["Current", row => MarinePlanning.knots(row.current_speed)]]],
    ["Sea temperature", "°C", [["Sea temperature", row => row.sea_temperature]]]
  ];
  $("marineCharts").replaceChildren(...groups.map(([title, unit, series]) => {
    const panel = document.createElement("div");
    panel.className = "panel";
    const heading = document.createElement("h4");
    heading.textContent = `${t(title)} · ${unit === "degrees" ? t("degrees") : unit}`;
    panel.append(heading);
    const datasets = series.map(([label, getter], index) => ({
      label: t(label), data: rows.map(row => Number.isFinite(getter(row)) ? getter(row) : null),
      borderColor: index ? "#e59868" : "#15988b", pointRadius: 2, tension: 0,
      spanGaps: false, showLine: unit !== "degrees"
    }));
    if (typeof Chart === "undefined" || !datasets.some(dataset => dataset.data.some(Number.isFinite))) {
      const note = document.createElement("p");
      note.className = "fineprint";
      note.textContent = t(typeof Chart === "undefined" ? "Chart.js unavailable. Use the hourly table." : "Forecast data unavailable.");
      panel.append(note);
      return panel;
    }
    const container = document.createElement("div");
    container.className = "marine-chart";
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", t("{title} hourly forecast", { title: t(title) }));
    container.append(canvas);
    panel.append(container);
    marineChartInstances.push(new Chart(canvas, {
      type: "line", data: { labels: rows.map(row => marineHour(row.time)), datasets },
      options: { animation: false, maintainAspectRatio: false,
        interaction: { intersect: false, mode: "index" },
        scales: { y: { title: { display: true, text: unit === "degrees" ? t("degrees") : unit }, ...(unit === "degrees" ? { min: 0, max: 360 } : {}) } } }
    }));
    return panel;
  }));
}

function planningThresholds() {
  if (!$("tripForm").checkValidity()) throw new Error("Check boat length, preferred limits and trip duration.");
  let configuration;
  try {
    configuration = JSON.parse($("thresholds").value);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.error("Invalid threshold JSON:", error);
    throw new Error("Invalid threshold JSON. Check the configuration syntax.");
  }
  const thresholds = MarinePlanning.validateThresholds(configuration);
  for (const [key, id, lower] of [["wind", "maxWind"], ["gust", "maxGust"], ["wave", "maxWave"], ["visibility", "minVisibility", true]]) {
    const limit = $(id).valueAsNumber;
    thresholds[key] = { caution: lower ? Math.max(thresholds[key].caution, limit) : Math.min(thresholds[key].caution, limit),
      unfavourable: limit };
  }
  return MarinePlanning.validateThresholds(thresholds);
}

function renderMarineTimeline(rows, assessments = new Map()) {
  $("marineTimeline").replaceChildren(...rows.map(row => {
    const tr = document.createElement("tr");
    const trip = assessments.get(row.time);
    if (trip && trip.withinLimits && !displayedForecast?.stale) tr.className = "within-limits";
    const cells = [marineHour(row.time), `${marineValue(MarinePlanning.knots(row.wind))} / ${marineValue(MarinePlanning.knots(row.gust))}`,
      marineDirection(row.direction), marineValue(row.wave), marineDirection(row.wave_direction), marineValue(row.wave_period),
      marineValue(row.swell), marineDirection(row.swell_direction), marineValue(row.swell_period),
      marineValue(MarinePlanning.nauticalMiles(row.visibility)), marineValue(row.rain, "", 0), marineValue(row.sea_temperature),
      displayedForecast?.stale ? t("Cached forecast — reassessment pending") : trip ? trip.withinLimits
        ? t("Within selected limits · {status}", { status: t(trip.status) }) : t(trip.status) : t("Current hour / unavailable")];
    for (const content of cells) {
      const cell = document.createElement("td");
      cell.textContent = content;
      tr.append(cell);
    }
    return tr;
  }));
}

function recalculatePlanning() {
  const weather = displayedForecast?.weather || [];
  const marine = displayedForecast?.marine || [];
  const rows = MarinePlanning.timeline(weather, marine, new Date());
  try {
    const thresholds = planningThresholds();
    const duration = $("tripDuration").valueAsNumber;
    renderBestBoatingWindow(thresholds, duration);
    const selected = MarinePlanning.evaluateTrip(weather, marine, $("tripDeparture").value, duration, thresholds);
    const cached = Boolean(displayedForecast?.stale);
    const factors = [...new Set(selected.assessments.flatMap(item => item.factors.map(factor => `${marineHour(item.time)}: ${CostaI18n.factor(factor)}`)))];
    let status = selected.status;
    if (cached) {
      if (status === "Favourable") status = "Caution";
      factors.unshift(t("Cached forecast displayed. Provider refresh failed; departure highlighting is suspended."));
    }
    $("boatStatus").textContent = t(status);
    $("boatStatus").dataset.status = status;
    $("boatContext").textContent = t("{boat} · {length} m · {departure} — {returnTime} · all {count} overlapping hourly intervals assessed.",
      { boat: t($("boatType").value), length: value($("boatLength").valueAsNumber, "", 1),
        departure: marineHour(selected.departure), returnTime: marineHour(selected.returnTime), count: selected.assessments.length });
    $("boatFactors").replaceChildren(...(factors.length ? factors : [t("Forecast conditions within selected limits. General guidance only.")]).map(factor => {
      const li = document.createElement("li");
      li.textContent = factor;
      return li;
    }));
    $("tripAssessment").textContent = t("Selected full trip: {status}. Return: {time}.", { status: t(status), time: marineHour(selected.returnTime) });
    $("planError").textContent = "";
    const firstDeparture = Math.ceil(Date.now() / MarinePlanning.HOUR) * MarinePlanning.HOUR;
    const trips = Array.from({ length: 24 }, (_, index) => MarinePlanning.evaluateTrip(
      weather, marine, new Date(firstDeparture + index * MarinePlanning.HOUR), duration, thresholds));
    $("departureWindows").replaceChildren(...(cached ? [] : trips.filter(trip => trip.withinLimits)).map(trip => {
      const li = document.createElement("li");
      li.textContent = t("{departure} — {returnTime}: Forecast conditions within selected limits · {status}",
        { departure: marineHour(trip.departure), returnTime: marineHour(trip.returnTime), status: t(trip.status) });
      return li;
    }));
    if (!$("departureWindows").childElementCount) {
      const li = document.createElement("li");
      li.textContent = t(cached ? "Cached data: wait for a successful refresh before evaluating departure windows."
        : "No complete trip window within selected limits, or required data unavailable.");
      $("departureWindows").append(li);
    }
    renderMarineTimeline(rows, new Map(trips.map(trip => [trip.departure, trip])));
  } catch (error) {
    renderBestBoatingWindow(null);
    $("planError").textContent = CostaI18n.error(error.message);
    $("boatStatus").textContent = t("Data unavailable");
    $("boatStatus").dataset.status = "Data unavailable";
    $("boatContext").textContent = t("Trip configuration is invalid.");
    $("boatFactors").replaceChildren();
    $("departureWindows").replaceChildren();
    $("tripAssessment").textContent = "";
    renderMarineTimeline(rows);
  }
}

function renderBestBoatingWindow(thresholds, duration) {
  for (const id of ["bestWindowTime", "bestWindowWave", "bestWindowWind", "bestWindowScore"]) $(id).textContent = "—";
  const place = places.find(place => place.id === $("location").value);
  $("bestWindowContext").textContent = place ? t("{location} · {duration} h · Europe/Madrid",
    { location: placeName(place), duration: value($("tripDuration").valueAsNumber, "", 1) }) : t("SELECTED LOCATION");
  const message = !thresholds ? "Trip configuration is invalid." : !displayedForecast ? "Forecast data unavailable."
    : displayedForecast.stale ? "Cached data: wait for a successful refresh before evaluating departure windows." : null;
  if (message) {
    $("bestWindowNotice").textContent = t(message);
    return;
  }
  const best = MarinePlanning.bestBoatingWindow(displayedForecast.weather, displayedForecast.marine, new Date(), duration,
    { wind: thresholds.wind.unfavourable, wave: thresholds.wave.unfavourable });
  if (best.status !== "available") {
    $("bestWindowNotice").textContent = t(best.status === "unavailable"
      ? "Wind or wave data is missing. A complete boating window cannot be ranked."
      : "No remaining full-trip window today within your wind and wave limits.");
    return;
  }
  $("bestWindowTime").textContent = `${hourLabel(new Date(best.departure))} – ${hourLabel(new Date(best.returnTime))}`;
  $("bestWindowWave").textContent = value(best.wave, " m", 2);
  $("bestWindowWind").textContent = value(best.wind, " kn", 1);
  $("bestWindowScore").textContent = `${value(best.score)}/100`;
  $("bestWindowNotice").textContent = t("Highest-scoring complete forecast window within your wind and wave limits.")
    + (best.incomplete ? ` ${t("Some forecast hours are unavailable; only complete windows are ranked.")}` : "");
}

function renderMarineDashboard() {
  const weather = displayedForecast?.weather || [];
  const marine = displayedForecast?.marine || [];
  const now = new Date();
  renderMarineOverview(weather, marine, now);
  const rows = MarinePlanning.timeline(weather, marine, now);
  renderMarineCards(rows[0], displayedForecast?.updated);
  $("marineTime").textContent = t("{hour} · model forecast", { hour: marineHour(rows[0].time) });
  renderMarineCharts(rows);
  const selected = $("tripDeparture").value;
  const first = Math.ceil(now.getTime() / MarinePlanning.HOUR) * MarinePlanning.HOUR;
  $("tripDeparture").replaceChildren(...Array.from({ length: 24 }, (_, index) => {
    const time = new Date(first + index * MarinePlanning.HOUR).toISOString();
    return new Option(marineHour(time), time);
  }));
  if (Array.from($("tripDeparture").options).some(option => option.value === selected)) $("tripDeparture").value = selected;
  recalculatePlanning();
}

function renderDaily(rows, marine, now) {
  const days = new Map();
  const [year, month, day] = dateKey(now).split("-").map(Number);
  for (let i = 0; i < 7; i++) {
    const date = new Date(Date.UTC(year, month - 1, day + i, 12));
    days.set(dateKey(date), { date, temperatures: [], winds: [], waves: [] });
  }
  for (const row of rows) {
    const day = days.get(dateKey(new Date(row.time)));
    if (!day) continue;
    if (Number.isFinite(row.temperature)) day.temperatures.push(row.temperature);
    if (Number.isFinite(row.wind)) day.winds.push(row.wind);
  }
  for (const row of marine) {
    const time = new Date(row.time);
    const day = days.get(dateKey(time));
    if (!day || time.getTime() < now.getTime() - MarinePlanning.HOUR) continue;
    if (Number.isFinite(row.wave)) day.waves.push(row.wave);
  }
  $("daily").replaceChildren(...Array.from(days.values(), (day, index) => {
    const card = document.createElement("article");
    card.className = "day";
    const title = document.createElement("b");
    title.textContent = index === 0 ? t("Today") : new Intl.DateTimeFormat(CostaI18n.locale, { timeZone: madrid, weekday: "short", day: "numeric" }).format(day.date);
    const icon = document.createElement("span");
    icon.className = "day-icon";
    icon.textContent = "◌";
    const temp = document.createElement("strong");
    temp.textContent = day.temperatures.length ? `${Math.round(Math.max(...day.temperatures))}° / ${Math.round(Math.min(...day.temperatures))}°` : "—";
    const wind = document.createElement("small");
    wind.textContent = day.winds.length ? t("Wind up to {value} km/h", { value: value(Math.max(...day.winds)) }) : t("No data available");
    const wave = document.createElement("small");
    wave.className = "day-wave";
    wave.textContent = day.waves.length ? t("Waves up to {value} m", { value: value(Math.max(...day.waves), "", 1) }) : t("Wave height: no data");
    card.append(title, icon, temp, wind, wave);
    return card;
  }));
}

function renderChart(rows, now) {
  if (currentChart) { currentChart.destroy(); currentChart = null; }
  const future = rows.filter(row => {
    const time = new Date(row.time).getTime();
    return time >= now.getTime() - 3600000 && time <= now.getTime() + 24 * 3600000;
  });
  const empty = $("chartEmpty");
  if (!future.length || typeof Chart === "undefined") {
    empty.style.display = "flex";
    empty.textContent = t(future.length ? "Chart.js unavailable. Use the hourly table." : "No chart data.");
    return;
  }
  empty.style.display = "none";
  currentChart = new Chart($("chart"), {
    type: "line",
    data: {
      labels: future.map(row => hourLabel(new Date(row.time))),
      datasets: [
        { label: `${t("Temperature")} °C`, data: future.map(row => row.temperature), borderColor: "#e59868", backgroundColor: "rgba(229,152,104,.09)", yAxisID: "temp", tension: .3, fill: true, pointRadius: 2 },
        { label: `${t("Wind")} km/h`, data: future.map(row => row.wind), borderColor: "#15988b", yAxisID: "wind", tension: .3, pointRadius: 2 }
      ]
    },
    options: { maintainAspectRatio: false, interaction: { intersect: false, mode: "index" }, scales: {
      temp: { position: "left", title: { display: true, text: "°C" }, grid: { color: "rgba(130,150,150,.12)" } },
      wind: { position: "right", title: { display: true, text: "km/h" }, grid: { drawOnChartArea: false } }
    } }
  });
}

function clearData() {
  displayedForecast = null;
  displayedSelection = null;
  setMetrics();
  renderMarine([], [], new Date());
  renderDaily([], [], new Date());
  renderChart([], new Date());
  $("status").textContent = t("No data");
  $("updated").textContent = t("Data not updated");
  $("dataProvenance").textContent = t("Structured data unavailable.");
  displayedUpdate = null;
  renderMarineDashboard();
}

function placeName(place) {
  return place.id === "benalmadena" ? t("Benalmádena Marina") : place.name;
}

function updateLocation() {
  const place = places.find(item => item.id === $("location").value);
  if (!place) {
    $("coordinates").textContent = t("Costa del Sol, Spain");
    return;
  }
  $("place").textContent = placeName(place);
  $("coordinates").textContent = `${value(place.lat, "", 2)}° ${t("N")}, ${value(Math.abs(place.lon), "", 2)}° ${t("W")} · Costa del Sol`;
  $("windyLink").href = `https://www.windy.com/?${place.lat},${place.lon},9`;
  const params = new URLSearchParams({ lat: place.lat, lon: place.lon, detailLat: place.lat, detailLon: place.lon,
    zoom: 9, level: "surface", overlay: $("layer").value, product: "ecmwf", marker: "true", detail: "true" });
  $("map").src = `https://embed.windy.com/embed2.html?${params}`;
}

function renderProvenance(result) {
  const source = result.source === "openmeteo" ? "Open-Meteo" : result.source;
  const minutes = Math.floor(Math.max(0, Date.now() - new Date(result.fetched_at).getTime()) / 60000);
  $("dataProvenance").textContent = t("Source: {source} · Retrieved: {time} · Cache age: {minutes} min · {state} · Provider model-run timestamp: {generated}",
    { source, time: formatTimestamp(result.fetched_at), minutes,
      state: t(result.stale ? "Warning: primary unavailable / fallback data" : "Forecast data"),
      generated: result.forecast_generated_at ? formatTimestamp(result.forecast_generated_at) : t("unavailable") });
}

function renderForecastNotice(result) {
  const source = result.source === "openmeteo" ? "Open-Meteo" : result.source;
  const notes = [t("{source} model forecast. This dataset does not provide a UV index.", { source }),
    ...result.warnings.map(warning => CostaI18n.error(warning))];
  if (result.attribution) notes.push(result.attribution);
  if (result.unavailable?.length) notes.push(t("Unavailable model variables: {variables}.", { variables: result.unavailable.join(", ") }));
  if (result.stale) notes.unshift(`${t(result.source === "openmeteo"
    ? "Source unavailable — last saved forecast displayed." : "Supplementary forecast, not live observations.")} ${result.error ? CostaI18n.error(result.error) : ""}`);
  showNotice(notes.join(" "), result.stale || result.warnings.length > 0);
}

async function load() {
  const id = ++requestId;
  if (controller) controller.abort();
  controller = new AbortController();
  const location = $("location").value;
  const source = "openmeteo";
  const selection = `${source}/${location}`;
  if (displayedSelection !== selection) clearData();
  showNotice(t("Loading forecast..."));
  try {
    const params = new URLSearchParams({ location, source });
    const response = await apiFetch(`/api/forecast?${params}`, { signal: controller.signal });
    const result = await response.json();
    if (id !== requestId) return;
    if (!response.ok) throw new Error(result.error || "Unable to retrieve the forecast.");
    const now = new Date();
    if (now.getTime() - new Date(result.updated).getTime() >= 24 * 3600000) {
      throw new Error("Forecast older than 24 hours. Data is not displayed.");
    }
    const weather = result.data.weather;
    const marine = result.data.marine;
    setMetrics(nearest(weather, now) || {}, nearest(marine, now) || {});
    renderMarine(weather, marine, now);
    renderDaily(weather, marine, now);
    renderChart(weather, now);
    displayedUpdate = result.updated;
    displayedSelection = selection;
    displayedForecast = { ...result.data, updated: result.updated, stale: result.stale, source: result.source,
      fetched_at: result.fetched_at, forecast_generated_at: result.forecast_generated_at, error: result.error };
    lastLoadError = null;
    renderMarineDashboard();
    $("status").textContent = t(result.stale || result.data.warnings.length || !marine.length ? "Error" : "Online");
    $("updated").textContent = t("Last Updated: {time} (Madrid time)", { time: formatTimestamp(result.updated) });
    renderProvenance(result);
    renderForecastNotice(displayedForecast);
  } catch (error) {
    if (error.name !== "AbortError" && id === requestId) {
      lastLoadError = error.message;
      if (displayedForecast && Date.now() - new Date(displayedForecast.updated).getTime() < 24 * 3600000) {
        displayedForecast.stale = true;
        displayedForecast.error = error.message;
        renderProvenance(displayedForecast);
        renderMarineOverview(displayedForecast.weather, displayedForecast.marine, new Date());
        recalculatePlanning();
      } else {
        clearData();
        if (!lastLoadError) showNotice(t("Connecting to the data source..."));
      }
      $("status").textContent = t("Error");
      showNotice(`${displayedForecast ? t("Cached forecast displayed.") + " " : ""}${CostaI18n.error(error.message)}`, true);
    }
  }
}

function renderUpdateReport(result) {
  $("refresh").disabled = startingUpdate || updatingAll;
  $("updateState").textContent = t(lastStatusError ? "Error" : startingUpdate || updatingAll ? "Updating" : result.status);
  $("lastSuccess").textContent = t("Last Updated (successful Open-Meteo weather and marine retrieval): {time}", { time: formatTimestamp(result.last_success) });
  $("schedulerState").textContent = result.refresh_mode === "browser"
    ? t("Free web edition: refreshes while open. No guaranteed 06:00 background update.")
    : result.scheduler_active
    ? t("Scheduler active · next update: {time} · Europe/Madrid · retries every 5 min.", { time: formatTimestamp(result.next_update) })
    : t("Error: refresh scheduler is not running.");
  if (lastStatusError) $("schedulerState").textContent = CostaI18n.error(lastStatusError);
  $("sourceUpdates").replaceChildren(...result.entries.map(entry => {
    const item = document.createElement("li");
    const place = places.find(place => place.id === entry.location);
    item.textContent = t("{source} · {place}: {status} · Last Updated: {time}", {
      source: entry.source, place: place ? placeName(place) : entry.location,
      status: entry.error ? CostaI18n.error(entry.error) : t("Online"), time: formatTimestamp(entry.last_success) });
    if (entry.data_source !== entry.source) item.textContent += ` · ${t("Supplementary data: {source}", { source: entry.data_source })}`;
    return item;
  }));
}

async function checkUpdates() {
  if (checkingUpdates) return;
  checkingUpdates = true;
  try {
    const response = await apiFetch("/api/update-status", { cache: "no-store" });
    if (!response.ok) throw new Error("Unable to check update status.");
    const result = await response.json();
    lastUpdateReport = result;
    lastStatusError = null;
    const wasUpdating = updatingAll;
    updatingAll = result.status === "Updating";
    renderUpdateReport(result);
    const selected = result.entries.find(entry => entry.source === "openmeteo" && entry.location === $("location").value);
    const revision = selected ? `${selected.source}/${selected.location}/${selected.data_updated}` : null;
    if (selected?.error && displayedForecast && !displayedForecast.stale) {
      displayedForecast.stale = true;
      displayedForecast.error = selected.error;
      renderProvenance(displayedForecast);
      renderMarineOverview(displayedForecast.weather, displayedForecast.marine, new Date());
      $("status").textContent = t("Error");
      showNotice(`${t("Cached forecast displayed.")} ${CostaI18n.error(selected.error)}`, true);
      recalculatePlanning();
    }
    if ((selected && selected.data_updated && selected.data_updated !== displayedUpdate && revision !== lastCheckedData)
        || (wasUpdating && !updatingAll)
        || (displayedUpdate && Date.now() - new Date(displayedUpdate).getTime() >= 24 * 3600000)) {
      lastCheckedData = revision;
      await load();
    }
  } catch (error) {
    lastStatusError = error.message;
    $("updateState").textContent = t("Error");
    $("schedulerState").textContent = CostaI18n.error(error.message);
  } finally {
    checkingUpdates = false;
  }
}

let lastCheckedData = null;

async function updateNow() {
  if (startingUpdate || updatingAll) return;
  startingUpdate = true;
  lastStatusError = null;
  $("refresh").disabled = true;
  $("updateState").textContent = t("Updating");
  try {
    const response = await apiFetch("/api/update", { method: "POST" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to start the update.");
    startingUpdate = false;
    updatingAll = true;
    await checkUpdates();
  } catch (error) {
    $("refresh").disabled = false;
    lastLoadError = error.message;
    lastStatusError = error.message;
    $("updateState").textContent = t("Error");
    showNotice(CostaI18n.error(error.message), true);
  } finally {
    startingUpdate = false;
  }
}

function updateClock() {
  $("clock").textContent = new Intl.DateTimeFormat(CostaI18n.locale, {
    timeZone: madrid, dateStyle: "full", timeStyle: "short"
  }).format(new Date());
}

function renderSourceChoices() {
  if (!configuredSources.length) return;
  const selected = $("source").value;
  $("source").replaceChildren(...configuredSources.map(source => new Option(
    source.id === "openmeteo" ? t("Open-Meteo data") : source.name, source.id)),
    new Option(t("Windy free map"), "windy"), new Option(t("Windguru FREE widget"), "windguru"));
  if (Array.from($("source").options).some(option => option.value === selected)) $("source").value = selected;
}

function renderLocations() {
  if (!places.length) return;
  const selected = $("location").value;
  $("location").replaceChildren(...places.map(place => new Option(placeName(place), place.id)));
  if (Array.from($("location").options).some(option => option.value === selected)) $("location").value = selected;
}

function changeLanguage(next) {
  CostaI18n.setLanguage(next);
  localStorage.setItem("costapulse-language", next);
  CostaI18n.apply(document);
  renderSourceChoices();
  renderLocations();
  updateLocation();
  const widget = new URL($("windguruWidget").src);
  widget.searchParams.set("lng", next === "lt" ? "en" : next);
  $("windguruWidget").src = widget.toString();
  updateClock();
  if (displayedForecast) {
    const now = new Date();
    setMetrics(nearest(displayedForecast.weather, now) || {}, nearest(displayedForecast.marine, now) || {});
    renderMarine(displayedForecast.weather, displayedForecast.marine, now);
    renderDaily(displayedForecast.weather, displayedForecast.marine, now);
    renderChart(displayedForecast.weather, now);
    renderMarineDashboard();
    renderProvenance(displayedForecast);
    $("updated").textContent = t("Last Updated: {time} (Madrid time)", { time: formatTimestamp(displayedForecast.updated) });
    $("status").textContent = t(displayedForecast.stale || displayedForecast.warnings.length || !displayedForecast.marine.length ? "Error" : "Online");
    renderForecastNotice(displayedForecast);
  } else clearData();
  if (lastLoadError) showNotice(`${displayedForecast ? t("Cached forecast displayed.") + " " : ""}${CostaI18n.error(lastLoadError)}`, true);
  if (lastUpdateReport) renderUpdateReport(lastUpdateReport);
  else {
    $("updateState").textContent = t(lastStatusError ? "Error" : "Updating");
    $("lastSuccess").textContent = `${t("Last Updated")}: —`;
    $("schedulerState").textContent = lastStatusError ? CostaI18n.error(lastStatusError) : t("Checking scheduler...");
  }
}

async function start() {
  $("thresholds").value = JSON.stringify(MarinePlanning.DEFAULT_THRESHOLDS, null, 2);
  const savedLanguage = localStorage.getItem("costapulse-language");
  const language = CostaI18n.preferredLanguage(savedLanguage);
  $("language").value = language;
  changeLanguage(language);
  $("language").addEventListener("change", () => changeLanguage($("language").value));
  $("tripForm").addEventListener("submit", event => event.preventDefault());
  $("tripForm").addEventListener("input", recalculatePlanning);
  $("tripForm").addEventListener("change", recalculatePlanning);
  $("thresholds").addEventListener("input", recalculatePlanning);
  $("windguruWidget").addEventListener("error", () => {
    $("windguruState").dataset.i18n = "Windguru FREE widget unavailable. Use the official link below. Open-Meteo updates work independently.";
    $("windguruState").textContent = t($("windguruState").dataset.i18n);
  });
  $("map").addEventListener("error", () => {
    $("windyState").dataset.i18n = "Windy map unavailable. Use the official link below. Open-Meteo cards, charts and updates work independently.";
    $("windyState").textContent = t($("windyState").dataset.i18n);
  });
  const savedTheme = localStorage.getItem("weather-theme");
  document.documentElement.dataset.bsTheme = savedTheme === "light" ? "light" : "dark";
  $("theme").addEventListener("click", () => {
    const next = document.documentElement.dataset.bsTheme === "dark" ? "light" : "dark";
    document.documentElement.dataset.bsTheme = next;
    localStorage.setItem("weather-theme", next);
  });
  updateClock();
  setInterval(() => { updateClock(); if (displayedForecast) recalculatePlanning(); }, 60000);
  try {
    const [response, sourcesResponse] = await Promise.all([apiFetch("/api/locations"), apiFetch("/api/sources")]);
    if (!response.ok) throw new Error("Unable to retrieve locations.");
    if (!sourcesResponse.ok) throw new Error("Unable to retrieve data sources.");
    configuredSources = await sourcesResponse.json();
    renderSourceChoices();
    places = await response.json();
    renderLocations();
    $("location").value = "marbella";
    $("location").addEventListener("change", () => { updateLocation(); load(); });
    $("source").addEventListener("change", () => {
      const panel = $({ openmeteo: "primaryForecast", windy: "windyPanel", windguru: "windguruPanel" }[$("source").value]);
      if (panel.tagName === "DETAILS") panel.open = true;
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("layer").addEventListener("change", updateLocation);
    $("refresh").addEventListener("click", updateNow);
    updateLocation();
    await load();
    await checkUpdates();
    setInterval(checkUpdates, 2000);
  } catch (error) {
    lastLoadError = error.message;
    $("updateState").textContent = t("Error");
    showNotice(CostaI18n.error(error.message), true);
  }
}
start();
