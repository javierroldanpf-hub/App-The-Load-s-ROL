"use client";
import { useState, useCallback, useEffect } from "react";
import { COLORS, LATERALITY_OPTIONS } from "@/lib/constants";
import { pitchProfile } from "@/lib/pitchPositions";
import { savePlayerProfile, loadPlayerWellness, loadPlayerRpe } from "@/lib/db";
import { todayStr, addDays, weightedWellnessScore, acwr, sessionLoad } from "@/lib/utils";
import { BUILT_IN_METRICS, metricSeries } from "@/lib/physical";
import Avatar from "./Avatar";

const T = COLORS.text;

// ─── Status helpers ───────────────────────────────────────────────────────────
function playerStatus(pl, injuredPlayers) {
  const injured = injuredPlayers.includes(pl.username);
  const lowWellness = typeof pl.wellnessToday === "number" && pl.wellnessToday <= 2;
  const hasUnread = !!pl.hasUnread;
  return { injured, lowWellness, hasUnread, available: !injured };
}

// ─── Foto cuadrada del jugador (campo) ───────────────────────────────────────
function FieldPhoto({ player, size, status }) {
  const initials = (player.displayName || player.username || "?")
    .split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const border = status.injured ? "#ef4444" : status.available ? "#4ade80" : "rgba(255,255,255,0.4)";
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: 8, border: `2px solid ${border}`, overflow: "hidden", background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {player.photoUrl
          ? <img src={player.photoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : <span style={{ fontSize: size * 0.33, fontWeight: 700, color: "#fff", lineHeight: 1 }}>{initials}</span>}
      </div>
      {status.injured   && <span style={{ position: "absolute", bottom: -3, right: -3, fontSize: 10, lineHeight: 1 }}>🩹</span>}
      {status.lowWellness && !status.injured && <span style={{ position: "absolute", bottom: -3, right: -3, fontSize: 10, lineHeight: 1 }}>⚠️</span>}
      {status.hasUnread && <span style={{ position: "absolute", top: -3, right: -3, fontSize: 9, lineHeight: 1 }}>💬</span>}
    </div>
  );
}

// ─── Tarjeta jugador en campo (vertical) ─────────────────────────────────────
function FieldCard({ player, size = 42, status, onClick }) {
  const firstName = (player.displayName || player.username || "").split(" ")[0];
  return (
    <div onClick={onClick} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", width: size + 12 }}>
      <FieldPhoto player={player} size={size} status={status} />
      <span style={{ fontSize: 9, color: "#fff", fontWeight: 700, textShadow: "0 1px 3px rgba(0,0,0,0.9)", whiteSpace: "nowrap", maxWidth: size + 16, overflow: "hidden", textOverflow: "ellipsis", textAlign: "center" }}>{firstName}</span>
    </div>
  );
}

// ─── Barra de puntuación (1-5) ────────────────────────────────────────────────
function ScoreBar({ value, max = 5 }) {
  const pct = Math.round((value / max) * 100);
  const color = value <= 2 ? "#f87171" : value >= 4 ? "#4ade80" : "#fbbf24";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
      <div style={{ flex: 1, height: 5, borderRadius: 3, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", borderRadius: 3, background: color, transition: "width 0.3s" }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 700, color, minWidth: 14, textAlign: "right" }}>{value}</span>
    </div>
  );
}

// ─── Modal detalle jugador ────────────────────────────────────────────────────
function PlayerModal({ player, status, teamId, onClose }) {
  const [wellnessData, setWellnessData] = useState(null);
  const [rpeData, setRpeData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!player || !teamId) return;
    setLoading(true);
    Promise.all([
      loadPlayerWellness(teamId, player.username),
      loadPlayerRpe(teamId, player.username),
    ]).then(([w, r]) => {
      setWellnessData(w.slice(0, 14));
      setRpeData(r.slice(0, 14));
      setLoading(false);
    });
  }, [player, teamId]);

  if (!player) return null;
  const initials = (player.displayName || player.username || "?").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  const latestW = wellnessData?.[0];
  const wAvg = latestW ? ((latestW.sueno + latestW.fatiga + latestW.estres + latestW.dolor + latestW.animo) / 5) : null;
  const latestRpe = rpeData?.[0];
  const load7 = rpeData?.slice(0, 7).reduce((s, r) => s + (r.rpe || 0) * (r.duration || 0), 0) || 0;

  const W_DIMS = [
    { key: "sueno",  label: "Sueño" },
    { key: "fatiga", label: "Fatiga" },
    { key: "estres", label: "Estrés" },
    { key: "dolor",  label: "Dolor" },
    { key: "animo",  label: "Ánimo" },
  ];

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: COLORS.panel, borderRadius: 18, padding: 20, maxWidth: 360, width: "100%", border: `1px solid ${COLORS.line}`, maxHeight: "90vh", overflowY: "auto" }}>

        {/* Cabecera */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
          <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 18, color: T }}>{player.displayName || player.username}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: T, fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" }}>✕</button>
        </div>

        {/* Foto + estado */}
        <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 16 }}>
          <div style={{ width: 68, height: 68, borderRadius: 12, overflow: "hidden", border: `2px solid ${status.injured ? "#ef4444" : "#4ade80"}`, flexShrink: 0, background: "rgba(0,0,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {player.photoUrl
              ? <img src={player.photoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : <span style={{ fontSize: 22, fontWeight: 700, color: T }}>{initials}</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {player.position && <div style={{ fontSize: 12, color: T, opacity: 0.7 }}>{player.position}</div>}
            {player.number && <div style={{ fontSize: 12, fontWeight: 700, color: T }}>#{player.number}</div>}
            {status.available && !status.injured && <div style={{ fontSize: 12, color: "#4ade80" }}>● Disponible</div>}
            {status.injured && <div style={{ fontSize: 12, color: "#ef4444" }}>🩹 Lesionado</div>}
            {status.lowWellness && <div style={{ fontSize: 12, color: "#fbbf24" }}>⚠️ Wellness bajo</div>}
            {status.hasUnread && <div style={{ fontSize: 12, color: "#93c5fd" }}>💬 Aviso sin leer</div>}
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: "center", color: T, opacity: 0.4, fontSize: 12, padding: "16px 0" }}>Cargando datos…</div>
        ) : (
          <>
            {/* Wellness último registro */}
            {latestW && (
              <div style={{ background: COLORS.panelRaised, borderRadius: 12, padding: "12px 14px", marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T }}>Wellness · {latestW.date}</div>
                  {wAvg !== null && (
                    <div style={{ fontSize: 16, fontWeight: 700, color: wAvg <= 2 ? "#f87171" : wAvg >= 4 ? "#4ade80" : "#fbbf24" }}>{wAvg.toFixed(1)}/5</div>
                  )}
                </div>
                {W_DIMS.map(({ key, label }) => (
                  latestW[key] != null && (
                    <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                      <span style={{ fontSize: 11, color: T, opacity: 0.6, width: 42, flexShrink: 0 }}>{label}</span>
                      <ScoreBar value={latestW[key]} max={5} />
                    </div>
                  )
                ))}
                {latestW.comment && (
                  <div style={{ marginTop: 8, fontSize: 11, color: T, opacity: 0.7, fontStyle: "italic", background: "rgba(255,255,255,0.05)", borderRadius: 7, padding: "6px 10px" }}>
                    💬 {latestW.comment}
                  </div>
                )}
              </div>
            )}

            {/* Último RPE + carga semanal */}
            {(latestRpe || load7 > 0) && (
              <div style={{ background: COLORS.panelRaised, borderRadius: 12, padding: "12px 14px", marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T, marginBottom: 8 }}>Carga</div>
                {latestRpe && (
                  <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "8px 10px", minWidth: 70, textAlign: "center" }}>
                      <div style={{ fontSize: 10, color: T, opacity: 0.5, marginBottom: 2 }}>RPE ({latestRpe.date})</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: T }}>{latestRpe.rpe}</div>
                    </div>
                    {latestRpe.duration && (
                      <div style={{ flex: 1, background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "8px 10px", minWidth: 70, textAlign: "center" }}>
                        <div style={{ fontSize: 10, color: T, opacity: 0.5, marginBottom: 2 }}>Minutos</div>
                        <div style={{ fontSize: 20, fontWeight: 700, color: T }}>{latestRpe.duration}</div>
                      </div>
                    )}
                    {latestRpe.duration && latestRpe.rpe && (
                      <div style={{ flex: 1, background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "8px 10px", minWidth: 70, textAlign: "center" }}>
                        <div style={{ fontSize: 10, color: T, opacity: 0.5, marginBottom: 2 }}>UA sesión</div>
                        <div style={{ fontSize: 20, fontWeight: 700, color: COLORS.lime }}>{latestRpe.rpe * latestRpe.duration}</div>
                      </div>
                    )}
                  </div>
                )}
                {load7 > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: T, background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "8px 10px" }}>
                    <span style={{ opacity: 0.6 }}>Carga total últimos 7 días</span>
                    <span style={{ fontWeight: 700, color: COLORS.lime }}>{load7} UA</span>
                  </div>
                )}
                {latestRpe?.comment && (
                  <div style={{ marginTop: 8, fontSize: 11, color: T, opacity: 0.7, fontStyle: "italic", background: "rgba(255,255,255,0.05)", borderRadius: 7, padding: "6px 10px" }}>
                    💬 {latestRpe.comment}
                  </div>
                )}
              </div>
            )}

            {/* Sin datos */}
            {!latestW && !latestRpe && (
              <div style={{ textAlign: "center", color: T, opacity: 0.4, fontSize: 12, padding: "8px 0" }}>Sin datos de carga registrados</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Distribución aleatoria de jugadores sin posición a las líneas ────────────
function distributeRandom(unassigned, lineMap, formation, profile) {
  if (!unassigned.length) return lineMap;
  const result = { ...lineMap };
  for (const l of profile.lines) if (!result[l]) result[l] = [];

  const formLines = formation?.lines || [];
  const pool = [...unassigned].sort(() => Math.random() - 0.5);

  // Build deficit: slots per line in formation minus already assigned
  const deficits = formLines.map(({ line, orders }) => ({
    line,
    need: Math.max(0, orders.length - (result[line] || []).length),
  })).filter((d) => d.need > 0);

  let idx = 0;
  for (const { line, need } of deficits) {
    for (let i = 0; i < need && idx < pool.length; i++, idx++) {
      result[line].push(pool[idx]);
    }
  }
  // Remaining go into first line
  while (idx < pool.length) {
    const firstLine = profile.lines[0];
    result[firstLine].push(pool[idx++]);
  }
  return result;
}

// ─── Campo vertical ───────────────────────────────────────────────────────────
const FIELD_BG = {
  football: "repeating-linear-gradient(180deg, #2d7a38 0px, #2d7a38 55px, #27702f 55px, #27702f 110px)",
  hockey:   "repeating-linear-gradient(180deg, #2a78a0 0px, #2a78a0 55px, #256e94 55px, #256e94 110px)",
  futsal:   "#2f6fb5",
  basketball: "#c68a4b",
  handball: "#3a78b8",
  volleyball: "#2c6fa8",
  rugby:    "repeating-linear-gradient(180deg, #2d7a38 0px, #2d7a38 55px, #27702f 55px, #27702f 110px)",
};

const LINE_LABEL = {
  gk: "POR", def: "DEF", mcd: "PIV", mc: "MED", mp: "MP", att: "DEL",
  base: "BASE", wing: "ALERO", piv: "PÍVOT",
  front: "DELAN", back: "ZAG",
  fr: "DELAN", sl: "2ª", tr: "3ª", hv: "MEDIO", tq: "3/4", fb: "ZAG",
};

function CampoView({ players, team, onPlayerClick }) {
  const profile = pitchProfile(team);
  const [formationId, setFormationId] = useState(profile.defaultFormation);
  const [reorderKey, setReorderKey] = useState(0);
  const injuredPlayers = team.injuredPlayers || [];

  const reorder = useCallback(() => setReorderKey((k) => k + 1), []);

  const formation = profile.formations.find((f) => f.id === formationId) || profile.formations[0];

  // Classify players with known positions
  const lineMap = {};
  const unassigned = [];
  for (const pl of players) {
    const slot = profile.classify(pl.position || "");
    if (slot) {
      if (!lineMap[slot.line]) lineMap[slot.line] = [];
      lineMap[slot.line].push({ pl, order: slot.order });
    } else {
      unassigned.push(pl);
    }
  }
  for (const k of Object.keys(lineMap)) {
    lineMap[k] = lineMap[k].sort((a, b) => a.order - b.order).map((x) => x.pl);
  }

  // Distribute unassigned randomly (reorderKey triggers re-randomize)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const finalMap = (() => {
    if (!unassigned.length) return lineMap;
    // deterministic seed based on reorderKey so it re-randomizes on button click
    // We use a simple shuffle seeded by reorderKey + player names
    const toDistribute = [...unassigned];
    if (reorderKey > 0) toDistribute.sort(() => Math.random() - 0.5);
    return distributeRandom(toDistribute, lineMap, formation, profile);
  })();

  // Lines ordered from attack to GK (top to bottom in vertical field)
  const orderedLines = [...profile.lines].reverse();
  const fieldBg = FIELD_BG[profile.field] || FIELD_BG.football;

  return (
    <div>
      {/* Formation + reorder row */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, color: T, opacity: 0.5, fontWeight: 700, letterSpacing: 1 }}>FORMACIÓN</span>
        {profile.formations.length > 1 ? (
          <select value={formationId} onChange={(e) => setFormationId(e.target.value)} style={{ padding: "5px 10px", borderRadius: 8, background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, color: T, fontSize: 12, fontWeight: 700, outline: "none", cursor: "pointer" }}>
            {profile.formations.map((f) => <option key={f.id} value={f.id}>{f.id}</option>)}
          </select>
        ) : (
          <span style={{ fontSize: 12, fontWeight: 700, color: T, padding: "5px 10px", border: `1px solid ${COLORS.line}`, borderRadius: 8, background: COLORS.panelRaised }}>{formation?.id || "—"}</span>
        )}
        <button onClick={reorder} style={{ padding: "5px 11px", borderRadius: 8, border: `1px solid ${COLORS.line}`, background: "transparent", color: T, fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
          ↺ Reordenar automático
        </button>
      </div>

      {/* Campo VERTICAL */}
      <div style={{ background: fieldBg, borderRadius: 12, border: "2px solid rgba(255,255,255,0.15)", overflow: "hidden", position: "relative", width: "100%" }}>
        {/* Pitch border */}
        <div style={{ position: "absolute", inset: 6, border: "2px solid rgba(255,255,255,0.3)", borderRadius: 2, pointerEvents: "none" }} />
        {/* Center line */}
        <div style={{ position: "absolute", left: 10, right: 10, top: "50%", height: 1, background: "rgba(255,255,255,0.25)", pointerEvents: "none" }} />
        {/* Center circle */}
        <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 56, height: 56, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.2)", pointerEvents: "none" }} />

        {/* Lines (rows) top=att, bottom=gk */}
        <div style={{ display: "flex", flexDirection: "column", padding: "10px 6px" }}>
          {orderedLines.map((lineId) => {
            const linePlayers = finalMap[lineId] || [];
            if (!linePlayers.length && !formation?.lines?.find((l) => l.line === lineId)) return null;
            const label = LINE_LABEL[lineId] || lineId.toUpperCase();
            return (
              <div key={lineId} style={{ display: "flex", alignItems: "center", minHeight: 72, borderBottom: "1px solid rgba(255,255,255,0.08)", padding: "6px 0" }}>
                {/* Label */}
                <div style={{ width: 32, flexShrink: 0, fontSize: 9, fontWeight: 700, color: "rgba(255,255,255,0.5)", letterSpacing: 1, textAlign: "center", textTransform: "uppercase" }}>{label}</div>
                {/* Players row */}
                <div style={{ flex: 1, display: "flex", justifyContent: "space-around", alignItems: "center", flexWrap: "wrap", gap: 4, padding: "0 4px" }}>
                  {linePlayers.length === 0
                    ? (
                        <div style={{ width: 42, height: 42, borderRadius: 8, border: "1.5px dashed rgba(255,255,255,0.18)" }} />
                      )
                    : linePlayers.map((pl) => {
                        const st = playerStatus(pl, injuredPlayers);
                        return (
                          <FieldCard key={pl.username} player={pl} status={st} size={42} onClick={() => onPlayerClick(pl, st)} />
                        );
                      })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Leyenda */}
      <div style={{ marginTop: 8, fontSize: 10, color: T, opacity: 0.55, display: "flex", flexWrap: "wrap", gap: 8 }}>
        <span style={{ color: "#4ade80" }}>●</span><span>disponible</span>
        <span>·</span>
        <span style={{ color: "#ef4444" }}>●</span><span>lesionado</span>
        <span>·</span>
        <span>⚠️</span><span>wellness ≤ 2</span>
        <span>·</span>
        <span>💬</span><span>aviso sin leer</span>
      </div>
    </div>
  );
}

// ─── Vista lista ──────────────────────────────────────────────────────────────
const SHORT = { totalDistance: "DT", hsr: "HSR", sprintDistance: "Sprint", accelerations: "ACC", decelerations: "DCC", sprints: "Sprints", hmld: "HMLD" };

const ratioColor = (v) => (v == null ? T : v > 1.5 ? COLORS.coral : v > 1.3 ? COLORS.amber : v < 0.8 ? COLORS.blue : COLORS.lime);
const avg = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);

/** Variables de carga de un jugador para su tarjeta. */
function playerLoads(username, { wellness, rpe, allPhysical, team }) {
  const today = todayStr();
  const weekAgo = addDays(today, -6);
  const inWeek = (e) => e.username === username && e.date >= weekAgo && e.date <= today;
  const ws = avg(wellness.filter(inWeek).map(weightedWellnessScore));
  const rpeWeek = avg(rpe.filter(inWeek).map((e) => e.rpe));
  const ac = acwr(rpe.filter((e) => e.username === username).map((e) => ({ date: e.date, load: sessionLoad(e) })), today);

  // Carga externa (GPS): A/C con 4 o más registros en 28 días; si no, el último valor
  const gps = [
    ...BUILT_IN_METRICS.filter((m) => m.category === "Carga externa"),
    ...(team.customGpsDefs || []).map((d) => ({ key: d.id, label: d.name, unit: d.unit || "" })),
  ];
  const chips = gps.map((m) => {
    const series = metricSeries(allPhysical, username, m.key);
    if (!series.length) return null;
    const label = SHORT[m.key] || m.label;
    const recent = series.filter((p) => p.date >= addDays(today, -27) && p.date <= today);
    const ratio = recent.length >= 4 ? acwr(series.map((p) => ({ date: p.date, load: p.value })), today) : null;
    if (ratio != null) return { key: m.key, label: `${label} A/C`, value: ratio.toFixed(2), color: ratioColor(ratio) };
    const last = series[series.length - 1];
    return { key: m.key, label: `${label} ${last.date.slice(8)}/${last.date.slice(5, 7)}`, value: `${last.value}${m.unit ? ` ${m.unit}` : ""}`, color: T };
  }).filter(Boolean);

  return { ws, rpeWeek, ac, chips };
}

function Box({ label, value, color }) {
  return (
    <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 8, padding: "5px 8px", flex: 1, minWidth: 72 }}>
      <div style={{ fontSize: 9, color: T }}>{label}</div>
      <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 17, color }}>{value}</div>
    </div>
  );
}

function ListaView({ players, team, data, onPlayerClick, onOpenStatus, onEditPersonal, onOpenPhysical, readOnly }) {
  const [sort, setSort] = useState("posicion");
  const injuredPlayers = team.injuredPlayers || [];
  const profile = pitchProfile(team);
  const rows = players.map((pl) => ({ pl, st: playerStatus(pl, injuredPlayers), load: playerLoads(pl.username, { ...data, team }) }));
  const byName = (a, b) => (a.pl.displayName || a.pl.username).localeCompare(b.pl.displayName || b.pl.username);
  const posRank = (pl) => {
    const slot = profile.classify(pl.position || "");
    // De portero/atrás a delantera
    return slot ? (profile.lines.length - profile.lines.indexOf(slot.line)) * 10 + slot.order : 999;
  };
  rows.sort((a, b) => {
    if (sort === "posicion") return (profile.id.startsWith("rugby") ? -1 : 1) * (posRank(a.pl) - posRank(b.pl)) || byName(a, b);
    if (sort === "ac") return (b.load.ac ?? -1) - (a.load.ac ?? -1) || byName(a, b);
    if (sort === "ws") return (a.load.ws ?? 99) - (b.load.ws ?? 99) || byName(a, b);
    return byName(a, b);
  });
  const today = todayStr();
  const btn = { padding: "7px 11px", borderRadius: 8, border: `1px solid ${COLORS.line}`, background: COLORS.panel, color: T, fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 11, color: T, fontWeight: 700, letterSpacing: 1 }}>ORDENAR</span>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ padding: "5px 10px", borderRadius: 8, background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, color: T, fontSize: 12, outline: "none" }}>
          <option value="posicion">Posición</option>
          <option value="nombre">Nombre</option>
          <option value="ac">A/C (más alto primero)</option>
          <option value="ws">Wellness (más bajo primero)</option>
        </select>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10 }}>
        {rows.map(({ pl, st, load }) => {
          const wToday = data.wellness.find((e) => e.username === pl.username && e.date === today);
          const rToday = data.rpe.find((e) => e.username === pl.username && e.date === today);
          return (
            <div key={pl.username} style={{ background: COLORS.panelRaised, borderRadius: 12, padding: 12, border: `1px solid ${st.injured ? COLORS.coral : COLORS.line}`, minWidth: 0 }}>
              <div onClick={() => onPlayerClick(pl, st)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 8 }}>
                <Avatar name={pl.displayName || pl.username} photoUrl={pl.photoUrl} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: T, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pl.displayName || pl.username}</div>
                  <div style={{ fontSize: 11, color: T }}>{pl.position || "Sin posición"} {st.injured && "🩹"} {st.lowWellness && !st.injured && "⚠️"} {st.hasUnread && "💬"}</div>
                </div>
                <span style={{ fontSize: 11, color: T, border: `1px solid ${COLORS.line}`, borderRadius: 7, padding: "3px 7px", whiteSpace: "nowrap" }}>W {wToday ? weightedWellnessScore(wToday).toFixed(1) : "–"}</span>
                <span style={{ fontSize: 11, color: T, border: `1px solid ${COLORS.line}`, borderRadius: 7, padding: "3px 7px", whiteSpace: "nowrap" }}>RPE {rToday ? rToday.rpe : "–"}</span>
              </div>
              <div style={{ display: "flex", gap: 5, marginBottom: 6 }}>
                <Box label="WS · sem." value={load.ws != null ? load.ws.toFixed(1) : "–"} color={load.ws == null ? T : load.ws >= 7.5 ? COLORS.lime : load.ws >= 5 ? "#f2c63c" : COLORS.coral} />
                <Box label="RPE · sem." value={load.rpeWeek != null ? load.rpeWeek.toFixed(1) : "–"} color={load.rpeWeek == null ? T : load.rpeWeek <= 6 ? COLORS.lime : load.rpeWeek <= 7.5 ? "#f2c63c" : COLORS.coral} />
                <Box label="A/C sRPE" value={load.ac != null ? load.ac.toFixed(2) : "–"} color={ratioColor(load.ac)} />
              </div>
              {load.chips.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 6 }}>
                  {load.chips.map((c) => <Box key={c.key} label={c.label} value={c.value} color={c.color} />)}
                </div>
              )}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>
                <button onClick={() => onOpenStatus?.(pl)} title="Estado individual" aria-label="Estado individual" style={{ ...btn, flex: 1 }}>📊<span className="tb-label"> Estado individual</span></button>
                <button onClick={() => onEditPersonal(pl)} title="Datos personales" aria-label="Datos personales" style={{ ...btn, flex: 1 }}>👤<span className="tb-label"> Datos personales</span></button>
                <button onClick={() => onOpenPhysical?.(pl)} title="Editar datos físicos" aria-label="Editar datos físicos" style={{ ...btn, flex: 1 }}>{readOnly ? "📏" : "✏️"}<span className="tb-label"> Datos físicos</span></button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Datos personales ─────────────────────────────────────────────────────────
function PersonalModal({ player, team, teamId, profile, readOnly, onSaved, onClose }) {
  const sport = pitchProfile(team);
  const positions = team.positions?.length ? team.positions : sport.positions;
  const [form, setForm] = useState({
    position: player.position || "", birthDate: profile?.birthDate || "", height: profile?.height || "",
    dominantLeg: profile?.dominantLeg || "", dominantArm: profile?.dominantArm || "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const inp = { width: "100%", padding: "9px 10px", borderRadius: 9, background: "#1c2128", border: `1px solid ${COLORS.line}`, color: T, fontSize: 13, outline: "none", boxSizing: "border-box" };
  const field = (label, node) => (<div style={{ marginBottom: 10 }}><div style={{ fontSize: 11, color: T, marginBottom: 4 }}>{label}</div>{node}</div>);
  const sides = (k) => (
    <select value={form[k]} onChange={set(k)} disabled={readOnly} style={inp}>
      <option value="">—</option>{LATERALITY_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  const save = async () => {
    setSaving(true); setError("");
    try {
      // Se conserva el resto del perfil: guardar sustituye la ficha completa
      await savePlayerProfile({
        ...(profile || {}), teamId, username: player.username, displayName: profile?.displayName || player.displayName, photoUrl: profile?.photoUrl || player.photoUrl || null,
        position: form.position || null, birthDate: form.birthDate || null, height: form.height ? parseFloat(form.height) : null,
        dominantLeg: form.dominantLeg || null, dominantArm: form.dominantArm || null, ts: Date.now(),
      });
      await onSaved?.();
      onClose();
    } catch (e) { setError(`No se pudo guardar: ${e.message || e}`); setSaving(false); }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: 18, width: "100%", maxWidth: 360, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 17, color: T, marginBottom: 14 }}>{player.displayName || player.username}</div>
        {field("Posición", (
          <select value={form.position} onChange={set("position")} disabled={readOnly} style={inp}>
            <option value="">— Sin posición —</option>
            {[...new Set([...positions, ...(form.position ? [form.position] : [])])].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        ))}
        {field("Fecha de nacimiento", <input type="date" value={form.birthDate} onChange={set("birthDate")} disabled={readOnly} style={{ ...inp, colorScheme: "dark" }} />)}
        {field("Altura (cm)", <input type="number" inputMode="decimal" value={form.height} onChange={set("height")} disabled={readOnly} style={inp} />)}
        {field("Pierna dominante", sides("dominantLeg"))}
        {field("Brazo dominante", sides("dominantArm"))}
        {error && <div style={{ color: COLORS.coral, fontSize: 12, marginBottom: 8 }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: `1px solid ${COLORS.line}`, background: "transparent", color: T, fontWeight: 600, cursor: "pointer" }}>Cerrar</button>
          {!readOnly && <button onClick={save} disabled={saving} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, cursor: "pointer", opacity: saving ? 0.6 : 1 }}>{saving ? "Guardando..." : "💾 Guardar"}</button>}
        </div>
      </div>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function SquadTab({ team, teamId, players, onPlayersUpdate, readOnly = false, wellness = [], rpe = [], allPhysical = [], playerProfiles = {}, onOpenStatus, onOpenPhysical }) {
  const [viewMode, setViewMode] = useState("campo");

  // Player detail modal
  const [modalPlayer, setModalPlayer] = useState(null);
  const [modalStatus, setModalStatus] = useState(null);
  const [personal, setPersonal] = useState(null);
  const openModal = useCallback((pl, st) => { setModalPlayer(pl); setModalStatus(st); }, []);
  const closeModal = useCallback(() => setModalPlayer(null), []);

  if (players.length === 0) {
    return (
      <div style={{ color: T, fontSize: 14, textAlign: "center", padding: "2rem 0", opacity: 0.6 }}>
        Aún no hay jugadores. Comparte el código <span style={{ color: COLORS.lime, fontWeight: 700 }}>{team.code}</span>.
      </div>
    );
  }

  // Estado de hoy y mensajes sin leer, para los iconos del campo y la lista
  const today = todayStr();
  const enriched = players.map((pl) => {
    const w = wellness.find((e) => e.username === pl.username && e.date === today);
    return {
      ...pl,
      wellnessToday: w ? (w.sueno + w.fatiga + w.estres + w.dolor + w.animo) / 5 : null,
      hasUnread: [...wellness, ...rpe].some((e) => e.username === pl.username && e.comment && !e.commentRead),
    };
  });

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        {[{ id: "campo", label: "🏟 Campograma" }, { id: "lista", label: "≡ Lista" }].map(({ id, label }) => (
          <button key={id} onClick={() => setViewMode(id)} style={{ padding: "7px 16px", borderRadius: 9, border: `1px solid ${viewMode === id ? COLORS.lime : COLORS.line}`, background: viewMode === id ? COLORS.lime + "22" : "transparent", color: viewMode === id ? COLORS.lime : T, fontSize: 13, fontWeight: viewMode === id ? 700 : 400, cursor: "pointer" }}>
            {label}
          </button>
        ))}
      </div>

      {viewMode === "campo" && <CampoView players={enriched} team={team} onPlayerClick={openModal} />}
      {viewMode === "lista" && (
        <ListaView players={enriched} team={team} data={{ wellness, rpe, allPhysical }} readOnly={readOnly}
          onPlayerClick={openModal} onOpenStatus={onOpenStatus} onEditPersonal={setPersonal} onOpenPhysical={onOpenPhysical} />
      )}

      {personal && <PersonalModal player={personal} team={team} teamId={teamId} profile={playerProfiles[personal.username]} readOnly={readOnly} onSaved={onPlayersUpdate} onClose={() => setPersonal(null)} />}
      {modalPlayer && <PlayerModal player={modalPlayer} status={modalStatus} teamId={teamId} onClose={closeModal} />}
    </div>
  );
}
