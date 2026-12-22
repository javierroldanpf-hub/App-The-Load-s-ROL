// Catálogo de métricas físicas, valores "actuales" por jugador y lectura de Excel.
import { RM_EXERCISES, PERFORMANCE_METRICS, EXTERNAL_LOAD_METRICS } from "./constants";

export const COD_METRICS = [
  { key: "cod505Right", label: "COD 5-0-5 Dcha.", unit: "s" },
  { key: "cod505Left", label: "COD 5-0-5 Izq.", unit: "s" },
];

export const BUILT_IN_METRICS = [
  ...RM_EXERCISES.map((e) => ({ key: e.key, label: `${e.label} (80% 1RM)`, unit: "kg", category: "Fuerza" })),
  ...[...PERFORMANCE_METRICS, ...COD_METRICS].map((m) => ({ ...m, category: "Rendimiento" })),
  ...EXTERNAL_LOAD_METRICS.map((m) => ({ ...m, category: "Carga externa" })),
];

export const BUILT_IN_KEYS = BUILT_IN_METRICS.map((m) => m.key);

/** Todas las métricas introducibles del equipo (sin las calculadas con fórmula). */
export function metricCatalog(team) {
  return [
    ...BUILT_IN_METRICS,
    ...(team?.customTestDefs || []).filter((d) => !d.formula).map((d) => ({ key: d.id, label: d.name, unit: d.unit || "", category: d.category || "Tests del equipo" })),
    ...(team?.customGpsDefs || []).map((d) => ({ key: d.id, label: d.name, unit: d.unit || "", category: "Carga externa" })),
  ];
}

export function metricValue(entry, key) {
  return entry?.customTestValues?.[key] ?? entry?.customGpsValues?.[key] ?? entry?.[key] ?? null;
}

/** Último valor conocido de cada métrica (un test suelto no borra lo anterior). */
export function mergeLatest(entries) {
  if (!entries?.length) return null;
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const out = { ...sorted[0], customTestValues: {}, customGpsValues: {} };
  for (const e of sorted) {
    out.date = e.date;
    for (const k of BUILT_IN_KEYS) if (e[k] != null) out[k] = e[k];
    for (const field of ["customTestValues", "customGpsValues"]) {
      for (const [k, v] of Object.entries(e[field] || {})) if (v != null && v !== "") out[field][k] = v;
    }
  }
  return out;
}

export function latestByPlayer(entries) {
  const byUser = {};
  for (const e of entries || []) (byUser[e.username] ||= []).push(e);
  return Object.fromEntries(Object.entries(byUser).map(([u, list]) => [u, mergeLatest(list)]));
}

/** Serie [{date, value}] de una métrica, de la más antigua a la más reciente. */
export function metricSeries(entries, username, key) {
  return (entries || [])
    .filter((e) => e.username === username)
    .map((e) => ({ date: e.date, value: Number(metricValue(e, key)) , raw: metricValue(e, key) }))
    .filter((p) => p.raw != null && p.raw !== "" && Number.isFinite(p.value))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** En tiempos y pliegues bajar es mejorar. */
export function lowerIsBetter(metric) {
  return metric?.unit === "s" || metric?.unit === "mm" || /pliegue|skinfold/i.test(`${metric?.category} ${metric?.label}`);
}

export function parseNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else s = s.replace(",", ".");
  const m = s.match(/^(-?\d+(?:\.\d+)?)[a-zA-Z%/]*$/);
  return m ? Number(m[1]) : null;
}

const pad = (n) => String(n).padStart(2, "0");
const isoIfValid = (y, m, d) => {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** Fecha de una celda: número de Excel, dd/mm/aaaa o aaaa-mm-dd. */
export function parseDateCell(v) {
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null;
    const d = new Date(Math.round((Math.floor(v) - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return isoIfValid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/);
  if (m) return isoIfValid(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}

export const normText = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Devuelve el username que corresponde a un nombre del Excel, o "" si no está claro. */
export function matchPlayer(name, roster) {
  const n = normText(name);
  if (!n) return "";
  const tokens = n.split(" ");
  const cands = roster.map((p) => ({ u: p.username, names: [normText(p.displayName), normText(p.username)].filter(Boolean) }));
  const unique = (test) => {
    const hits = cands.filter((c) => c.names.some(test));
    return hits.length === 1 ? hits[0].u : "";
  };
  return (
    unique((x) => x === n) ||
    unique((x) => x.split(" ").sort().join(" ") === [...tokens].sort().join(" ")) ||
    unique((x) => {
      const xt = x.split(" ");
      const [small, big] = xt.length < tokens.length ? [xt, tokens] : [tokens, xt];
      return small.length >= 2 && small.every((t) => big.includes(t));
    })
  );
}

const ALIASES = {
  sentadilla: ["sentadilla", "squat"],
  cargada: ["cargada", "clean"],
  pressBanca: ["press banca", "press de banca", "bench press"],
  hipThrust: ["hip thrust"],
  cmj: ["cmj", "altura del cmj", "altura cmj"],
  vam: ["vam"], vift: ["vift", "ift"],
  vmax: ["vmax", "v max", "velocidad maxima", "vel max"],
  acc10: ["acc 10m", "acc 10", "10m", "tiempo de acc 10m"],
  acc30: ["acc 30m", "acc 30", "30m", "tiempo de acc 30m"],
  totalDistance: ["distancia total", "total distance", "dt"],
  hsr: ["hsr", "high speed running"],
  sprintDistance: ["distancia sprint", "sprint distance"],
  accelerations: ["aceleraciones", "n de aceleraciones", "accelerations"],
  decelerations: ["deceleraciones", "n de deceleraciones", "decelerations"],
  sprints: ["sprints", "n de sprints"],
  hmld: ["hmld", "high metabolic load distance"],
};

/** "Peso (kg)" → { name: "Peso", unit: "kg" } */
export function splitHeader(header) {
  const m = String(header || "").trim().match(/^(.*?)\s*[([]([^)\]]{1,12})[)\]]\s*$/);
  return m && m[1] ? { name: m[1].trim(), unit: m[2].trim() } : { name: String(header || "").trim(), unit: "" };
}

/** Métrica existente que corresponde a una cabecera (solo coincidencias exactas). */
export function matchMetric(header, catalog) {
  const full = normText(header);
  const base = normText(splitHeader(header).name);
  const byName = catalog.find((m) => !BUILT_IN_KEYS.includes(m.key) && [full, base].includes(normText(m.label)));
  if (byName) return byName.key;
  const hit = Object.entries(ALIASES).find(([, list]) => list.includes(base) || list.includes(full));
  return hit ? hit[0] : "";
}

export const isNameHeader = (h) => /^(nombre( y apellidos)?|jugador(a)?|atleta|deportista|name|player( name)?)$/.test(normText(h));
export const isDateHeader = (h) => /^(fecha|date|dia)( .*)?$/.test(normText(h));

/** Primera hoja de un .xlsx/.xls/.csv → { headers, rows } */
export async function readSheet(file) {
  const mod = await import("xlsx");
  const XLSX = mod.read ? mod : mod.default;
  const isCsv = /\.(csv|txt)$/i.test(file.name);
  const wb = isCsv
    ? XLSX.read(await file.text(), { type: "string", raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: "array" });
  const all = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true });
  const filled = all.filter((r) => r.some((c) => String(c).trim() !== ""));
  if (filled.length < 2) return { headers: [], rows: [] };
  const headerIdx = Math.max(0, filled.findIndex((r) => r.some(isNameHeader)));
  return { headers: filled[headerIdx].map((h) => String(h).trim()), rows: filled.slice(headerIdx + 1) };
}
