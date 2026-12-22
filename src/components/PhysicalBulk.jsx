"use client";
// Datos de jugadores: test en grupo, importación desde Excel, evolución y tarjetas.
import { useState, useMemo } from "react";
import { COLORS } from "@/lib/constants";
import { todayStr } from "@/lib/utils";
import { savePhysicalValues } from "@/lib/db";
import {
  metricCatalog, metricValue, metricSeries, latestByPlayer, lowerIsBetter,
  parseNumber, parseDateCell, matchPlayer, matchMetric, splitHeader, isNameHeader, isDateHeader, normText, readSheet,
} from "@/lib/physical";
import Avatar from "./Avatar";

const T = COLORS.text;
const inputStyle = { width: "100%", padding: "9px 10px", borderRadius: 9, background: "#1c2128", border: `1px solid ${COLORS.line}`, color: T, fontSize: 13, outline: "none", boxSizing: "border-box" };
const primary = (enabled) => ({ width: "100%", padding: "12px 0", borderRadius: 11, border: "none", background: enabled ? COLORS.lime : COLORS.panelRaised, color: enabled ? "#14171c" : T, fontWeight: 700, fontSize: 14, cursor: enabled ? "pointer" : "default" });
const chip = (on) => ({ padding: "6px 11px", borderRadius: 8, border: `1px solid ${on ? COLORS.lime : COLORS.line}`, background: on ? COLORS.limeDark : "transparent", color: on ? COLORS.lime : T, fontSize: 12, fontWeight: on ? 700 : 400, cursor: "pointer" });

const fmt = (d) => (d ? d.split("-").reverse().join("/") : "");
const fmtShort = (d) => (d ? `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : "");
const num = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const newId = () => `test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const nameOf = (p) => p.displayName || p.username;
const categoriesOf = (metrics) => [...new Set(metrics.map((m) => m.category))];

function Overlay({ title, onClose, children, footer }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 100, display: "flex", justifyContent: "center", alignItems: "stretch", padding: 8 }}>
      <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, width: "100%", maxWidth: 940, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${COLORS.line}` }}>
          <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 17, color: T }}>{title}</div>
          <button onClick={onClose} aria-label="Cerrar" style={{ background: "none", border: "none", color: T, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 16 }}>{children}</div>
        {footer && <div style={{ padding: "12px 16px", borderTop: `1px solid ${COLORS.line}` }}>{footer}</div>}
      </div>
    </div>
  );
}

async function persist({ team, newDefs, rows, onTeamUpdate, onDataSaved }) {
  // Primero las métricas nuevas, para que los resultados nunca queden sin nombre
  if (newDefs.length) await onTeamUpdate({ ...team, customTestDefs: [...(team.customTestDefs || []), ...newDefs] });
  await savePhysicalValues(team.teamId, rows, (team.customGpsDefs || []).map((d) => d.id));
  await onDataSaved?.();
}

// ─── Hacer test (todos los jugadores a la vez) ───────────────────────────────
export function TestDayModal({ team, allPhysical, onTeamUpdate, onDataSaved, onClose }) {
  const roster = team.roster || [];
  const [date, setDate] = useState(todayStr());
  const [selected, setSelected] = useState([]);
  const [values, setValues] = useState({});
  const [newDefs, setNewDefs] = useState([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: "", unit: "", category: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const catalog = useMemo(() => metricCatalog({ ...team, customTestDefs: [...(team.customTestDefs || []), ...newDefs] }), [team, newDefs]);
  const latest = useMemo(() => latestByPlayer(allPhysical), [allPhysical]);
  const cols = selected.map((k) => catalog.find((m) => m.key === k)).filter(Boolean);

  const cells = roster.flatMap((p) => cols.map((m) => ({ u: p.username, key: m.key, raw: (values[p.username]?.[m.key] || "").trim() }))).filter((c) => c.raw);
  const invalid = cells.filter((c) => parseNumber(c.raw) == null).length;
  const players = new Set(cells.map((c) => c.u)).size;
  const ready = !!date && cells.length > 0 && invalid === 0 && !saving;

  const close = () => { if (!cells.length || window.confirm("Hay resultados sin guardar. ¿Salir?")) onClose(); };

  const addDef = () => {
    if (!draft.name.trim()) return;
    const def = { id: newId(), name: draft.name.trim(), unit: draft.unit.trim(), category: draft.category.trim() || "Tests del equipo" };
    setNewDefs((d) => [...d, def]);
    setSelected((s) => [...s, def.id]);
    setDraft({ name: "", unit: "", category: "" });
    setAdding(false);
  };

  const save = async () => {
    setSaving(true); setError("");
    try {
      const rows = roster.map((p) => ({
        username: p.username, date,
        values: Object.fromEntries(cells.filter((c) => c.u === p.username).map((c) => [c.key, parseNumber(c.raw)])),
      })).filter((r) => Object.keys(r.values).length);
      await persist({ team, newDefs: newDefs.filter((d) => selected.includes(d.id)), rows, onTeamUpdate, onDataSaved });
      onClose();
    } catch (e) { setError(`No se pudo guardar: ${e.message || e}`); setSaving(false); }
  };

  return (
    <Overlay title="📝 Hacer test" onClose={close} footer={
      <>
        {error && <div style={{ color: COLORS.coral, fontSize: 12, marginBottom: 8 }}>{error}</div>}
        {invalid > 0 && <div style={{ color: COLORS.coral, fontSize: 12, marginBottom: 8 }}>Revisa las casillas en rojo: solo se admiten números.</div>}
        <button onClick={save} disabled={!ready} style={primary(ready)}>{saving ? "Guardando..." : `💾 Guardar resultados (${players} jugador${players === 1 ? "" : "es"})`}</button>
      </>
    }>
      <div style={{ maxWidth: 220, marginBottom: 14 }}>
        <div style={{ fontSize: 11, color: T, marginBottom: 5 }}>Fecha del test</div>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...inputStyle, colorScheme: "dark" }} />
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, color: T, marginBottom: 8 }}>¿Qué tests vas a hacer?</div>
      {categoriesOf(catalog).map((cat) => (
        <div key={cat} style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 10, color: T, marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.5 }}>{cat}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {catalog.filter((m) => m.category === cat).map((m) => (
              <button key={m.key} onClick={() => setSelected((s) => s.includes(m.key) ? s.filter((k) => k !== m.key) : [...s, m.key])} style={chip(selected.includes(m.key))}>{m.label}</button>
            ))}
          </div>
        </div>
      ))}
      {!adding ? (
        <button onClick={() => setAdding(true)} style={{ ...chip(false), borderStyle: "dashed", marginBottom: 16 }}>➕ Nuevo test</button>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
          <input autoFocus placeholder="Nombre (ej. Pliegue tricipital)" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={{ ...inputStyle, flex: 2, minWidth: 180 }} />
          <input placeholder="Unidad" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} style={{ ...inputStyle, flex: 1, minWidth: 80 }} />
          <input placeholder="Grupo (ej. Pliegues)" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} style={{ ...inputStyle, flex: 1, minWidth: 130 }} />
          <button onClick={addDef} style={chip(true)}>Añadir</button>
        </div>
      )}

      {cols.length === 0 ? (
        <div style={{ fontSize: 13, color: T, textAlign: "center", padding: "1.5rem 0" }}>Elige uno o varios tests y aparecerán los jugadores para anotar resultados.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", fontSize: 11, color: T, padding: "6px 8px", position: "sticky", left: 0, background: COLORS.panel, zIndex: 1 }}>Jugador</th>
                {cols.map((m) => <th key={m.key} style={{ fontSize: 11, color: T, padding: "6px 6px", minWidth: 96, textAlign: "center" }}>{m.label}{m.unit ? ` (${m.unit})` : ""}</th>)}
              </tr>
            </thead>
            <tbody>
              {roster.map((p) => (
                <tr key={p.username} style={{ borderTop: `1px solid ${COLORS.line}` }}>
                  <td style={{ padding: "6px 8px", position: "sticky", left: 0, background: COLORS.panel, zIndex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Avatar name={nameOf(p)} photoUrl={p.photoUrl} size={28} />
                      <span style={{ fontSize: 12, fontWeight: 600, color: T, maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(p)}</span>
                    </div>
                  </td>
                  {cols.map((m) => {
                    const raw = values[p.username]?.[m.key] || "";
                    const bad = raw.trim() && parseNumber(raw) == null;
                    const prev = metricValue(latest[p.username], m.key);
                    return (
                      <td key={m.key} style={{ padding: 4 }}>
                        <input inputMode="decimal" value={raw} aria-label={`${m.label} de ${nameOf(p)}`}
                          placeholder={prev != null ? `ant. ${prev}` : "—"}
                          onChange={(e) => setValues((v) => ({ ...v, [p.username]: { ...(v[p.username] || {}), [m.key]: e.target.value } }))}
                          style={{ ...inputStyle, textAlign: "center", borderColor: bad ? COLORS.coral : COLORS.line }} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Overlay>
  );
}

// ─── Subir Excel ─────────────────────────────────────────────────────────────
const NEW = "__new__";
const SKIP = "";
const looksSkinfold = (s) => /pliegue|skinfold|tricip|subescap|suprail|supraesp|\(mm\)/i.test(s);

export function ExcelImportModal({ team, onTeamUpdate, onDataSaved, onClose }) {
  const roster = team.roster || [];
  const catalog = useMemo(() => metricCatalog(team), [team]);
  const [sheet, setSheet] = useState(null);
  const [fileName, setFileName] = useState("");
  const [nameCol, setNameCol] = useState(0);
  const [dateCol, setDateCol] = useState(-1);
  const [fixedDate, setFixedDate] = useState(todayStr());
  const [mapping, setMapping] = useState({});
  const [group, setGroup] = useState("Tests importados");
  const [assign, setAssign] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = async (file) => {
    if (!file) return;
    setError("");
    try {
      const data = await readSheet(file);
      if (!data.rows.length) { setError("La hoja no tiene datos. La primera fila deben ser las cabeceras."); return; }
      const nc = Math.max(0, data.headers.findIndex(isNameHeader));
      const dc = data.headers.findIndex(isDateHeader);
      const map = {};
      data.headers.forEach((h, i) => {
        if (i === nc || i === dc) return;
        const hasNumbers = data.rows.some((r) => parseNumber(r[i]) != null);
        map[i] = !h || !hasNumbers ? SKIP : matchMetric(h, catalog) || NEW;
      });
      const names = {};
      data.rows.forEach((r) => { const n = String(r[nc] ?? "").trim(); if (n) names[n] = matchPlayer(n, roster); });
      if (looksSkinfold(file.name) || data.headers.some(looksSkinfold)) setGroup("Pliegues");
      setSheet(data); setFileName(file.name); setNameCol(nc); setDateCol(dc); setMapping(map); setAssign(names);
    } catch (e) { setError(`No se pudo leer el archivo: ${e.message || e}`); }
  };

  const changeNameCol = (i) => {
    setNameCol(i);
    const names = {};
    sheet.rows.forEach((r) => { const n = String(r[i] ?? "").trim(); if (n) names[n] = matchPlayer(n, roster); });
    setAssign(names);
  };

  const downloadTemplate = async () => {
    const mod = await import("xlsx");
    const XLSX = mod.utils ? mod : mod.default;
    const ws = XLSX.utils.aoa_to_sheet([["Nombre", "Fecha", "CMJ (cm)", "VAM (km/h)", "Pliegue tricipital (mm)"], ...roster.map((p) => [nameOf(p), fmt(todayStr()), "", "", ""])]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Tests");
    XLSX.writeFile(wb, `plantilla-tests-${team.name}.xlsx`);
  };

  // Resultado de la importación con las opciones actuales
  const plan = useMemo(() => {
    if (!sheet) return null;
    const cols = Object.entries(mapping).filter(([i, t]) => t !== SKIP && Number(i) !== nameCol && Number(i) !== dateCol).map(([i, t]) => [Number(i), t]);
    const targets = cols.map(([, t]) => t).filter((t) => t !== NEW);
    const repeated = targets.some((t, i) => targets.indexOf(t) !== i);
    const byId = {};
    let badDate = 0, collisions = 0;
    for (const r of sheet.rows) {
      const username = assign[String(r[nameCol] ?? "").trim()];
      if (!username) continue;
      const date = dateCol >= 0 ? parseDateCell(r[dateCol]) : fixedDate;
      if (!date) { badDate++; continue; }
      const vals = {};
      for (const [i, t] of cols) { const v = parseNumber(r[i]); if (v != null) vals[t === NEW ? `new:${i}` : t] = v; }
      if (!Object.keys(vals).length) continue;
      const id = `${username}|${date}`;
      if (byId[id]) collisions++;
      byId[id] = { username, date, values: { ...(byId[id]?.values || {}), ...vals } };
    }
    const rows = Object.values(byId);
    return { cols, rows, badDate, collisions, repeated, count: rows.reduce((s, r) => s + Object.keys(r.values).length, 0) };
  }, [sheet, mapping, nameCol, dateCol, fixedDate, assign]);

  const ready = !!plan && plan.count > 0 && !plan.repeated && !saving;

  const save = async () => {
    setSaving(true); setError("");
    try {
      const newDefs = [];
      const idFor = {};
      for (const [i, t] of plan.cols) {
        if (t !== NEW) continue;
        const { name, unit } = splitHeader(sheet.headers[i]);
        // Si ya existe un test con ese nombre se reutiliza
        const same = (team.customTestDefs || []).find((d) => !d.formula && normText(d.name) === normText(name));
        const def = same || { id: newId(), name, unit, category: group.trim() || "Tests importados" };
        if (!same) newDefs.push(def);
        idFor[`new:${i}`] = def.id;
      }
      const rows = plan.rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [idFor[k] || k, v])) }));
      await persist({ team, newDefs, rows, onTeamUpdate, onDataSaved });
      onClose();
    } catch (e) { setError(`No se pudo guardar: ${e.message || e}`); setSaving(false); }
  };

  const unmatched = Object.values(assign).filter((u) => !u).length;

  return (
    <Overlay title="📥 Subir Excel de tests" onClose={onClose} footer={sheet && (
      <>
        {error && <div style={{ color: COLORS.coral, fontSize: 12, marginBottom: 8 }}>{error}</div>}
        {plan.repeated && <div style={{ color: COLORS.coral, fontSize: 12, marginBottom: 8 }}>Hay dos columnas asignadas al mismo test.</div>}
        <button onClick={save} disabled={!ready} style={primary(ready)}>{saving ? "Guardando..." : `💾 Guardar ${plan.count} resultados (${plan.rows.length} registros)`}</button>
      </>
    )}>
      <div style={{ fontSize: 12, color: T, lineHeight: 1.6, marginBottom: 12 }}>
        Excel o CSV (GPS, plataformas de fuerza, pliegues, otros tests): una columna con el <strong>nombre</strong>, una con la <strong>fecha</strong> y una columna por cada test. Se lee la primera hoja.
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        <label style={{ ...chip(true), display: "inline-block" }}>
          📂 {fileName || "Elegir archivo"}
          <input type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button onClick={downloadTemplate} style={chip(false)}>📄 Descargar plantilla</button>
      </div>
      {!sheet && error && <div style={{ color: COLORS.coral, fontSize: 12 }}>{error}</div>}

      {sheet && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 11, color: T, marginBottom: 5 }}>Columna del nombre</div>
              <select value={nameCol} onChange={(e) => changeNameCol(Number(e.target.value))} style={inputStyle}>
                {sheet.headers.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
              </select>
            </div>
            <div>
              <div style={{ fontSize: 11, color: T, marginBottom: 5 }}>Columna de la fecha</div>
              <select value={dateCol} onChange={(e) => setDateCol(Number(e.target.value))} style={inputStyle}>
                <option value={-1}>No hay: usar una fecha</option>
                {sheet.headers.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
              </select>
            </div>
            {dateCol < 0 && (
              <div>
                <div style={{ fontSize: 11, color: T, marginBottom: 5 }}>Fecha para todo el archivo</div>
                <input type="date" value={fixedDate} onChange={(e) => setFixedDate(e.target.value)} style={{ ...inputStyle, colorScheme: "dark" }} />
              </div>
            )}
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: T, marginBottom: 8 }}>Columnas → tests</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
            {sheet.headers.map((h, i) => (i === nameCol || i === dateCol ? null : (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, fontSize: 12, color: T, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h || `Columna ${i + 1}`}</span>
                <select value={mapping[i] ?? SKIP} onChange={(e) => setMapping((m) => ({ ...m, [i]: e.target.value }))} style={{ ...inputStyle, flex: 1.4 }}>
                  <option value={SKIP}>Ignorar</option>
                  <option value={NEW}>➕ Test nuevo: {splitHeader(h).name}</option>
                  {catalog.map((m) => <option key={m.key} value={m.key}>{m.label}{m.unit ? ` (${m.unit})` : ""}</option>)}
                </select>
              </div>
            )))}
          </div>
          {Object.values(mapping).includes(NEW) && (
            <div style={{ maxWidth: 260, marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: T, marginBottom: 5 }}>Grupo para los tests nuevos</div>
              <input value={group} onChange={(e) => setGroup(e.target.value)} style={inputStyle} />
            </div>
          )}

          <div style={{ fontSize: 12, fontWeight: 700, color: T, margin: "6px 0 8px" }}>
            Jugadores del archivo {unmatched > 0 && <span style={{ color: COLORS.coral }}>· {unmatched} sin asociar (no se guardan)</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {Object.entries(assign).map(([name, u]) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, fontSize: 12, color: T, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u ? "✅" : "⚠️"} {name}</span>
                <select value={u} onChange={(e) => setAssign((a) => ({ ...a, [name]: e.target.value }))} style={{ ...inputStyle, flex: 1.4, borderColor: u ? COLORS.line : COLORS.coral }}>
                  <option value="">— No asociar —</option>
                  {roster.map((p) => <option key={p.username} value={p.username}>{nameOf(p)}</option>)}
                </select>
              </div>
            ))}
          </div>
          {(plan.badDate > 0 || plan.collisions > 0) && (
            <div style={{ fontSize: 12, color: T, marginTop: 12 }}>
              {plan.badDate > 0 && <div>⚠️ {plan.badDate} filas sin fecha válida no se guardan.</div>}
              {plan.collisions > 0 && <div>⚠️ {plan.collisions} filas repiten jugador y fecha: se queda el último valor de cada test (no se suman).</div>}
            </div>
          )}
        </>
      )}
    </Overlay>
  );
}

// ─── Gráfica de una serie ────────────────────────────────────────────────────
function LineChart({ points, unit, width = 600, height = 200, compact = false }) {
  const [hover, setHover] = useState(null);
  const pad = compact ? { l: 4, r: 4, t: 5, b: 5 } : { l: 40, r: 24, t: 22, b: 24 };
  const values = points.map((p) => p.value);
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  min -= span * 0.1; max += span * 0.1;
  const times = points.map((p) => new Date(p.date).getTime());
  const t0 = times[0], t1 = times[times.length - 1];
  const x = (i) => (t1 === t0 ? width / 2 : pad.l + ((times[i] - t0) / (t1 - t0)) * (width - pad.l - pad.r));
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (height - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const last = points.length - 1;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }} role="img"
      aria-label={`Evolución: de ${num(points[0].value)} a ${num(points[last].value)} ${unit}`} onMouseLeave={() => setHover(null)}>
      {!compact && [min + span * 0.1, (min + max) / 2, max - span * 0.1].map((v, i) => (
        <g key={i}>
          <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke={COLORS.line} strokeWidth={1} />
          <text x={pad.l - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill={T}>{num(v)}</text>
        </g>
      ))}
      <path d={path} fill="none" stroke={COLORS.lime} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (compact && i !== last ? null : (
        <circle key={i} cx={x(i)} cy={y(p.value)} r={compact ? 3.5 : 4} fill={COLORS.lime} stroke={COLORS.panelRaised} strokeWidth={2} />
      )))}
      {!compact && (
        <>
          <text x={pad.l} y={height - 6} fontSize={10} fill={T}>{fmtShort(points[0].date)}</text>
          {last > 0 && <text x={width - pad.r} y={height - 6} textAnchor="end" fontSize={10} fill={T}>{fmtShort(points[last].date)}</text>}
          {points.map((p, i) => (
            <circle key={`hit-${i}`} cx={x(i)} cy={y(p.value)} r={14} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
          {(() => {
            const i = hover ?? last;
            const anchor = x(i) > width * 0.75 ? "end" : x(i) < width * 0.25 ? "start" : "middle";
            return <text x={x(i)} y={Math.max(12, y(points[i].value) - 10)} textAnchor={anchor} fontSize={12} fontWeight="700" fill={T} style={{ pointerEvents: "none" }}>{num(points[i].value)} {unit}{hover != null ? ` · ${fmtShort(points[i].date)}` : ""}</text>;
          })()}
        </>
      )}
    </svg>
  );
}

function Delta({ from, to, lower, unit }) {
  const diff = Math.round((to - from) * 100) / 100;
  if (!diff) return <span style={{ fontSize: 11, color: T }}>= igual</span>;
  const good = lower ? diff < 0 : diff > 0;
  return (
    <span style={{ fontSize: 11, color: T, whiteSpace: "nowrap" }}>
      <span style={{ color: good ? COLORS.lime : COLORS.coral, fontWeight: 700 }}>{diff > 0 ? "▲" : "▼"}</span> {diff > 0 ? "+" : ""}{diff}{unit ? ` ${unit}` : ""}
    </span>
  );
}

// ─── Evolución del equipo ────────────────────────────────────────────────────
export function ProgressView({ team, allPhysical }) {
  const roster = team.roster || [];
  const metrics = useMemo(() => metricCatalog(team).filter((m) => roster.some((p) => metricSeries(allPhysical, p.username, m.key).length)), [team, allPhysical, roster]);
  const [key, setKey] = useState("");
  const [openUser, setOpenUser] = useState("");
  const metric = metrics.find((m) => m.key === key) || metrics[0];

  if (!metric) return <div style={{ color: T, fontSize: 14, textAlign: "center", padding: "2rem 0" }}>Todavía no hay resultados. Usa “Hacer test” o “Subir Excel” en Datos físicos.</div>;

  const lower = lowerIsBetter(metric);
  const list = roster.map((p) => ({ p, s: metricSeries(allPhysical, p.username, metric.key) })).filter((r) => r.s.length)
    .sort((a, b) => (lower ? 1 : -1) * (a.s[a.s.length - 1].value - b.s[b.s.length - 1].value));
  const open = list.find((r) => r.p.username === openUser);
  const avg = list.reduce((s, r) => s + r.s[r.s.length - 1].value, 0) / list.length;

  return (
    <div>
      <select value={metric.key} onChange={(e) => setKey(e.target.value)} aria-label="Test" style={{ ...inputStyle, marginBottom: 10 }}>
        {categoriesOf(metrics).map((cat) => (
          <optgroup key={cat} label={cat}>
            {metrics.filter((m) => m.category === cat).map((m) => <option key={m.key} value={m.key}>{m.label}{m.unit ? ` (${m.unit})` : ""}</option>)}
          </optgroup>
        ))}
      </select>
      <div style={{ fontSize: 12, color: T, marginBottom: 12 }}>Media del equipo (último resultado): <strong>{num(avg)} {metric.unit}</strong> · {list.length} jugadores · ordenados {lower ? "de menor a mayor" : "de mayor a menor"}</div>

      {open && (
        <div style={{ background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: T }}>{nameOf(open.p)} · {metric.label}</div>
            <button onClick={() => setOpenUser("")} aria-label="Cerrar" style={{ background: "none", border: "none", color: T, cursor: "pointer", fontSize: 16 }}>✕</button>
          </div>
          <LineChart key={open.p.username + metric.key} points={open.s} unit={metric.unit} />
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 10, fontSize: 12, color: T }}>
            <tbody>
              {[...open.s].reverse().map((pt, i, arr) => (
                <tr key={pt.date} style={{ borderTop: `1px solid ${COLORS.line}` }}>
                  <td style={{ padding: "5px 4px" }}>{fmt(pt.date)}</td>
                  <td style={{ padding: "5px 4px", fontWeight: 700 }}>{num(pt.value)} {metric.unit}</td>
                  <td style={{ padding: "5px 4px", textAlign: "right" }}>{arr[i + 1] && <Delta from={arr[i + 1].value} to={pt.value} lower={lower} unit={metric.unit} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
        {list.map(({ p, s }) => {
          const last = s[s.length - 1];
          return (
            <button key={p.username} onClick={() => setOpenUser(p.username)} style={{ background: COLORS.panel, border: `1px solid ${openUser === p.username ? COLORS.lime : COLORS.line}`, borderRadius: 14, padding: 12, textAlign: "left", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <Avatar name={nameOf(p)} photoUrl={p.photoUrl} size={28} />
                <span style={{ fontSize: 12, fontWeight: 700, color: T, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(p)}</span>
              </div>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 22, fontWeight: 700, color: T }}>{num(last.value)} <span style={{ fontSize: 12 }}>{metric.unit}</span></div>
              <div style={{ minHeight: 16 }}>{s.length > 1 ? <Delta from={s[s.length - 2].value} to={last.value} lower={lower} unit={metric.unit} /> : <span style={{ fontSize: 11, color: T }}>Un registro</span>}</div>
              <div style={{ marginTop: 6, height: 40 }}>{s.length > 1 && <LineChart points={s} unit={metric.unit} width={160} height={40} compact />}</div>
              <div style={{ fontSize: 10, color: T, marginTop: 4 }}>{fmt(last.date)}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Tarjetas de jugadores ───────────────────────────────────────────────────
export function RosterCards({ team, allPhysical, onSelect }) {
  const roster = team.roster || [];
  const injured = team.injuredPlayers || [];
  const catalog = useMemo(() => metricCatalog(team), [team]);
  const latest = useMemo(() => latestByPlayer(allPhysical), [allPhysical]);
  // Se destacan las métricas con más jugadores evaluados
  const featured = useMemo(() => catalog
    .map((m) => ({ m, n: Object.values(latest).filter((e) => metricValue(e, m.key) != null).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.m), [catalog, latest]);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(155px, 1fr))", gap: 10 }}>
      {roster.map((p) => {
        const entry = latest[p.username];
        const hurt = injured.includes(p.username);
        return (
          <button key={p.username} onClick={() => onSelect(p)} style={{ background: COLORS.panel, border: `1px solid ${hurt ? COLORS.coral : COLORS.line}`, borderRadius: 14, padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 6, textAlign: "center" }}>
            <Avatar name={nameOf(p)} photoUrl={p.photoUrl} size={60} isInjured={hurt} />
            <div style={{ fontWeight: 700, fontSize: 13, color: T, lineHeight: 1.2 }}>{nameOf(p)}</div>
            <div style={{ fontSize: 11, color: T }}>{team.isTrainingGroup ? ((team.playerSpecificTests || {})[p.username] || "Sin modalidad") : (p.position || "Sin posición")}</div>
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }}>
              {featured.map((m) => {
                const s = metricSeries(allPhysical, p.username, m.key);
                if (!s.length) return null;
                return (
                  <div key={m.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, background: COLORS.panelRaised, borderRadius: 7, padding: "4px 7px" }}>
                    <span style={{ fontSize: 10, color: T, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label.replace(" (80% 1RM)", "")}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: T, whiteSpace: "nowrap" }}>
                      {num(s[s.length - 1].value)}{m.unit ? ` ${m.unit}` : ""}
                      {s.length > 1 && s[s.length - 1].value !== s[s.length - 2].value && (
                        <span style={{ marginLeft: 3, color: (lowerIsBetter(m) ? s[s.length - 1].value < s[s.length - 2].value : s[s.length - 1].value > s[s.length - 2].value) ? COLORS.lime : COLORS.coral }}>{s[s.length - 1].value > s[s.length - 2].value ? "▲" : "▼"}</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: 10, color: T, marginTop: "auto" }}>{entry ? `Último dato: ${fmt(entry.date)}` : "Sin datos todavía"}</div>
          </button>
        );
      })}
    </div>
  );
}
