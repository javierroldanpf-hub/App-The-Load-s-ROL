"use client";
import { useState, useMemo } from "react";
import { COLORS } from "@/lib/constants";
import { saveTeam } from "@/lib/db";

const T = COLORS.text;

const WORK_SECTIONS = [
  {
    id: "fuerza", label: "FUERZA", color: "#fb923c",
    items: [
      { id: "concentrico",    label: "Concéntrico" },
      { id: "excentrico_len", label: "Excéntrico lento" },
      { id: "excentrico_rap", label: "Excéntrico rápido" },
      { id: "isometrico",     label: "Isométrico" },
    ],
  },
  {
    id: "capacidades", label: "CAPACIDADES", color: "#a78bfa",
    items: [
      { id: "pliometria",   label: "Pliometría" },
      { id: "habilidades",  label: "Habilidades de movimiento" },
    ],
  },
  {
    id: "carrera", label: "TRABAJO DE CARRERA (HIIT)", color: "#38bdf8",
    items: [
      { id: "tipo1", label: "Tipo 1 · AE+AN · HIIT Short" },
      { id: "tipo2", label: "Tipo 2 · AE+AN+NM · HIIT Short / Game Based" },
      { id: "tipo3", label: "Tipo 3 · AE+AN · HIIT Short/Long / Game Based" },
    ],
  },
  {
    id: "campo", label: "CAMPO", color: "#4ade80",
    items: [
      { id: "campo_parcial",  label: "Trabajo parcial con equipo" },
      { id: "campo_total",    label: "Trabajo total con equipo" },
    ],
  },
];

const ALL_ITEMS = WORK_SECTIONS.flatMap((s) => s.items.map((it) => ({ ...it, sectionId: s.id })));

// Intensity: 0=empty 1=yellow 2=orange 3=red
const INTENSITY_COLORS = ["transparent", "#fbbf24", "#f97316", "#ef4444"];
const INTENSITY_LABELS = ["Sin trabajo", "Amarillo", "Naranja", "Rojo"];

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.floor((new Date(to) - new Date(from)) / 86400000);
}

function addDaysStr(dateStr, n) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function fmtDate(dateStr) {
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}`;
}

// ─── Tabla de readaptación de un jugador lesionado ────────────────────────────
function PlayerReadaptGrid({ username, displayName, photoUrl, injuryId, startDate, zone, planData, totalDays, onCellChange }) {
  const today = todayStr();
  const daysSince = daysBetween(startDate, today);
  const cols = Array.from({ length: totalDays }, (_, i) => i + 1); // day 1, 2, 3...

  const initials = (displayName || username || "?").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div style={{ background: COLORS.panelRaised, borderRadius: 14, border: `1px solid ${COLORS.line}`, marginBottom: 16, overflow: "hidden" }}>
      {/* Header jugador */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: COLORS.panel, borderBottom: `1px solid ${COLORS.line}` }}>
        <div style={{ width: 42, height: 42, borderRadius: 8, overflow: "hidden", border: "2px solid #ef4444", flexShrink: 0, background: "rgba(0,0,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {photoUrl
            ? <img src={photoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : <span style={{ fontSize: 14, fontWeight: 700, color: T }}>{initials}</span>}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: T }}>{displayName || username}</div>
          <div style={{ fontSize: 11, color: T, opacity: 0.6 }}>
            Lesión: {fmtDate(startDate)}{zone ? ` · ${zone}` : ""} · <span style={{ color: "#ef4444", fontWeight: 700 }}>Día {daysSince + 1}</span>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, color: T, opacity: 0.5 }}>Días desde lesión</div>
          <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 22, fontWeight: 700, color: "#ef4444" }}>{daysSince}</div>
        </div>
      </div>

      {/* Tabla */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: Math.max(500, 160 + cols.length * 32) }}>
          <thead>
            <tr>
              {/* Cabecera fecha */}
              <th style={{ width: 160, minWidth: 160, padding: "6px 10px", fontSize: 10, color: T, opacity: 0.5, fontWeight: 700, textAlign: "left", borderBottom: `1px solid ${COLORS.line}`, position: "sticky", left: 0, background: COLORS.panel, zIndex: 2 }}>Fecha</th>
              {cols.map((day) => {
                const dateStr = addDaysStr(startDate, day - 1);
                const isToday = dateStr === today;
                const isPast = dateStr < today;
                return (
                  <th key={day} style={{ width: 32, minWidth: 32, padding: "4px 2px", fontSize: 9, color: isToday ? COLORS.lime : isPast ? "rgba(255,255,255,0.3)" : T, fontWeight: isToday ? 700 : 400, textAlign: "center", borderBottom: `1px solid ${COLORS.line}`, borderLeft: `1px solid ${COLORS.line}`, background: isToday ? COLORS.lime + "11" : COLORS.panel }}>
                    {fmtDate(dateStr)}
                  </th>
                );
              })}
            </tr>
            <tr>
              <th style={{ padding: "4px 10px", fontSize: 10, color: COLORS.lime, fontWeight: 700, textAlign: "left", borderBottom: `1px solid ${COLORS.line}`, position: "sticky", left: 0, background: COLORS.panel, zIndex: 2 }}>Día de lesión</th>
              {cols.map((day) => {
                const dateStr = addDaysStr(startDate, day - 1);
                const isToday = dateStr === today;
                return (
                  <th key={day} style={{ padding: "4px 2px", fontSize: 9, fontWeight: 700, color: isToday ? COLORS.lime : COLORS.lime + "88", textAlign: "center", borderBottom: `1px solid ${COLORS.line}`, borderLeft: `1px solid ${COLORS.line}`, background: isToday ? COLORS.lime + "11" : COLORS.panel }}>{day}</th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {WORK_SECTIONS.map((section) => (
              <>
                {/* Sección header */}
                <tr key={section.id + "_hdr"}>
                  <td colSpan={cols.length + 1} style={{ padding: "5px 10px", fontSize: 10, fontWeight: 700, color: section.color, background: section.color + "18", borderBottom: `1px solid ${COLORS.line}`, position: "sticky", left: 0 }}>
                    {section.label}
                  </td>
                </tr>
                {section.items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ padding: "4px 10px", fontSize: 11, color: T, whiteSpace: "nowrap", borderBottom: `1px solid ${COLORS.line}22`, position: "sticky", left: 0, background: COLORS.panelRaised, zIndex: 1 }}>{item.label}</td>
                    {cols.map((day) => {
                      const key = `${day}_${item.id}`;
                      const intensity = planData?.[key] || 0;
                      const bg = INTENSITY_COLORS[intensity];
                      const dateStr = addDaysStr(startDate, day - 1);
                      const isToday = dateStr === today;
                      return (
                        <td
                          key={day}
                          onClick={() => onCellChange(key, (intensity + 1) % 4)}
                          title={INTENSITY_LABELS[intensity]}
                          style={{ width: 32, height: 24, background: isToday && intensity === 0 ? "rgba(255,255,255,0.03)" : bg, cursor: "pointer", borderBottom: `1px solid ${COLORS.line}22`, borderLeft: `1px solid ${COLORS.line}22`, transition: "background 0.15s", outline: isToday ? `1px solid ${COLORS.lime}44` : "none" }}
                        />
                      );
                    })}
                  </tr>
                ))}
              </>
            ))}
          </tbody>
        </table>
      </div>

      {/* Leyenda */}
      <div style={{ display: "flex", gap: 12, padding: "8px 14px", borderTop: `1px solid ${COLORS.line}`, flexWrap: "wrap" }}>
        {INTENSITY_LABELS.slice(1).map((label, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: T, opacity: 0.7 }}>
            <div style={{ width: 12, height: 12, borderRadius: 3, background: INTENSITY_COLORS[i + 1] }} />
            {label}
          </div>
        ))}
        <div style={{ marginLeft: "auto", fontSize: 10, color: T, opacity: 0.4 }}>Pulsa una celda para cambiar la intensidad</div>
      </div>
    </div>
  );
}

// ─── Panel principal ──────────────────────────────────────────────────────────
export default function ReadaptacionPanel({ team, roster, onTeamUpdate }) {
  const [saving, setSaving] = useState(false);
  const [days, setDays] = useState(60);

  // Active injuries: players still injured (no endDate)
  const activeInjuries = useMemo(() => {
    const out = [];
    const playerInjuries = team.playerInjuries || {};
    for (const pl of roster) {
      const injuries = playerInjuries[pl.username] || [];
      const active = injuries.filter((i) => !i.endDate && i.startDate);
      for (const inj of active) {
        out.push({ ...inj, username: pl.username, displayName: pl.displayName || pl.username, photoUrl: pl.photoUrl || null });
      }
    }
    return out.sort((a, b) => a.startDate < b.startDate ? -1 : 1);
  }, [team.playerInjuries, roster]);

  const plan = team.readaptacionPlan || {};

  const handleCellChange = async (username, injuryId, cellKey, intensity) => {
    setSaving(true);
    const next = {
      ...plan,
      [username]: {
        ...(plan[username] || {}),
        [injuryId]: {
          ...((plan[username] || {})[injuryId] || {}),
          [cellKey]: intensity,
        },
      },
    };
    const updated = { ...team, readaptacionPlan: next };
    await saveTeam(updated);
    if (onTeamUpdate) onTeamUpdate(updated);
    setSaving(false);
  };

  if (activeInjuries.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "3rem 1rem", color: T, opacity: 0.5 }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>✅</div>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Sin lesionados activos</div>
        <div style={{ fontSize: 12 }}>Los jugadores lesionados aparecerán aquí con su planificación de readaptación.</div>
      </div>
    );
  }

  return (
    <div>
      {/* Controls */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: T, flex: 1 }}>
          🩹 {activeInjuries.length} jugador{activeInjuries.length !== 1 ? "es" : ""} lesionado{activeInjuries.length !== 1 ? "s" : ""}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: T }}>
          <span style={{ opacity: 0.6 }}>Días a mostrar:</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ padding: "5px 8px", borderRadius: 7, background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, color: T, fontSize: 12, outline: "none" }}>
            {[30, 45, 60, 90].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        {saving && <span style={{ fontSize: 11, color: T, opacity: 0.5 }}>Guardando…</span>}
      </div>

      {activeInjuries.map((inj) => {
        const injuryId = inj.id || `${inj.username}_${inj.startDate}`;
        const planData = (plan[inj.username] || {})[injuryId] || {};
        return (
          <PlayerReadaptGrid
            key={injuryId}
            username={inj.username}
            displayName={inj.displayName}
            photoUrl={inj.photoUrl}
            injuryId={injuryId}
            startDate={inj.startDate}
            zone={inj.zone}
            planData={planData}
            totalDays={days}
            onCellChange={(cellKey, intensity) => handleCellChange(inj.username, injuryId, cellKey, intensity)}
          />
        );
      })}
    </div>
  );
}
