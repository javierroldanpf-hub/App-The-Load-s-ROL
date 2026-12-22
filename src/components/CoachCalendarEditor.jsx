"use client";
import React, { useState, useMemo, useCallback, useEffect } from "react";
import { COLORS, INTENSITY_LEVELS, SESSION_TYPES, GROUP_SESSION_TYPES, MATCH_DEFAULT_DURATION, WEEKDAY_LABELS } from "@/lib/constants";
import DockPanel from "./DockPanel";
import { todayStr, mondayOf, addDays, fmtDateLong, fmtDateShort, weekdayLabel, weekDates, weekNumberFrom, firstOfMonth, addMonths, monthLabel, monthGridDates, seasonStartFor, getDoble } from "@/lib/utils";
import { getSession, saveSession, deleteSession, deleteGroupSessionResponses, ensureFirstMonday, updateRpeDurationForSession, updateRpeSessionTypeForSession, getTeamsByCoach, loadTeamSessions, saveTeam, syncExercisesToBattery } from "@/lib/db";
import { getCycleWeek, CYCLE_WEEKS, LOAD_COLORS, getPlayerCycle, isCycleRelaxin, setPlayerCycle } from "@/lib/cycle";
import ImageUploadButton from "./ImageUploadButton";
import SessionDetailModal from "./SessionDetailModal";
import MesocyclePanel, { MesoWeekInline } from "./MesocyclePanel";
import CalendarPdfExport from "./CalendarPdfExport";
import SquadModal from "./SquadModal";
import SessionTvModal from "./SessionTvModal";
import ExerciseBatteryPanel from "./ExerciseBatteryPanel";

function parseMatchDesc(raw) {
  try {
    const p = JSON.parse(raw || "{}");
    if (p.rivalText !== undefined) return { rivalText: p.rivalText || "", rivalPhoto: p.rivalPhoto || "", scoreHome: p.scoreHome ?? "", scoreAway: p.scoreAway ?? "", resultText: p.resultText || "" };
  } catch {}
  return { rivalText: "", rivalPhoto: "", scoreHome: "", scoreAway: "", resultText: "" };
}

// Returns "X – Y" with home team first. MD(H) = we are home, MD(A) = rival is home.
function scoreLabel(info, sessionType) {
  if (info.scoreHome === "" && info.scoreAway === "") return null;
  const isAway = sessionType === "MD(A)";
  return isAway ? `${info.scoreAway} – ${info.scoreHome}` : `${info.scoreHome} – ${info.scoreAway}`;
}
// Victoria=#4ade80 empate=#fbbf24 derrota=#f87171
// scoreHome = Tu equipo, scoreAway = Rival (siempre, independiente de MD(H)/MD(A))
function scoreResultColor(info) {
  if (info.scoreHome === "" || info.scoreAway === "") return COLORS.text;
  const ours   = Number(info.scoreHome);
  const theirs = Number(info.scoreAway);
  if (ours > theirs) return "#4ade80";
  if (ours === theirs) return "#fbbf24";
  return "#f87171";
}

const BLOCK_TYPES = ["CAMPO", "PISTA", "FUERZA", "CARRERA", "METABÓLICO", "HIIT", "EMOM", "AMRAP", "CALENTAMIENTO", "MOVEMENT PREP", "OTRO"];
const STRENGTH_BLOCK_TYPES = ["FUERZA", "HIIT", "EMOM", "AMRAP", "MOVEMENT PREP", "METABÓLICO"];

function getBlockType(b) {
  if (b.blockType) return b.blockType;
  const upper = b.name?.toUpperCase();
  if (BLOCK_TYPES.includes(upper)) return upper;
  if (b.name) return "OTRO";
  return "CAMPO";
}

// Portapapeles vía localStorage para copiar bloques/tareas/ejercicios entre equipos y sesiones
const CB_BLOCK = "clipboard_block";
const CB_TASK  = "clipboard_task";
const CB_EXER  = "clipboard_exercise";
const cbSave = (key, val) => { try { localStorage.setItem(key, JSON.stringify(val)); window.dispatchEvent(new Event("cb-change")); } catch {} };
const cbLoad = (key) => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } };
const freshId = () => ({ id: Date.now() + Math.floor(Math.random() * 1000) });

function SessionBlocksEditor({ blocks, setBlocks, inputStyle, isEquipo, coachUsername }) {
  const [cbBlock, setCbBlock] = useState(() => cbLoad(CB_BLOCK));
  const [cbTask,  setCbTask]  = useState(() => cbLoad(CB_TASK));
  const [cbExer,  setCbExer]  = useState(() => cbLoad(CB_EXER));
  const [batteryBlock, setBatteryBlock] = useState(null); // block index where picker is open
  const [copiedId, setCopiedId] = useState(null);

  // Lo copiado en un editor (grupo, doble, individual) se puede pegar en los demás
  useEffect(() => {
    const sync = () => { setCbBlock(cbLoad(CB_BLOCK)); setCbTask(cbLoad(CB_TASK)); setCbExer(cbLoad(CB_EXER)); };
    window.addEventListener("cb-change", sync);
    return () => window.removeEventListener("cb-change", sync);
  }, []);

  const copyBlock = (b) => { const c = { ...b, tasks: (b.tasks||[]).map(t=>({...t,...freshId()})), exercises: (b.exercises||[]).map(e=>({...e,...freshId()})) }; cbSave(CB_BLOCK, c); setCbBlock(c); };
  const pasteBlock = () => { const c = cbLoad(CB_BLOCK); if (c) setBlocks((prev) => [...prev, { ...c, ...freshId() }]); };
  const copyTask = (t) => { cbSave(CB_TASK, t); setCbTask({...t}); };
  const pasteTask = (bi) => { const c = cbLoad(CB_TASK); if (c) setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, tasks: [...(b.tasks||[]), {...c,...freshId()}] } : b)); };
  const copyExer = (e) => { cbSave(CB_EXER, e); setCbExer({...e}); setCopiedId(e.id); setTimeout(() => setCopiedId(null), 1500); };
  const pasteExer = (bi) => { const c = cbLoad(CB_EXER); if (c) setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, exercises: [...(b.exercises||[]), {...c,...freshId()}] } : b)); };

  const addBlock = () => setBlocks((prev) => [...prev, { name: "CAMPO", blockType: "CAMPO", duration: "", content: "", tasks: [] }]);
  const updateBlock = (i, field, val) => setBlocks((prev) => prev.map((b, idx) => idx === i ? { ...b, [field]: val } : b));
  const removeBlock = (i) => setBlocks((prev) => prev.filter((_, idx) => idx !== i));
  const moveBlock = (i, dir) => setBlocks((prev) => {
    const next = [...prev];
    const j = i + dir;
    if (j < 0 || j >= next.length) return prev;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const handleBlockType = (i, type) => setBlocks((prev) => prev.map((b, idx) => {
    if (idx !== i) return b;
    return { ...b, blockType: type, name: type === "OTRO" ? (b.name && !BLOCK_TYPES.includes(b.name) ? b.name : "") : type };
  }));

  const addTask = (bi) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, tasks: [...(b.tasks || []), { id: Date.now(), name: "", workTime: "", restTime: "", space: "", relativeArea: "", imageBase64: "" }] } : b));
  const updateTask = (bi, ti, field, val) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, tasks: (b.tasks || []).map((t, tidx) => tidx === ti ? { ...t, [field]: val } : t) } : b));
  const removeTask = (bi, ti) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, tasks: (b.tasks || []).filter((_, tidx) => tidx !== ti) } : b));
  const moveTask = (bi, ti, dir) => setBlocks((prev) => prev.map((b, idx) => {
    if (idx !== bi) return b;
    const tasks = [...(b.tasks || [])];
    const j = ti + dir;
    if (j < 0 || j >= tasks.length) return b;
    [tasks[ti], tasks[j]] = [tasks[j], tasks[ti]];
    return { ...b, tasks };
  }));

  const handleTaskImage = (bi, ti, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => updateTask(bi, ti, "imageBase64", ev.target.result);
    reader.readAsDataURL(file);
  };

  const addExercise = (bi) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, exercises: [...(b.exercises || []), { id: Date.now(), name: "", series: "", repeticiones: "", intensidad: "", recuperacion: "", videoUrl: "" }] } : b));
  const updateExercise = (bi, ei, field, val) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, exercises: (b.exercises || []).map((e, eidx) => eidx === ei ? { ...e, [field]: val } : e) } : b));
  const removeExercise = (bi, ei) => setBlocks((prev) => prev.map((b, idx) => idx === bi ? { ...b, exercises: (b.exercises || []).filter((_, eidx) => eidx !== ei) } : b));
  const moveExercise = (bi, ei, dir) => setBlocks((prev) => prev.map((b, idx) => {
    if (idx !== bi) return b;
    const exercises = [...(b.exercises || [])];
    const j = ei + dir;
    if (j < 0 || j >= exercises.length) return b;
    [exercises[ei], exercises[j]] = [exercises[j], exercises[ei]];
    return { ...b, exercises };
  }));

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 8, fontWeight: 600 }}>Bloques del entrenamiento</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {blocks.map((b, i) => (
          <div key={i} style={{ background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, borderRadius: 10, padding: "10px 12px" }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <select
                value={getBlockType(b)}
                onChange={(e) => handleBlockType(i, e.target.value)}
                style={{ ...inputStyle, flex: 2, padding: "8px 10px", fontSize: 13, minWidth: 120 }}
              >
                {BLOCK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              {getBlockType(b) === "OTRO" && (
                <input value={b.name} onChange={(e) => updateBlock(i, "name", e.target.value)} placeholder="Escribe el nombre..." style={{ ...inputStyle, flex: 2, padding: "8px 10px", fontSize: 13 }} />
              )}
              <input type="number" value={b.duration} onChange={(e) => updateBlock(i, "duration", e.target.value)} placeholder="Min" style={{ ...inputStyle, flex: 1, minWidth: 60, padding: "8px 10px", fontSize: 13 }} />
              <button onClick={() => moveBlock(i, -1)} disabled={i === 0} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "6px 8px", cursor: i === 0 ? "default" : "pointer", fontSize: 12, flexShrink: 0, opacity: i === 0 ? 0.3 : 1 }}>↑</button>
              <button onClick={() => moveBlock(i, 1)} disabled={i === blocks.length - 1} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "6px 8px", cursor: i === blocks.length - 1 ? "default" : "pointer", fontSize: 12, flexShrink: 0, opacity: i === blocks.length - 1 ? 0.3 : 1 }}>↓</button>
              <button onClick={() => copyBlock(b)} title="Copiar bloque" style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "6px 8px", cursor: "pointer", fontSize: 12, flexShrink: 0 }}>📋</button>
              <button onClick={() => removeBlock(i)} style={{ background: "transparent", border: `1px solid ${COLORS.coral}`, color: COLORS.coral, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12, flexShrink: 0 }}>✕</button>
            </div>
            <textarea value={b.content} onChange={(e) => updateBlock(i, "content", e.target.value)} placeholder="Contenido del bloque..." rows={3} style={{ ...inputStyle, resize: "vertical", fontSize: 13, padding: "8px 10px", lineHeight: 1.5, width: "100%", boxSizing: "border-box" }} />
            {isEquipo && !STRENGTH_BLOCK_TYPES.includes(getBlockType(b)) && (
              <div style={{ marginTop: 10 }}>
                {(b.tasks || []).length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 8 }}>
                    {(b.tasks || []).map((t, ti) => (
                      <div key={t.id || ti} style={{ background: COLORS.bg || "#14171c", border: `1px solid ${COLORS.line}`, borderRadius: 8, padding: "8px 10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                          <span style={{ background: COLORS.lime, color: "#14171c", borderRadius: 5, padding: "2px 7px", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>T{ti + 1}</span>
                          <input value={t.name} onChange={(e) => updateTask(i, ti, "name", e.target.value)} placeholder="Nombre de la tarea..." style={{ ...inputStyle, flex: 1, padding: "5px 8px", fontSize: 12 }} />
                          <button onClick={() => moveTask(i, ti, -1)} disabled={ti === 0} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 6, padding: "4px 6px", cursor: ti === 0 ? "default" : "pointer", fontSize: 11, flexShrink: 0, opacity: ti === 0 ? 0.3 : 1 }}>↑</button>
                          <button onClick={() => moveTask(i, ti, 1)} disabled={ti === (b.tasks || []).length - 1} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 6, padding: "4px 6px", cursor: ti === (b.tasks || []).length - 1 ? "default" : "pointer", fontSize: 11, flexShrink: 0, opacity: ti === (b.tasks || []).length - 1 ? 0.3 : 1 }}>↓</button>
                          <button onClick={() => copyTask(t)} title="Copiar tarea" style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 6, padding: "4px 6px", cursor: "pointer", fontSize: 11, flexShrink: 0 }}>📋</button>
                          <button onClick={() => removeTask(i, ti)} style={{ background: "transparent", border: `1px solid ${COLORS.coral}`, color: COLORS.coral, borderRadius: 6, padding: "4px 7px", cursor: "pointer", fontSize: 11, flexShrink: 0 }}>✕</button>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6, marginBottom: 6 }}>
                          <input value={t.workTime} onChange={(e) => updateTask(i, ti, "workTime", e.target.value)} placeholder="T. trabajo" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={t.restTime} onChange={(e) => updateTask(i, ti, "restTime", e.target.value)} placeholder="T. descanso" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={t.space} onChange={(e) => updateTask(i, ti, "space", e.target.value)} placeholder="Espacio" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={t.relativeArea} onChange={(e) => updateTask(i, ti, "relativeArea", e.target.value)} placeholder="Área rel." style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {t.imageBase64 ? (
                            <img src={t.imageBase64} alt="tarea" onClick={() => updateTask(i, ti, "imageBase64", "")} style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6, cursor: "pointer", flexShrink: 0 }} title="Click para quitar" />
                          ) : (
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 7, border: `1px solid ${COLORS.line}`, cursor: "pointer", fontSize: 11, color: COLORS.text, background: "transparent" }}>
                              + Imagen
                              <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => handleTaskImage(i, ti, e)} />
                            </label>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={() => addTask(i)} style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: `1px dashed ${COLORS.lime}`, background: "transparent", color: COLORS.lime, fontWeight: 600, fontSize: 12, cursor: "pointer" }}>+ Añadir tarea</button>
                  {cbTask && <button onClick={() => pasteTask(i)} title="Pegar tarea copiada" style={{ padding: "7px 12px", borderRadius: 8, border: `1px solid ${COLORS.lime}`, background: COLORS.limeDark, color: COLORS.lime, fontWeight: 600, fontSize: 12, cursor: "pointer", flexShrink: 0 }}>📋 Pegar</button>}
                </div>
              </div>
            )}
            {STRENGTH_BLOCK_TYPES.includes(getBlockType(b)) && (
              <div style={{ marginTop: 10 }}>
                {(b.exercises || []).length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 8 }}>
                    {(b.exercises || []).map((ex, ei) => (
                      <div key={ex.id || ei} style={{ background: COLORS.bg || "#14171c", border: `1px solid ${COLORS.line}`, borderRadius: 8, padding: "8px 10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                          <span style={{ background: "#a78bfa", color: "#14171c", borderRadius: 5, padding: "2px 7px", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>E{ei + 1}</span>
                          <input value={ex.name} onChange={(e) => updateExercise(i, ei, "name", e.target.value)} placeholder="Nombre del ejercicio..." style={{ ...inputStyle, flex: 1, padding: "5px 8px", fontSize: 12 }} />
                          <button onClick={() => moveExercise(i, ei, -1)} disabled={ei === 0} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 6, padding: "4px 6px", cursor: ei === 0 ? "default" : "pointer", fontSize: 11, flexShrink: 0, opacity: ei === 0 ? 0.3 : 1 }}>↑</button>
                          <button onClick={() => moveExercise(i, ei, 1)} disabled={ei === (b.exercises || []).length - 1} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 6, padding: "4px 6px", cursor: ei === (b.exercises || []).length - 1 ? "default" : "pointer", fontSize: 11, flexShrink: 0, opacity: ei === (b.exercises || []).length - 1 ? 0.3 : 1 }}>↓</button>
                          <button onClick={() => copyExer(ex)} title="Copiar ejercicio" aria-label="Copiar ejercicio" style={{ background: "transparent", border: `1px solid ${copiedId === ex.id ? COLORS.lime : "#a78bfa"}`, color: copiedId === ex.id ? COLORS.lime : "#a78bfa", borderRadius: 6, padding: "4px 7px", cursor: "pointer", fontSize: 11, fontWeight: 600, flexShrink: 0, whiteSpace: "nowrap" }}>{copiedId === ex.id ? "✓" : "⧉"}<span className="tb-label"> {copiedId === ex.id ? "Copiado" : "Copiar"}</span></button>
                          <button onClick={() => removeExercise(i, ei)} style={{ background: "transparent", border: `1px solid ${COLORS.coral}`, color: COLORS.coral, borderRadius: 6, padding: "4px 7px", cursor: "pointer", fontSize: 11, flexShrink: 0 }}>✕</button>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6, marginBottom: 6 }}>
                          <input value={ex.series} onChange={(e) => updateExercise(i, ei, "series", e.target.value)} placeholder="Series" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={ex.repeticiones} onChange={(e) => updateExercise(i, ei, "repeticiones", e.target.value)} placeholder="Reps" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={ex.intensidad} onChange={(e) => updateExercise(i, ei, "intensidad", e.target.value)} placeholder="Intensidad" style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                          <input value={ex.recuperacion} onChange={(e) => updateExercise(i, ei, "recuperacion", e.target.value)} placeholder="Recup." style={{ ...inputStyle, padding: "5px 8px", fontSize: 11 }} />
                        </div>
                        <input value={ex.videoUrl} onChange={(e) => updateExercise(i, ei, "videoUrl", e.target.value)} placeholder="URL del vídeo (YouTube, etc.)" style={{ ...inputStyle, width: "100%", padding: "5px 8px", fontSize: 11, boxSizing: "border-box" }} />
                        {ex.videoUrl && (
                          <a href={ex.videoUrl} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 4, fontSize: 10, color: "#a78bfa" }}>Ver vídeo</a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button onClick={() => addExercise(i)} style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: `1px dashed #a78bfa`, background: "transparent", color: "#a78bfa", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>+ Nuevo ejercicio</button>
                  {coachUsername && (
                    <button onClick={() => setBatteryBlock(batteryBlock === i ? null : i)} style={{ padding: "7px 12px", borderRadius: 8, border: `1px solid #a78bfa`, background: batteryBlock === i ? "#1e1535" : "transparent", color: "#a78bfa", fontWeight: 600, fontSize: 12, cursor: "pointer", flexShrink: 0 }}>🔍 Batería</button>
                  )}
                  <button onClick={() => pasteExer(i)} disabled={!cbExer} title={cbExer ? `Pegar: ${cbExer.name || "ejercicio"}` : "Copia antes un ejercicio"} aria-label="Pegar ejercicio" style={{ padding: "7px 12px", borderRadius: 8, border: `1px solid #a78bfa`, background: cbExer ? "#1e1535" : "transparent", color: "#a78bfa", fontWeight: 600, fontSize: 12, cursor: cbExer ? "pointer" : "default", opacity: cbExer ? 1 : 0.45, flexShrink: 0 }}>📋<span className="tb-label"> Pegar ejercicio</span></button>
                </div>
                {batteryBlock === i && coachUsername && (
                  <div style={{ marginTop: 10, background: "#1a1a2e", border: "1px solid #a78bfa44", borderRadius: 10, padding: 12, maxHeight: 420, overflowY: "auto" }}>
                    <ExerciseBatteryPanel
                      coachUsername={coachUsername}
                      pickerMode
                      filterBlockType={b.blockType || null}
                      inputStyle={inputStyle}
                      onSelect={(ex) => {
                        setBlocks((prev) => prev.map((bl, idx) => idx !== i ? bl : {
                          ...bl,
                          exercises: [...(bl.exercises || []), {
                            id: Date.now() + Math.floor(Math.random() * 1000),
                            name: ex.name,
                            series: "",
                            repeticiones: "",
                            intensidad: "",
                            recuperacion: "",
                            videoUrl: ex.videoUrl || "",
                            imageBase64: ex.imageBase64 || "",
                          }],
                        }));
                        setBatteryBlock(null);
                      }}
                      onClose={() => setBatteryBlock(null)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button onClick={addBlock} style={{ flex: 1, padding: "9px 0", borderRadius: 10, border: `1px dashed ${COLORS.lime}`, background: "transparent", color: COLORS.lime, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>+ Añadir bloque</button>
        {cbBlock && <button onClick={pasteBlock} title="Pegar bloque copiado" style={{ padding: "9px 16px", borderRadius: 10, border: `1px solid ${COLORS.lime}`, background: COLORS.limeDark, color: COLORS.lime, fontWeight: 600, fontSize: 13, cursor: "pointer", flexShrink: 0 }}>📋 Pegar bloque</button>}
      </div>
    </div>
  );
}

function CycleWeekPanel({ team, weekMonday, playerProfiles, displayNames, onPrev, onNext, onTeamUpdate }) {
  const [showInfo, setShowInfo] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState(null); // username being edited
  const [editDay1, setEditDay1] = useState("");
  const [editLength, setEditLength] = useState("28");
  const [saving, setSaving] = useState(false);
  const [localTeam, setLocalTeam] = useState(team);

  // keep localTeam in sync if parent team changes
  useEffect(() => { setLocalTeam(team); }, [team]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekMonday, i));
  const DAYS_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const allRoster = (localTeam.roster || []).map((u) => typeof u === "string" ? u : u.username).filter(Boolean);
  const roster = localTeam.sexo === "femenino"
    ? allRoster
    : allRoster.filter((u) => playerProfiles[u]?.sexo === "femenino");

  const openEdit = (username) => {
    const cd = getPlayerCycle(localTeam, username);
    setEditDay1(cd?.cycleDay1 || "");
    setEditLength(String(cd?.cycleLength || 28));
    setEditingPlayer(username);
  };

  const handleSaveCycle = async () => {
    if (!editingPlayer) return;
    setSaving(true);
    try {
      const newCycles = setPlayerCycle(localTeam, editingPlayer, editDay1, Number(editLength) || 28);
      const updated = { ...localTeam, playerCycles: newCycles };
      await saveTeam(updated);
      setLocalTeam(updated);
      if (onTeamUpdate) onTeamUpdate(updated);
      setEditingPlayer(null);
    } catch (e) {
      alert("Error al guardar: " + (e?.message || e));
    } finally { setSaving(false); }
  };

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <button onClick={onPrev} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "6px 12px", cursor: "pointer" }}>←</button>
        <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 14, color: "#c084fc" }}>Ciclo menstrual · semana</div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setShowInfo((v) => !v)} title="Info ciclo" style={{ background: showInfo ? "#2e1a47" : COLORS.panel, border: `1px solid ${showInfo ? "#c084fc" : COLORS.line}`, color: showInfo ? "#c084fc" : COLORS.text, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>ℹ Info</button>
          <button onClick={onNext} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "6px 12px", cursor: "pointer" }}>→</button>
        </div>
      </div>
      {showInfo && (
        <div style={{ marginBottom: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          {CYCLE_WEEKS.map((w) => (
            <div key={w.label} style={{ background: w.bg, border: `1px solid ${w.color}44`, borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 20 }}>{w.emoji}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 15, color: w.color }}>{w.label}</div>
                  <span style={{ fontSize: 10, fontWeight: 700, color: w.color, background: `${w.color}22`, borderRadius: 4, padding: "2px 7px", display: "inline-block", marginTop: 2, textTransform: "capitalize" }}>{w.type}</span>
                </div>
              </div>
              <div style={{ fontSize: 11, color: w.color, fontWeight: 600, marginBottom: 4 }}>{w.fase}</div>
              <div style={{ fontSize: 11, color: COLORS.text, lineHeight: 1.5, marginBottom: 6 }}>{w.metabolismo}</div>
              {w.descripcion && <div style={{ fontSize: 12, color: COLORS.text, lineHeight: 1.6, borderTop: `1px solid ${w.color}22`, paddingTop: 8, marginTop: 4 }}>{w.descripcion}</div>}
            </div>
          ))}
          <div style={{ background: "#422006", border: "1px solid #fde68a44", borderRadius: 12, padding: "14px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontSize: 20 }}>⚡</span>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 15, color: "#fde68a" }}>Pico de Relaxina · D20–22</div>
            </div>
            <div style={{ fontSize: 12, color: COLORS.text, lineHeight: 1.6 }}>Precaución con estiramientos y trabajo de movilidad. La relaxina provoca mayor laxitud articular, aumentando el riesgo de lesión en gestos que requieran estabilidad pasiva. Reducir o evitar trabajos de amplitud máxima y pliometría de alto impacto.</div>
          </div>
        </div>
      )}
      {/* Leyenda semanas */}
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {CYCLE_WEEKS.map((w) => (
          <div key={w.label} style={{ display: "flex", alignItems: "center", gap: 5, background: w.bg, border: `1px solid ${w.color}44`, borderRadius: 8, padding: "4px 10px", fontSize: 11 }}>
            <span>{w.emoji}</span>
            <span style={{ color: w.color, fontWeight: 600 }}>{w.label}</span>
            <span style={{ color: COLORS.text, opacity: 0.7, textTransform: "capitalize" }}>· {w.type}</span>
          </div>
        ))}
        <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#422006", border: "1px solid #fde68a44", borderRadius: 8, padding: "4px 10px", fontSize: 11 }}>
          <span>⚡</span>
          <span style={{ color: "#fde68a", fontWeight: 600 }}>Pico relaxina</span>
          <span style={{ color: COLORS.text, opacity: 0.7 }}>· D20–22</span>
        </div>
      </div>
      {/* Tabla */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr>
              <th style={{ padding: "6px 10px", textAlign: "left", color: COLORS.text, fontWeight: 700, borderBottom: `1px solid ${COLORS.line}`, minWidth: 120 }}>Jugadora</th>
              {days.map((d, i) => (
                <th key={d} style={{ padding: "6px 6px", textAlign: "center", color: COLORS.text, fontWeight: 700, borderBottom: `1px solid ${COLORS.line}`, minWidth: 48 }}>
                  <div>{DAYS_LABELS[i]}</div>
                  <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.6 }}>{d.slice(5).replace("-", "/")}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roster.map((username) => {
              const cycleData = getPlayerCycle(localTeam, username);
              const name = typeof displayNames[username] === "object" ? (displayNames[username]?.displayName || username) : (displayNames[username] || username);
              const isEditing = editingPlayer === username;
              return (
                <React.Fragment key={username}>
                  <tr style={{ borderBottom: isEditing ? "none" : `1px solid ${COLORS.line}22` }}>
                    <td style={{ padding: "6px 10px", minWidth: 120 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ color: COLORS.text, fontWeight: cycleData?.cycleDay1 ? 600 : 400 }}>{name}</span>
                        <button onClick={() => isEditing ? setEditingPlayer(null) : openEdit(username)} style={{ padding: "2px 7px", borderRadius: 5, border: `1px solid ${isEditing ? COLORS.lime : COLORS.line}`, background: isEditing ? `${COLORS.lime}18` : "transparent", color: isEditing ? COLORS.lime : COLORS.text, fontSize: 9, cursor: "pointer", flexShrink: 0 }}>
                          {isEditing ? "✕" : "✎"}
                        </button>
                      </div>
                    </td>
                    {cycleData?.cycleDay1 ? days.map((d) => {
                      const info = getCycleWeek(cycleData.cycleDay1, d, cycleData.cycleLength || 28);
                      if (!info) return <td key={d} style={{ padding: "6px 6px", textAlign: "center", color: COLORS.text, opacity: 0.3, fontSize: 10 }}>–</td>;
                      const w = info.week;
                      const relaxin = isCycleRelaxin(cycleData.cycleDay1, d, cycleData.cycleLength || 28);
                      return (
                        <td key={d} style={{ padding: "4px 4px", textAlign: "center" }}>
                          <div style={{ background: w.bg, border: `1px solid ${w.color}55`, borderRadius: 6, padding: "3px 2px" }}>
                            <div style={{ fontSize: 13, lineHeight: 1.2 }}>{w.emoji}{relaxin ? "⚡" : ""}</div>
                            <div style={{ fontSize: 9, color: w.color, fontWeight: 700 }}>D{info.dayInCycle}</div>
                          </div>
                        </td>
                      );
                    }) : days.map((d) => (
                      <td key={d} style={{ padding: "6px 6px", textAlign: "center", color: COLORS.text, opacity: 0.3, fontSize: 10 }}>–</td>
                    ))}
                  </tr>
                  {isEditing && (
                    <tr style={{ borderBottom: `1px solid ${COLORS.line}22` }}>
                      <td colSpan={8} style={{ padding: "8px 10px" }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", background: COLORS.panelRaised, borderRadius: 8, padding: "10px 12px" }}>
                          <div>
                            <div style={{ fontSize: 10, color: COLORS.text, marginBottom: 4 }}>Día 1 del último sangrado</div>
                            <input type="date" value={editDay1} onChange={(e) => setEditDay1(e.target.value)} style={{ padding: "6px 10px", borderRadius: 7, border: `1px solid ${COLORS.line}`, background: "#1c2128", color: COLORS.text, fontSize: 12, outline: "none" }} />
                          </div>
                          <div>
                            <div style={{ fontSize: 10, color: COLORS.text, marginBottom: 4 }}>Duración ciclo (días)</div>
                            <input type="number" min={21} max={35} value={editLength} onChange={(e) => setEditLength(e.target.value)} style={{ width: 70, padding: "6px 10px", borderRadius: 7, border: `1px solid ${COLORS.line}`, background: "#1c2128", color: COLORS.text, fontSize: 12, outline: "none" }} />
                          </div>
                          <button onClick={handleSaveCycle} disabled={!editDay1 || saving} style={{ padding: "6px 16px", borderRadius: 7, border: "none", background: editDay1 ? COLORS.lime : COLORS.line, color: "#14171c", fontWeight: 700, fontSize: 12, cursor: editDay1 ? "pointer" : "default" }}>
                            {saving ? "..." : "Guardar"}
                          </button>
                          {cycleData?.cycleDay1 && (
                            <button onClick={async () => {
                              setSaving(true);
                              try {
                                const newCycles = setPlayerCycle(localTeam, username, "", 28);
                                const updated = { ...localTeam, playerCycles: { ...newCycles, [username]: null } };
                                await saveTeam(updated);
                                setLocalTeam(updated);
                                if (onTeamUpdate) onTeamUpdate(updated);
                                setEditingPlayer(null);
                              } finally { setSaving(false); }
                            }} style={{ padding: "6px 12px", borderRadius: 7, border: `1px solid #ef4444`, background: "transparent", color: "#ef4444", fontSize: 12, cursor: "pointer" }}>
                              Borrar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        {roster.filter((u) => getPlayerCycle(localTeam, u)?.cycleDay1).length === 0 && !editingPlayer && (
          <div style={{ color: COLORS.text, fontSize: 13, textAlign: "center", padding: "2rem 0", opacity: 0.6 }}>
            Ninguna jugadora tiene el día 1 del ciclo configurado.<br />Pulsa ✎ para editar.
          </div>
        )}
      </div>
    </div>
  );
}

function SessionEditorModal({ date, existing, onClose, onSaveGroup, onSaveInd, onRepeatInd, onDelete, defaultMatchDuration, isTrainingGroup, isIndividualAthlete = false, mesocycles = [], roster: rosterRaw = [], displayNames = {}, defaultTab = "grupo", isEquipo = false, allSessions = [], teamId = "", teamName = "", playerProfiles = {}, coachUsername = "" }) {
  const roster = rosterRaw.map((u) => typeof u === "string" ? u : u.username);
  const [tvOpen, setTvOpen] = useState(false);
  const availableTypes = isTrainingGroup ? GROUP_SESSION_TYPES : SESSION_TYPES;
  const [editorTab, setEditorTab] = useState(defaultTab);

  // ── Grupo ──
  const [sessionType, setSessionType] = useState(existing?.sessionType || availableTypes[0].id);
  const [intensity, setIntensity] = useState(existing ? existing.intensity : "amarillo");
  // La columna "duration" guarda el total del día; aquí se edita cada sesión por separado
  const [duration, setDuration] = useState(existing ? String(Math.max(0, (existing.duration || 0) - (getDoble(existing.description)?.duration || 0))) : "90");
  const parseDesc = (raw) => {
    try {
      const p = JSON.parse(raw || "{}");
      if (p.blocks) return { blocks: p.blocks, doble: p.doble, rivalText: "", rivalPhoto: "", scoreHome: "", scoreAway: "", resultText: "" };
      if (p.rivalText !== undefined) return { blocks: [], doble: p.doble, rivalText: p.rivalText || "", rivalPhoto: p.rivalPhoto || "", scoreHome: p.scoreHome ?? "", scoreAway: p.scoreAway ?? "", resultText: p.resultText || "" };
      if (p.g !== undefined || p.c !== undefined) return { blocks: [{ name: "Gimnasio", duration: "", content: p.g || "" }, { name: "Campo", duration: "", content: p.c || "" }].filter(b => b.content), rivalText: "", rivalPhoto: "", scoreHome: "", scoreAway: "", resultText: "" };
      return { blocks: [], rivalText: "", rivalPhoto: "", scoreHome: "", scoreAway: "", resultText: "" };
    } catch { return { blocks: [], rivalText: raw || "", rivalPhoto: "", scoreHome: "", scoreAway: "", resultText: "" }; }
  };
  const parsed = parseDesc(existing?.description);
  const existingAthleteNote = parsed.blocks.find((b) => b.name === "Nota del atleta") || null;
  const [blocks, setBlocks] = useState(parsed.blocks.filter((b) => b.name !== "Nota del atleta").length > 0 ? parsed.blocks.filter((b) => b.name !== "Nota del atleta") : []);
  const [description, setDescription] = useState(parsed.rivalText);
  const [rivalPhoto, setRivalPhoto] = useState(parsed.rivalPhoto || "");
  const [scoreHome, setScoreHome] = useState(String(parsed.scoreHome ?? ""));
  const [scoreAway, setScoreAway] = useState(String(parsed.scoreAway ?? ""));
  const [resultText, setResultText] = useState(parsed.resultText || "");
  const [isRest, setIsRest] = useState(existing ? !!existing.isRest : false);
  const [allowPlayerNote, setAllowPlayerNote] = useState(existing ? !!existing.allowPlayerNote : false);
  const [extraDates, setExtraDates] = useState([]);
  const isMatch = availableTypes.find((st) => st.id === sessionType)?.isMatch ?? false;

  // ── Individuales ──
  const existingIndividual = existing?.individualSessions || [];
  const [indSessions, setIndSessions] = useState(existingIndividual.length > 0 ? existingIndividual : []);
  const [repeatInd, setRepeatInd] = useState(null); // { indSession, selectedDates[] }
  const [repeatSaving, setRepeatSaving] = useState(false);
  const [repeatDone, setRepeatDone] = useState(false);

  const addIndSession = () => setIndSessions((prev) => [...prev, { id: Date.now(), title: "", intensity: "amarillo", duration: "60", blocks: [], players: [] }]);
  const updateInd = (i, field, val) => setIndSessions((prev) => prev.map((s, idx) => idx === i ? { ...s, [field]: val } : s));
  const removeInd = (i) => setIndSessions((prev) => prev.filter((_, idx) => idx !== i));
  const toggleIndPlayer = (i, username) => setIndSessions((prev) => prev.map((s, idx) => {
    if (idx !== i) return s;
    const players = s.players.includes(username) ? s.players.filter(p => p !== username) : [...s.players, username];
    return { ...s, players };
  }));
  const updateIndBlocks = (i, newBlocks) => setIndSessions((prev) => prev.map((s, idx) => idx === i ? { ...s, blocks: newBlocks } : s));

  // ── Doble sesión ──
  const [hasDoble, setHasDoble] = useState(!!parsed.doble);
  const [doble, setDoble] = useState(() => ({ intensity: parsed.doble?.intensity || "amarillo", duration: String(parsed.doble?.duration ?? "60"), blocks: parsed.doble?.blocks || [] }));
  const updateDoble = (field, val) => setDoble((d) => ({ ...d, [field]: val }));

  // ── Microciclos ──
  const dayOffset = Math.round((new Date(date + "T00:00:00") - new Date(mondayOf(date) + "T00:00:00")) / 86400000);
  const currentMeso = mesocycles.find((m) => date >= m.startDate && date <= m.endDate);
  const mesoOptions = (currentMeso ? [currentMeso] : []).map((m) => {
    const weeks = (m.weeks || []).filter((w) => {
      const target = addDays(w.weekStart, dayOffset);
      return target >= w.weekStart && target <= w.weekEnd && target !== date;
    }).map((w) => ({ targetDate: addDays(w.weekStart, dayOffset), weekIdx: (m.weeks || []).indexOf(w) }));
    return weeks.length > 0 ? { meso: m, weeks } : null;
  }).filter(Boolean);
  const toggleDate = (d) => setExtraDates((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]);

  const handleSessionTypeChange = (id) => {
    setSessionType(id);
    const st = availableTypes.find((s) => s.id === id);
    if (st?.isMatch) {
      if (!isTrainingGroup) setDuration(String(defaultMatchDuration || MATCH_DEFAULT_DURATION));
      setIntensity("rojo+");
    }
  };
  const [saving, setSaving] = useState(false);
  const inputStyle = { width: "100%", padding: "12px 14px", borderRadius: 10, background: "#1c2128", border: "1px solid #2e3640", color: "#eef1f4", fontSize: 15, outline: "none" };

  const handleSaveGroup = async () => {
    setSaving(true);
    try {
      const allBlocks = existingAthleteNote ? [...blocks, existingAthleteNote] : blocks;
      const second = hasDoble && !isRest ? { intensity: doble.intensity, duration: parseInt(doble.duration) || 0, blocks: doble.blocks } : undefined;
      const finalDesc = isMatch
        ? JSON.stringify({ rivalText: description, rivalPhoto, scoreHome: scoreHome !== "" ? scoreHome : undefined, scoreAway: scoreAway !== "" ? scoreAway : undefined, resultText: resultText || undefined, doble: second })
        : JSON.stringify({ blocks: allBlocks, doble: second });
      await onSaveGroup({ sessionType, intensity, duration: (parseInt(duration) || 0) + (second?.duration || 0), description: finalDesc, isRest, isMatch, allowPlayerNote }, extraDates);
      // Auto-sync exercises to global battery
      if (coachUsername && !isMatch) {
        const allEx = [...allBlocks, ...(second?.blocks || [])].flatMap((b) => (b.exercises || []).map((e) => ({ ...e, blockType: b.blockType || b.name || "OTRO" })));
        syncExercisesToBattery(coachUsername, allEx).catch(() => {});
      }
    } finally { setSaving(false); }
  };

  const handleSaveInd = async () => {
    setSaving(true);
    try {
      await onSaveInd(indSessions);
    } finally { setSaving(false); }
  };

  return (
    <DockPanel id="session-editor" title="Sesión" order={0} width={480} pct={0.38} minWidth={320} zIndex={50}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 13, color: COLORS.text, marginBottom: 2 }}>{weekdayLabel(date)}</div>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 20 }}>{fmtDateLong(date)}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setTvOpen(true)} title="Ver plantilla TV" style={{ background: "none", border: `1px solid ${COLORS.line}`, borderRadius: 7, color: COLORS.text, fontSize: 13, cursor: "pointer", padding: "3px 8px" }}>📺</button>
            <button onClick={onClose} style={{ background: "none", border: "none", color: COLORS.textDim, fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "2px 4px" }}>✕</button>
          </div>
        </div>

        {/* TV modal */}
        {tvOpen && (() => {
          const enrichedRoster = roster.map((u) => {
            const prof = playerProfiles[u];
            const dn = displayNames[u];
            return { username: u, displayName: prof?.displayName || dn?.displayName || u, photoUrl: prof?.photoUrl || dn?.photoUrl || null };
          });
          return <SessionTvModal teamId={teamId} teamName={teamName} date={date} sessionType={sessionType} blocks={hasDoble ? [...blocks, ...doble.blocks] : blocks} roster={enrichedRoster} onClose={() => setTvOpen(false)} />;
        })()}

        {/* Pestañas */}
        <div style={{ display: "flex", gap: 4, marginBottom: 18, background: COLORS.panelRaised, borderRadius: 10, padding: 4 }}>
          {["grupo", "doble", "individual"].map((t) => (
            <button key={t} onClick={() => setEditorTab(t)} style={{
              flex: 1, padding: "7px 0", borderRadius: 7, border: "none", fontSize: 12, fontWeight: 600, cursor: "pointer",
              background: editorTab === t ? COLORS.panel : "transparent",
              color: editorTab === t ? COLORS.text : COLORS.textDim,
            }}>{t === "grupo" ? "Sesión de grupo" : t === "doble" ? `Doble sesión${hasDoble ? " ●" : ""}` : isIndividualAthlete ? "Sesión Extra" : "Sesión individual"}</button>
          ))}
        </div>

        {editorTab === "grupo" && (
          <>
            <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
              <span style={{ fontSize: 14 }}>Día de descanso</span>
              <button onClick={() => setIsRest((r) => !r)} style={{ width: 46, height: 26, borderRadius: 13, border: "none", cursor: "pointer", position: "relative", background: isRest ? COLORS.lime : COLORS.panelRaised, transition: "background 0.2s" }}>
                <span style={{ position: "absolute", top: 3, left: isRest ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: isRest ? "#14171c" : COLORS.textFaint, transition: "left 0.2s" }} />
              </button>
            </div>

            {!isRest && (
              <>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Tipo de sesión</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                    {availableTypes.filter((st) => !st.isRest).map((st) => (
                      <button key={st.id} onClick={() => handleSessionTypeChange(st.id)} style={{
                        padding: "8px 4px", borderRadius: 8, border: `1px solid ${sessionType === st.id ? COLORS.lime : COLORS.line}`,
                        background: sessionType === st.id ? COLORS.limeDark : "transparent",
                        color: sessionType === st.id ? COLORS.lime : COLORS.textDim, fontSize: 12, fontWeight: 600, cursor: "pointer",
                      }}>{st.label}</button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Intensidad</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
                    {Object.entries(INTENSITY_LEVELS).filter(([key]) => key !== "descanso").map(([key, val]) => (
                      <button key={key} onClick={() => setIntensity(key)} style={{
                        padding: "8px 4px", borderRadius: 8, border: `1px solid ${intensity === key ? val.color : COLORS.line}`,
                        background: intensity === key ? val.dark : "transparent",
                        color: intensity === key ? val.color : COLORS.textDim, fontSize: 11, fontWeight: 600, cursor: "pointer",
                      }}>{key === "rojo+" && isTrainingGroup ? "Rojo+ (competición)" : val.label}</button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Duración total prevista (m)</div>
                  <input type="number" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} style={inputStyle} />
                </div>
                {isMatch ? (
                  <div style={{ marginBottom: 18 }}>
                    <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>{isTrainingGroup ? "Información Competición" : "Rival"}</div>
                    <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={isTrainingGroup ? "Información de la competición..." : "Nombre del rival..."} style={{ ...inputStyle, marginBottom: 10 }} />
                    {!isTrainingGroup && !isIndividualAthlete && (
                      <>
                        <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Escudo del rival</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                          {rivalPhoto && <img src={rivalPhoto} alt="Escudo rival" style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 8, background: COLORS.panelRaised, padding: 4 }} />}
                          <ImageUploadButton label={rivalPhoto ? "Cambiar escudo" : "+ Añadir escudo"} onUploaded={(dataUrl) => setRivalPhoto(dataUrl)} />
                          {rivalPhoto && <button onClick={() => setRivalPhoto("")} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 10px", fontSize: 12, cursor: "pointer" }}>Quitar</button>}
                        </div>
                        <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Marcador</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 10, color: COLORS.text, marginBottom: 4 }}>Tu equipo</div>
                            <input type="number" inputMode="numeric" min="0" value={scoreHome} onChange={(e) => setScoreHome(e.target.value)} placeholder="—" style={{ ...inputStyle, textAlign: "center" }} />
                          </div>
                          <span style={{ fontSize: 18, color: COLORS.text, marginTop: 18 }}>–</span>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 10, color: COLORS.text, marginBottom: 4 }}>{description || "Rival"}</div>
                            <input type="number" inputMode="numeric" min="0" value={scoreAway} onChange={(e) => setScoreAway(e.target.value)} placeholder="—" style={{ ...inputStyle, textAlign: "center" }} />
                          </div>
                        </div>
                      </>
                    )}
                    {(isTrainingGroup || isIndividualAthlete) && (
                      <>
                        <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Foto de referencia de la competición</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                          {rivalPhoto && <img src={rivalPhoto} alt="Foto competición" style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 8, background: COLORS.panelRaised, padding: 4 }} />}
                          <ImageUploadButton label={rivalPhoto ? "Cambiar foto" : "+ Añadir foto"} onUploaded={(dataUrl) => setRivalPhoto(dataUrl)} />
                          {rivalPhoto && <button onClick={() => setRivalPhoto("")} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 10px", fontSize: 12, cursor: "pointer" }}>Quitar</button>}
                        </div>
                        <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Resultado</div>
                        <input type="text" value={resultText} onChange={(e) => setResultText(e.target.value)} placeholder="Ej: 1.ª posición, medalla de oro..." style={inputStyle} />
                      </>
                    )}
                  </div>
                ) : (
                  <SessionBlocksEditor blocks={blocks} setBlocks={setBlocks} inputStyle={inputStyle} isEquipo={isEquipo} coachUsername={coachUsername} />
                )}
                {mesoOptions.length > 0 && !isMatch && (
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 8, fontWeight: 600 }}>Aplicar también en otros microciclos</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 150, overflowY: "auto" }}>
                      {mesoOptions.map(({ meso, weeks }) => weeks.map(({ targetDate, weekIdx }) => {
                        const checked = extraDates.includes(targetDate);
                        return (
                          <button key={targetDate} onClick={() => toggleDate(targetDate)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 8, border: `1px solid ${checked ? COLORS.lime : COLORS.line}`, background: checked ? COLORS.limeDark : "transparent", cursor: "pointer", textAlign: "left" }}>
                            <span style={{ width: 14, height: 14, borderRadius: 4, border: `2px solid ${checked ? COLORS.lime : COLORS.line}`, background: checked ? COLORS.lime : "transparent", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                              {checked && <span style={{ fontSize: 9, color: "#14171c", fontWeight: 900 }}>✓</span>}
                            </span>
                            <span style={{ fontSize: 12, color: COLORS.text }}>{meso.name} · Microciclo {weekIdx + 1} · {fmtDateShort(targetDate)}</span>
                          </button>
                        );
                      }))}
                    </div>
                  </div>
                )}
              </>
            )}
            {!isRest && isIndividualAthlete && (() => {
              const athleteNoteBlock = parsed.blocks.find((b) => b.name === "Nota del atleta");
              return (
                <>
                  {athleteNoteBlock?.content && (
                    <div style={{ marginBottom: 14, background: COLORS.panelRaised, border: `1px solid ${COLORS.lime}44`, borderRadius: 10, padding: "12px 14px" }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: COLORS.lime, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5 }}>Nota del atleta</div>
                      <div style={{ fontSize: 13, color: COLORS.text, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{athleteNoteBlock.content}</div>
                    </div>
                  )}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18, padding: "12px 14px", background: COLORS.panelRaised, borderRadius: 10 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, color: COLORS.text, fontWeight: 600 }}>Nota del atleta</div>
                      <div style={{ fontSize: 11, color: COLORS.text, marginTop: 2 }}>El atleta podrá añadir un texto sobre el entreno en su calendario</div>
                    </div>
                    <button onClick={() => setAllowPlayerNote((v) => !v)} style={{ width: 46, height: 26, borderRadius: 13, border: "none", cursor: "pointer", position: "relative", background: allowPlayerNote ? COLORS.lime : COLORS.panelRaised, transition: "background 0.2s", flexShrink: 0 }}>
                      <span style={{ position: "absolute", top: 3, left: allowPlayerNote ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: allowPlayerNote ? "#14171c" : COLORS.textFaint, transition: "left 0.2s" }} />
                    </button>
                  </div>
                </>
              );
            })()}
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              {existing && (
                <button onClick={onDelete} style={{ padding: "12px 14px", borderRadius: 12, border: `1px solid ${COLORS.coral}`, background: "transparent", color: COLORS.coral, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Eliminar</button>
              )}
              <button onClick={onClose} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>Cancelar</button>
              <button onClick={handleSaveGroup} disabled={saving} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 15, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
            </>
          </>
        )}

        {editorTab === "doble" && (
          <div>
            {isRest ? (
              <div style={{ fontSize: 13, color: COLORS.text, marginBottom: 14 }}>El día está marcado como descanso. Quita el descanso en “Sesión de grupo” para añadir una segunda sesión.</div>
            ) : !hasDoble ? (
              <button onClick={() => setHasDoble(true)} style={{ width: "100%", padding: "12px 0", borderRadius: 10, border: `1px dashed ${COLORS.lime}`, background: "transparent", color: COLORS.lime, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>➕ Añadir segunda sesión del día</button>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.lime }}>2ª sesión del día</div>
                  <button onClick={() => setHasDoble(false)} style={{ background: "transparent", border: `1px solid ${COLORS.coral}`, color: COLORS.coral, borderRadius: 8, padding: "4px 10px", cursor: "pointer", fontSize: 11 }}>✕ Quitar</button>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Intensidad</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4 }}>
                    {Object.entries(INTENSITY_LEVELS).filter(([key]) => key !== "descanso").map(([key, val]) => (
                      <button key={key} onClick={() => updateDoble("intensity", key)} style={{ padding: "6px 2px", borderRadius: 6, border: `1px solid ${doble.intensity === key ? val.color : COLORS.line}`, background: doble.intensity === key ? val.dark : "transparent", color: doble.intensity === key ? val.color : COLORS.text, fontSize: 10, fontWeight: 600, cursor: "pointer" }}>{val.label}</button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6 }}>Duración de la 2ª sesión (m)</div>
                  <input type="number" inputMode="numeric" value={doble.duration} onChange={(e) => updateDoble("duration", e.target.value)} style={inputStyle} />
                  <div style={{ fontSize: 11, color: COLORS.text, marginTop: 6 }}>Total del día para la carga (RPE × minutos): {(parseInt(duration) || 0) + (parseInt(doble.duration) || 0)} min</div>
                </div>
                <SessionBlocksEditor blocks={doble.blocks} setBlocks={(nb) => setDoble((d) => ({ ...d, blocks: typeof nb === "function" ? nb(d.blocks) : nb }))} inputStyle={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }} isEquipo={isEquipo} coachUsername={coachUsername} />
              </>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <button onClick={onClose} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>Cancelar</button>
              <button onClick={handleSaveGroup} disabled={saving} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 15, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        )}

        {editorTab === "individual" && (
          <div>
            {indSessions.map((s, i) => (
              <div key={s.id || i} style={{ background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.lime }}>Sesión individual {i + 1}</div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => { setRepeatInd({ indSession: s, selectedDates: [] }); setRepeatDone(false); }} style={{ background: "transparent", border: `1px solid ${COLORS.blue}`, color: COLORS.blue, borderRadius: 8, padding: "4px 8px", cursor: "pointer", fontSize: 11 }}>↻ Repetir</button>
                    <button onClick={() => removeInd(i)} style={{ background: "transparent", border: `1px solid ${COLORS.coral}`, color: COLORS.coral, borderRadius: 8, padding: "4px 8px", cursor: "pointer", fontSize: 11 }}>Eliminar</button>
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 5 }}>Título / nombre de sesión</div>
                  <input value={s.title} onChange={(e) => updateInd(i, "title", e.target.value)} placeholder="Ej: Trabajo de fuerza específico..." style={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }} />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 5 }}>Intensidad</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4 }}>
                    {Object.entries(INTENSITY_LEVELS).filter(([key]) => key !== "descanso").map(([key, val]) => (
                      <button key={key} onClick={() => updateInd(i, "intensity", key)} style={{
                        padding: "6px 2px", borderRadius: 6, border: `1px solid ${s.intensity === key ? val.color : COLORS.line}`,
                        background: s.intensity === key ? val.dark : "transparent",
                        color: s.intensity === key ? val.color : COLORS.textDim, fontSize: 10, fontWeight: 600, cursor: "pointer",
                      }}>{val.label}</button>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 5 }}>Duración total prevista (m)</div>
                  <input type="number" value={s.duration} onChange={(e) => updateInd(i, "duration", e.target.value)} style={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }} />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 5 }}>Jugadores / atletas asignados</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {roster.map((username) => {
                      const checked = s.players.includes(username);
                      return (
                        <button key={username} onClick={() => toggleIndPlayer(i, username)} style={{
                          padding: "5px 10px", borderRadius: 8, border: `1px solid ${checked ? COLORS.lime : COLORS.line}`,
                          background: checked ? COLORS.limeDark : "transparent", color: checked ? COLORS.lime : COLORS.text,
                          fontSize: 12, fontWeight: 600, cursor: "pointer",
                        }}>{typeof displayNames[username] === "object" ? (displayNames[username]?.displayName || username) : (displayNames[username] || username)}</button>
                      );
                    })}
                  </div>
                </div>
                <SessionBlocksEditor blocks={s.blocks || []} setBlocks={(newBlocks) => updateIndBlocks(i, typeof newBlocks === "function" ? newBlocks(s.blocks || []) : newBlocks)} inputStyle={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }} isEquipo={isEquipo} />
              </div>
            ))}
            <button onClick={addIndSession} style={{ width: "100%", padding: "10px 0", borderRadius: 10, border: `1px dashed ${COLORS.blue}`, background: "transparent", color: COLORS.blue, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>+ Añadir sesión individual</button>
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <button onClick={onClose} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>Cancelar</button>
              <button onClick={handleSaveInd} disabled={saving} style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: "none", background: COLORS.blue, color: "#fff", fontWeight: 700, fontSize: 15, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        )}

      {repeatInd && (() => {
        const today = todayStr();
        const anchor = mondayOf(date);
        // Build 8 weeks of dates centered around the session date
        const weeks = Array.from({ length: 12 }, (_, wi) => {
          const mon = addDays(anchor, wi * 7 - 14);
          return Array.from({ length: 7 }, (_, di) => addDays(mon, di));
        });
        const toggleDate = (d) => {
          if (d === date) return;
          setRepeatInd((prev) => ({
            ...prev,
            selectedDates: prev.selectedDates.includes(d)
              ? prev.selectedDates.filter((x) => x !== d)
              : [...prev.selectedDates, d],
          }));
        };
        const handleConfirm = async () => {
          if (!repeatInd.selectedDates.length) return;
          setRepeatSaving(true);
          try {
            await onRepeatInd(repeatInd.indSession, repeatInd.selectedDates);
            setRepeatDone(true);
          } catch (e) {
            alert("Error: " + (e?.message || e));
          } finally {
            setRepeatSaving(false);
          }
        };
        return (
          <div style={{ position: "fixed", inset: 0, background: "#000a", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: "22px 20px", width: "100%", maxWidth: 380, maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 16, color: COLORS.text, marginBottom: 4 }}>Repetir sesión individual</div>
              <div style={{ fontSize: 11, color: COLORS.blue, marginBottom: 14 }}>{repeatInd.indSession.title || "Sin título"}</div>
              {repeatDone ? (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <div style={{ fontSize: 36, marginBottom: 8 }}>✓</div>
                  <div style={{ color: COLORS.lime, fontWeight: 700 }}>Sesión repetida en {repeatInd.selectedDates.length} día{repeatInd.selectedDates.length !== 1 ? "s" : ""}</div>
                  <button onClick={() => setRepeatInd(null)} style={{ marginTop: 16, padding: "9px 24px", borderRadius: 9, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, cursor: "pointer" }}>Cerrar</button>
                </div>
              ) : (
                <>
                  <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 10 }}>Selecciona los días donde quieres añadir esta sesión:</div>
                  <div style={{ overflowX: "auto", marginBottom: 14 }}>
                    <table style={{ borderCollapse: "collapse", width: "100%" }}>
                      <thead>
                        <tr>{["L","M","X","J","V","S","D"].map((d) => <th key={d} style={{ fontSize: 10, color: COLORS.text, padding: "2px 0", textAlign: "center", fontWeight: 600 }}>{d}</th>)}</tr>
                      </thead>
                      <tbody>
                        {weeks.map((week, wi) => {
                          const firstOfWeek = week[0];
                          const showMonthLabel = wi === 0 || firstOfWeek.slice(8) <= "07";
                          const monthName = showMonthLabel ? new Date(firstOfWeek + "T12:00:00").toLocaleString("es", { month: "long", year: "numeric" }) : null;
                          return (
                            <>
                              {monthName && (
                                <tr key={`month-${wi}`}>
                                  <td colSpan={7} style={{ paddingTop: wi === 0 ? 0 : 6, paddingBottom: 2 }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: COLORS.lime, textTransform: "capitalize", letterSpacing: 0.5 }}>{monthName}</div>
                                  </td>
                                </tr>
                              )}
                              <tr key={wi}>
                            {week.map((d) => {
                              const isOrigin = d === date;
                              const isSel = repeatInd.selectedDates.includes(d);
                              const isPast = d < today;
                              return (
                                <td key={d} style={{ padding: "2px" }}>
                                  <button
                                    onClick={() => toggleDate(d)}
                                    disabled={isOrigin}
                                    style={{
                                      width: "100%", padding: "5px 2px", borderRadius: 6, border: `1px solid ${isOrigin ? COLORS.lime : isSel ? COLORS.blue : COLORS.line}`,
                                      background: isOrigin ? `${COLORS.lime}30` : isSel ? `${COLORS.blue}30` : "transparent",
                                      color: isOrigin ? COLORS.lime : isPast ? COLORS.text : COLORS.text,
                                      fontSize: 10, cursor: isOrigin ? "default" : "pointer", opacity: isPast && !isOrigin ? 0.5 : 1,
                                      fontWeight: isOrigin || isSel ? 700 : 400,
                                    }}
                                  >{d.slice(8)}</button>
                                </td>
                              );
                            })}
                              </tr>
                            </>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ fontSize: 11, color: COLORS.blue, marginBottom: 12 }}>
                    {repeatInd.selectedDates.length > 0 ? `${repeatInd.selectedDates.length} día${repeatInd.selectedDates.length !== 1 ? "s" : ""} seleccionado${repeatInd.selectedDates.length !== 1 ? "s" : ""}` : "Ningún día seleccionado"}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => setRepeatInd(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
                    <button onClick={handleConfirm} disabled={!repeatInd.selectedDates.length || repeatSaving} style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: "none", background: repeatInd.selectedDates.length ? COLORS.blue : COLORS.line, color: "#fff", fontWeight: 700, cursor: repeatInd.selectedDates.length ? "pointer" : "default" }}>
                      {repeatSaving ? "Guardando..." : "Confirmar"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </DockPanel>
  );
}

export default function CoachCalendarEditor({ team, sessions, onSessionsChange, readOnly = false, displayNames = {}, coachName = "", teamGender = "masculino", playerProfiles = {}, coachUsername: coachUsernameProp = "" }) {
  const [viewMode, setViewMode] = useState("week");
  const [showPdf, setShowPdf] = useState(false);
  const [mesocycles, setMesocycles] = useState([]);
  const [showCopyWeek, setShowCopyWeek] = useState(false);
  const [copyWeekTargetMonday, setCopyWeekTargetMonday] = useState(null);
  const [copySessionDate, setCopySessionDate] = useState(null);
  const [copySessionTargetDate, setCopySessionTargetDate] = useState(null);
  const [copyTeams, setCopyTeams] = useState([]);
  const [copyTarget, setCopyTarget] = useState(null);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copyDone, setCopyDone] = useState(false);

  useEffect(() => {
    import("@/lib/db").then(({ loadMesocycles }) => loadMesocycles(team.teamId).then(setMesocycles));
  }, [team.teamId]);

  useEffect(() => {
    if (!showCopyWeek && !copySessionDate) return;
    getTeamsByCoach(team.coachUsername).then((all) => {
      if (copySessionDate) {
        const others = all.filter((t) => t.teamId !== team.teamId);
        setCopyTeams([{ ...team, _isCurrent: true }, ...others]);
        setCopySessionTargetDate(copySessionDate);
      } else {
        // Week copy: include current team (to copy to a different week)
        setCopyTeams([{ ...team, _isCurrent: true }, ...all.filter((t) => t.teamId !== team.teamId)]);
        setCopyWeekTargetMonday(addDays(weekMonday, 7)); // default: next week
      }
      setCopyTarget(null);
      setCopyDone(false);
    });
  }, [showCopyWeek, copySessionDate, team.coachUsername, team.teamId]);

  const handleCopyWeek = async () => {
    if (!copyTarget || !copyWeekTargetMonday) return;
    setCopyLoading(true);
    try {
      const srcDays = weekDates(weekMonday);
      const tgtDays = weekDates(copyWeekTargetMonday);
      const weekSessions = sessions.filter((s) => srcDays.includes(s.date));
      await Promise.all(weekSessions.map((s) => {
        const dayIdx = srcDays.indexOf(s.date);
        const targetDate = dayIdx >= 0 ? tgtDays[dayIdx] : tgtDays[0];
        return saveSession({ ...s, teamId: copyTarget, date: targetDate, individualSessions: (s.individualSessions || []).map((ind) => ({ ...ind, players: [] })) });
      }));
      if (copyTarget === team.teamId) {
        await onSessionsChange();
        setWeekMonday(copyWeekTargetMonday);
      }
      setCopyDone(true);
    } catch (e) {
      alert("Error al copiar: " + (e?.message || e));
    } finally {
      setCopyLoading(false);
    }
  };

  const handleCopySession = async () => {
    if (!copyTarget || !copySessionDate || !copySessionTargetDate) return;
    setCopyLoading(true);
    try {
      const s = sessions.find((s) => s.date === copySessionDate);
      if (s) await saveSession({ ...s, teamId: copyTarget, date: copySessionTargetDate, individualSessions: (s.individualSessions || []).map((ind) => ({ ...ind, players: [] })) });
      if (copyTarget === team.teamId) {
        await onSessionsChange();
        setWeekMonday(mondayOf(copySessionTargetDate));
        setCopySessionDate(null);
      } else {
        setCopyDone(true);
      }
    } catch (e) {
      alert("Error al copiar: " + (e?.message || e));
    } finally {
      setCopyLoading(false);
    }
  };

  const [weekMonday, setWeekMonday] = useState(mondayOf(todayStr()));
  const [monthAnchor, setMonthAnchor] = useState(firstOfMonth(todayStr()));
  const [editDate, setEditDate] = useState(null);
  const [existingSession, setExistingSession] = useState(null);
  const [viewDetail, setViewDetail] = useState(null);
  const [squadDate, setSquadDate] = useState(null);
  const [sessionChoiceDate, setSessionChoiceDate] = useState(null);
  const [showBattery, setShowBattery] = useState(false);

  // Si hay sesiones pero firstMonday no está fijado, lo fijamos ahora
  useEffect(() => {
    if (!team?.firstMonday && sessions.length > 0) {
      const earliest = sessions.map((s) => mondayOf(s.date)).sort()[0];
      ensureFirstMonday(team, earliest).then(() => onSessionsChange());
    }
  }, [team?.firstMonday, sessions.length]);

  const days = weekDates(weekMonday);
  // Si firstMonday no está en BD todavía, usamos la semana actual como ancla local
  const effectiveFirstMonday = seasonStartFor(team, weekMonday) || mondayOf(todayStr());
  const weekNum = weekNumberFrom(effectiveFirstMonday, weekMonday);
  const today = todayStr();
  const monthCells = useMemo(() => monthGridDates(monthAnchor), [monthAnchor]);

  const sessionByDate = useMemo(() => {
    const map = {};
    sessions.forEach((s) => { map[s.date] = s; });
    return map;
  }, [sessions]);

  const [editDefaultTab, setEditDefaultTab] = useState("grupo");

  const openEditor = (date, defaultTab = "grupo") => {
    if (readOnly) return;
    setEditDate(date);
    setEditDefaultTab(defaultTab);
    setExistingSession(sessionByDate[date] || null);
  };

  const handleSaveGroup = async (groupData, extraDates = []) => {
    if (!editDate) return;
    await ensureFirstMonday(team, weekMonday);
    const allDates = [editDate, ...extraDates];
    await Promise.all(allDates.map(async (d) => {
      const prevInd = sessionByDate[d]?.individualSessions || [];
      await saveSession({ teamId: team.teamId, date: d, ...groupData, individualSessions: prevInd });
      if (!groupData.isRest) {
        await updateRpeDurationForSession(team.teamId, d, groupData.duration);
        await updateRpeSessionTypeForSession(team.teamId, d, groupData.sessionType);
      }
    }));
    await onSessionsChange();
    setEditDate(null);
  };

  const handleSaveInd = async (indSessions) => {
    if (!editDate) return;
    const existing = sessionByDate[editDate];
    if (!existing) {
      await saveSession({ teamId: team.teamId, date: editDate, sessionType: "", intensity: "amarillo", duration: 0, description: "", isRest: false, isMatch: false, individualSessions: indSessions });
    } else {
      await saveSession({ teamId: team.teamId, date: editDate, ...existing, individualSessions: indSessions });
    }
    await onSessionsChange();
    setEditDate(null);
  };

  const handleRepeatInd = async (indSession, targetDates) => {
    await Promise.all(targetDates.map(async (d) => {
      const existing = sessionByDate[d];
      const prevInds = existing?.individualSessions || [];
      const newInd = { ...indSession, id: Date.now() + Math.random(), players: indSession.players || [] };
      const merged = [...prevInds, newInd];
      if (!existing) {
        await saveSession({ teamId: team.teamId, date: d, sessionType: "", intensity: "amarillo", duration: 0, description: "", isRest: false, isMatch: false, individualSessions: merged });
      } else {
        await saveSession({ teamId: team.teamId, date: d, ...existing, individualSessions: merged });
      }
    }));
    await onSessionsChange();
  };

  const handleDelete = async () => {
    if (!editDate) return;
    const existingInd = sessionByDate[editDate]?.individualSessions || [];
    // Siempre borrar RPE y wellness del día al eliminar la sesión de grupo
    await deleteGroupSessionResponses(team.teamId, editDate);
    if (existingInd.length > 0) {
      // Hay individuales — conservar la fila pero vaciar el grupo
      await saveSession({ teamId: team.teamId, date: editDate, sessionType: "", intensity: "amarillo", duration: 0, description: "", isRest: false, isMatch: false, individualSessions: existingInd });
    } else {
      await deleteSession(team.teamId, editDate);
    }
    await onSessionsChange();
    setEditDate(null);
  };

  const DayCell = ({ date, inMonth = true }) => {
    const session = sessionByDate[date];
    const isToday = date === today;
    const intensity = session && !session.isRest ? INTENSITY_LEVELS[session.intensity] : null;
    const MENSTRUAL_PHASES_CAL = [
      { short: "Previa",   emoji: "🌕" },
      { short: "Sangrado", emoji: "🔴" },
      { short: "Post 1",   emoji: "🔥💪" },
      { short: "Post 2",   emoji: "💙" },
    ];
    const mesoColors = mesocycles.filter((m) => m.color && date >= m.startDate && date <= m.endDate).map((m) => m.color);
    const WEEK_TYPE_COLORS = { carga: "#ff9f40", sobrecarga: "#ff5a5f", descarga: "#60a5fa" };
    const weekTypeColor = (() => {
      for (const m of mesocycles) {
        if (date < m.startDate || date > m.endDate) continue;
        const week = (m.weeks || []).find((w) => date >= w.weekStart && date <= w.weekEnd);
        if (week?.type) return WEEK_TYPE_COLORS[week.type] || null;
      }
      return null;
    })();
    const menstrualPhase = (() => {
      for (const m of mesocycles) {
        if (!m.isMenstrual || date < m.startDate || date > m.endDate) continue;
        const weekIdx = (m.weeks || []).findIndex((w) => date >= w.weekStart && date <= w.weekEnd);
        if (weekIdx >= 0) return MENSTRUAL_PHASES_CAL[weekIdx] || MENSTRUAL_PHASES_CAL[MENSTRUAL_PHASES_CAL.length - 1];
      }
      return null;
    })();
    const relaxin = mesocycles.some((m) => {
      if (!m.isMenstrual || date < m.startDate || date > m.endDate) return false;
      const diff = Math.round((new Date(date + "T00:00:00") - new Date(m.startDate + "T00:00:00")) / 86400000) + 1;
      return diff === 20 || diff === 21 || diff === 22;
    });

    return (
      <div style={{
        display: "flex", flexDirection: "column", gap: 4,
        background: COLORS.panel, border: `1px solid ${isToday ? COLORS.lime : COLORS.line}`,
        borderRadius: 10, padding: viewMode === "week" ? "10px 8px" : "6px 6px",
        opacity: inMonth ? 1 : 0.35, cursor: "pointer",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: viewMode === "week" ? 11 : 10, fontWeight: 600, color: isToday ? COLORS.lime : COLORS.text }}>
            {viewMode === "week" ? weekdayLabel(date).slice(0, 3) : new Date(date + "T00:00:00").getDate()}
          </span>
          <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
            {mesoColors.map((c, i) => <span key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: c, display: "inline-block" }} />)}
            {menstrualPhase && <span style={{ fontSize: 8, lineHeight: 1 }} title={menstrualPhase.short}>{menstrualPhase.emoji}</span>}
            {relaxin && <span style={{ fontSize: 8, lineHeight: 1 }} title="Pico de relaxina — cuidado con estiramientos">⚡</span>}
            {viewMode === "week" && <span style={{ fontSize: 10, color: COLORS.text }}>{fmtDateShort(date)}</span>}
            {!readOnly && session && (session.sessionType || session.isRest) && (
              <button onClick={(e) => { e.stopPropagation(); setCopySessionDate(date); }} title="Copiar sesión a otro equipo" style={{ padding: "1px 4px", borderRadius: 4, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 9, cursor: "pointer", lineHeight: 1.4 }}>⧉</button>
            )}
          </div>
        </div>

        {session ? (
          <>
          {(session.sessionType || session.isRest) && (() => {
            const matchInfo = (session.isMatch || session.sessionType === "MD(H)" || session.sessionType === "MD(A)") ? parseMatchDesc(session.description) : null;
            const hasScore = matchInfo && (matchInfo.scoreHome !== "" || matchInfo.scoreAway !== "");
            const hasResult = matchInfo && matchInfo.resultText;
            return (
          <div style={{ borderRadius: 7, overflow: "hidden", background: intensity ? intensity.dark : COLORS.panelRaised }}>
            <div onClick={() => setViewDetail(date)} style={{ padding: "6px 6px", cursor: "pointer", minHeight: 32 }}>
              <div style={{ fontSize: viewMode === "week" ? 12 : 10, fontWeight: 700, color: intensity ? intensity.color : COLORS.textFaint, fontFamily: "'Oswald', sans-serif" }}>
                {session.isRest ? "Descanso" : session.sessionType}
              </div>
              {(team.kind || "equipo") === "equipo" ? (
                <>
                  {matchInfo?.rivalPhoto && <div style={{ display: "flex", justifyContent: "center", marginTop: 4, marginBottom: 2 }}><img src={matchInfo.rivalPhoto} alt="" style={{ width: 28, height: 28, objectFit: "contain", borderRadius: 4 }} /></div>}
                  {matchInfo?.rivalText && <div style={{ fontSize: 9, color: "#f87171", fontWeight: 700, marginTop: 2, wordBreak: "break-word", lineHeight: 1.2 }}>vs {matchInfo.rivalText}</div>}
                  {(() => { const sl = matchInfo ? scoreLabel(matchInfo, session.sessionType) : null; const rc = sl ? scoreResultColor(matchInfo) : null; return sl ? <div style={{ fontSize: 9, color: rc, fontWeight: 700, marginTop: 1 }}>{sl}</div> : null; })()}
                </>
              ) : (
                <>
                  {matchInfo?.rivalText && <div style={{ fontSize: 9, color: "#f87171", fontWeight: 700, marginTop: 2, wordBreak: "break-word", lineHeight: 1.2 }}>{matchInfo.rivalText}</div>}
                  {matchInfo?.rivalPhoto && <div style={{ display: "flex", justifyContent: "center", marginTop: 3, marginBottom: 2 }}><img src={matchInfo.rivalPhoto} alt="" style={{ width: 36, height: 36, objectFit: "contain", borderRadius: 4 }} /></div>}
                  {hasResult && <div style={{ fontSize: 9, color: COLORS.text, fontWeight: 700, marginTop: 1, wordBreak: "break-word", lineHeight: 1.2, textAlign: "center" }}>{matchInfo.resultText}</div>}
                </>
              )}
              {!session.isRest && session.duration > 0 && viewMode === "week" && (
                <div style={{ fontSize: 10, color: intensity ? intensity.color : COLORS.textFaint, opacity: 0.7, marginTop: 2 }}>{session.duration} min</div>
              )}
            </div>
            {!readOnly && viewMode !== "mesociclo" && (session.isMatch || session.sessionType === "MD(H)" || session.sessionType === "MD(A)") && (team.kind || "equipo") === "equipo" && (
              <button
                onClick={(e) => { e.stopPropagation(); setSquadDate(date); }}
                style={{ width: "100%", padding: "4px 2px", background: "#1a2a1a", border: "none", borderTop: `1px solid ${COLORS.lime}44`, color: COLORS.lime, fontSize: 8, fontWeight: 700, cursor: "pointer", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}
              >
                <span style={{ fontSize: 11 }}>📋</span>
                <span style={{ letterSpacing: 0.2, lineHeight: 1.2 }}>Convocatoria</span>
              </button>
            )}
          </div>
            );
          })()}
          {getDoble(session.description) && (
            <div title="Doble sesión" style={{ fontSize: 9, fontWeight: 700, color: COLORS.text, textAlign: "center", background: COLORS.panelRaised, border: `1px solid ${INTENSITY_LEVELS[getDoble(session.description).intensity]?.color || COLORS.line}`, borderRadius: 6, padding: "2px 3px" }}>×2</div>
          )}
          {!session.sessionType && !session.isRest && !readOnly && (
            <div onClick={() => openEditor(date, "grupo")} style={{ display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 7, border: `1px dashed ${COLORS.line}`, height: 28, cursor: "pointer" }}>
              <span style={{ fontSize: 14, color: COLORS.text }}>+</span>
            </div>
          )}
          {(session.individualSessions || []).filter(s => s.title).map((s, idx) => (
            <div key={idx} onClick={(e) => { e.stopPropagation(); openEditor(date, "individual"); }} style={{ borderRadius: 6, padding: "4px 6px", background: COLORS.panelRaised, border: `1px solid ${COLORS.blue}`, cursor: "pointer" }}>
              <div style={{ fontSize: viewMode === "week" ? 10 : 9, fontWeight: 700, color: COLORS.blue, fontFamily: "'Oswald', sans-serif", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.title}</div>
              {viewMode === "week" && s.players?.length > 0 && <div style={{ fontSize: 9, color: COLORS.text, opacity: 0.7, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.players.map(p => { const d = displayNames[p]; return typeof d === "object" ? (d?.displayName || p) : (d || p); }).join(", ")}</div>}
            </div>
          ))}
          </>
        ) : !readOnly ? (
          <div onClick={() => openEditor(date)} style={{ display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 7, border: `1px dashed ${COLORS.line}`, height: 32, cursor: "pointer" }}>
            <span style={{ fontSize: 16, color: COLORS.text }}>+</span>
          </div>
        ) : (
          <div style={{ height: 32 }} />
        )}
        {weekTypeColor && (
          <div style={{ height: 3, borderRadius: 2, background: weekTypeColor, opacity: 0.8 }} />
        )}
      </div>
    );
  };

  return (
    <div>
      {(() => {
        const visibleDates = viewMode === "week" ? days : monthCells.filter((c) => c.inMonth).map((c) => c.date);
        const first = visibleDates[0];
        const last = visibleDates[visibleDates.length - 1];
        const visibleMesos = mesocycles.filter((m) => m.startDate <= last && m.endDate >= first);
        if (visibleMesos.length === 0) return null;

        const WEEK_TYPE_DEFS = [
          { id: "carga", label: "Carga", color: "#ff9f40" },
          { id: "sobrecarga", label: "Sobrecarga", color: "#ff5a5f" },
          { id: "descarga", label: "Descarga", color: "#60a5fa" },
        ];
        const visibleWeekTypes = new Set(visibleDates.flatMap((d) => {
          for (const m of visibleMesos) {
            if (d < m.startDate || d > m.endDate) continue;
            const w = (m.weeks || []).find((w) => d >= w.weekStart && d <= w.weekEnd);
            if (w?.type) return [w.type];
          }
          return [];
        }));

        const ALL_MENSTRUAL = [
          { emoji: "🌕", label: "Semana Previa al Sangrado",  idx: 0 },
          { emoji: "🔴", label: "Semana de Sangrado",         idx: 1 },
          { emoji: "🔥💪", label: "Semana Post Sangrado",       idx: 2 },
          { emoji: "💙", label: "Semana 2ª Post Sangrado",    idx: 3 },
        ];
        const visibleMenstrualIdxs = new Set(visibleDates.flatMap((d) => {
          for (const m of visibleMesos) {
            if (!m.isMenstrual || d < m.startDate || d > m.endDate) continue;
            const idx = (m.weeks || []).findIndex((w) => d >= w.weekStart && d <= w.weekEnd);
            if (idx >= 0) return [Math.min(idx, 3)];
          }
          return [];
        }));
        const visibleMenstrual = ALL_MENSTRUAL.filter((p) => visibleMenstrualIdxs.has(p.idx));

        const hasRelaxin = visibleDates.some((d) =>
          visibleMesos.some((m) => {
            if (!m.isMenstrual || d < m.startDate || d > m.endDate) return false;
            const diff = Math.round((new Date(d + "T00:00:00") - new Date(m.startDate + "T00:00:00")) / 86400000) + 1;
            return diff === 20 || diff === 21 || diff === 22;
          })
        );

        return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 12, padding: "8px 10px", background: COLORS.panelRaised, borderRadius: 10 }}>
          {visibleMesos.map((m) => (
            <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: m.color || COLORS.lime, display: "inline-block", flexShrink: 0 }} />
              <span style={{ fontSize: 10, color: COLORS.text }}>{m.name}</span>
            </div>
          ))}
          {visibleWeekTypes.size > 0 && (
            <>
              <span style={{ color: COLORS.line, fontSize: 10 }}>·</span>
              {WEEK_TYPE_DEFS.filter((t) => visibleWeekTypes.has(t.id)).map((t) => (
                <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 14, height: 3, background: t.color, borderRadius: 2, display: "inline-block" }} />
                  <span style={{ fontSize: 10, color: COLORS.text }}>{t.label}</span>
                </div>
              ))}
            </>
          )}
          {visibleMenstrual.length > 0 && (
            <>
              <span style={{ color: COLORS.line, fontSize: 10 }}>·</span>
              {visibleMenstrual.map((p) => (
                <div key={p.idx} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                  <span style={{ fontSize: 9 }}>{p.emoji}</span>
                  <span style={{ fontSize: 10, color: "#e879f9" }}>{p.label}</span>
                </div>
              ))}
            </>
          )}
          {hasRelaxin && (
            <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
              <span style={{ fontSize: 9 }}>⚡</span>
              <span style={{ fontSize: 10, color: "#fde68a" }}>Pico relaxina</span>
            </div>
          )}
        </div>
        );
      })()}

      <div style={{ display: "flex", gap: 8, marginBottom: 16, alignItems: "center" }}>
        <div style={{ flex: 1, display: "flex", gap: 6, background: COLORS.panelRaised, borderRadius: 10, padding: 4 }}>
          {[{ id: "week", label: "Semanal" }, { id: "month", label: "Mensual" }, { id: "mesociclo", label: "Mesociclo" }, ...((team.sexo === "femenino" || Object.values(playerProfiles).some((p) => p?.sexo === "femenino")) ? [{ id: "ciclo", label: "Ciclo" }] : [])].map((v) => (
            <button key={v.id} onClick={() => setViewMode(v.id)} style={{
              flex: 1, padding: "6px 0", borderRadius: 7, border: "none", fontSize: 12, fontWeight: 600,
              background: viewMode === v.id ? COLORS.panel : "transparent",
              color: viewMode === v.id ? COLORS.text : COLORS.textDim, cursor: "pointer",
            }}>{v.label}</button>
          ))}
        </div>
        {!readOnly && <button onClick={() => setShowCopyWeek(true)} title="Copiar semana a otro equipo" style={{ padding: "7px 12px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 13, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}>⧉ Copiar</button>}
        <button onClick={() => setShowBattery((v) => !v)} title="Batería de ejercicios" style={{ padding: "7px 12px", borderRadius: 9, border: `1px solid ${showBattery ? COLORS.lime : COLORS.line}`, background: showBattery ? COLORS.limeDark : COLORS.panelRaised, color: showBattery ? COLORS.lime : COLORS.text, fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>🏋️ Batería</button>
        <button onClick={() => setShowPdf(true)} title="Exportar PDF" style={{ padding: "7px 12px", borderRadius: 9, border: "none", background: COLORS.lime, color: "#14171c", fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>↓ PDF</button>
      </div>

      {viewMode === "mesociclo" && (() => {
        const WEEK_TYPE_COLORS = { carga: "#ff9f40", sobrecarga: "#ff5a5f", descarga: "#60a5fa" };
        const MesoYearCalendar = () => {
          const [year, setYear] = React.useState(Number(today.slice(0, 4)));
          const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`);
          // Leyenda: mesociclos y tipos de semana presentes en el año
          const mesoLegend = [];
          const seenMeso = new Set();
          const typeLegend = [];
          const seenType = new Set();
          months.forEach((m) => monthGridDates(m).filter((c) => c.inMonth).forEach(({ date }) => {
            mesocycles.forEach((mc) => {
              if (date < mc.startDate || date > mc.endDate) return;
              if (!seenMeso.has(mc.id)) { seenMeso.add(mc.id); mesoLegend.push({ color: mc.color, label: mc.name || "Mesociclo" }); }
              const week = (mc.weeks || []).find((w) => date >= w.weekStart && date <= w.weekEnd);
              if (week?.type && !seenType.has(week.type)) {
                seenType.add(week.type);
                typeLegend.push({ type: week.type, color: WEEK_TYPE_COLORS[week.type], label: week.type.charAt(0).toUpperCase() + week.type.slice(1) });
              }
            });
          }));
          return (
            <div style={{ marginTop: 20 }}>
              {/* Navegación año */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <button onClick={() => setYear((y) => y - 1)} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontSize: 16 }}>←</button>
                <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 20, color: COLORS.lime }}>{year}</div>
                <button onClick={() => setYear((y) => y + 1)} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontSize: 16 }}>→</button>
              </div>
              {/* Leyenda */}
              {(mesoLegend.length > 0 || typeLegend.length > 0) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", alignItems: "center", marginBottom: 14, padding: "8px 12px", background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 10 }}>
                  {mesoLegend.map((m, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: m.color || COLORS.line, flexShrink: 0 }} />
                      <span style={{ fontSize: 11, color: COLORS.text }}>{m.label}</span>
                    </div>
                  ))}
                  {mesoLegend.length > 0 && typeLegend.length > 0 && <span style={{ width: 1, height: 14, background: COLORS.line }} />}
                  {typeLegend.map((t) => (
                    <div key={t.type} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <span style={{ width: 18, height: 4, borderRadius: 2, background: t.color, flexShrink: 0 }} />
                      <span style={{ fontSize: 11, color: COLORS.text }}>{t.label}</span>
                    </div>
                  ))}
                  <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <span style={{ padding: "1px 4px", borderRadius: 3, border: `1px solid ${INTENSITY_LEVELS.naranja?.color || "#f97316"}`, background: INTENSITY_LEVELS.naranja?.dark || "#431407", color: INTENSITY_LEVELS.naranja?.color || "#f97316", fontSize: 8, fontWeight: 700, fontFamily: "'Oswald', sans-serif" }}>MD-3</span>
                    <span style={{ fontSize: 11, color: COLORS.text }}>Entreno (tipo y color intensidad)</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <span style={{ padding: "1px 4px", borderRadius: 3, border: `1px solid ${COLORS.line}`, color: COLORS.text, fontSize: 8, fontWeight: 700, fontFamily: "'Oswald', sans-serif" }}>REST</span>
                    <span style={{ fontSize: 11, color: COLORS.text }}>Descanso</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <span style={{ fontSize: 11 }}>🛡️</span>
                    <span style={{ fontSize: 11, color: COLORS.text }}>Partido</span>
                  </div>
                </div>
              )}
              {/* Grid 12 meses */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 16 }}>
                {months.map((m) => (
                  <div key={m}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: m === firstOfMonth(today) ? COLORS.lime : COLORS.text, textTransform: "capitalize", marginBottom: 5 }}>
                      {monthLabel(m).split(" de")[0]}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 1 }}>
                      {["L","M","X","J","V","S","D"].map((d) => (
                        <div key={d} style={{ textAlign: "center", fontSize: 7, color: COLORS.text, opacity: 0.4, fontWeight: 600, paddingBottom: 2 }}>{d}</div>
                      ))}
                      {monthGridDates(m).map(({ date, inMonth }) => {
                        const meso = mesocycles.find((mc) => date >= mc.startDate && date <= mc.endDate);
                        const week = meso ? (meso.weeks || []).find((w) => date >= w.weekStart && date <= w.weekEnd) : null;
                        const session = sessionByDate[date];
                        const isMatch = !!session?.isMatch;
                        const isRest  = !!session?.isRest;
                        const isTraining = !!session && !isMatch && !isRest;
                        const lvl = isTraining ? (INTENSITY_LEVELS[session.intensity] || INTENSITY_LEVELS.amarillo) : isRest ? INTENSITY_LEVELS.descanso : isMatch ? (INTENSITY_LEVELS[session.intensity] || INTENSITY_LEVELS["rojo+"]) : null;
                        const isToday = date === today;
                        const rivalPhoto = (() => { try { const p = JSON.parse(session?.description || "{}"); return p.rivalPhoto || ""; } catch { return ""; } })();
                        return (
                          <div key={date} onClick={() => !readOnly && setEditDate(date)} title={fmtDateShort(date)}
                            style={{
                              position: "relative", aspectRatio: "1", display: "flex", alignItems: "center", justifyContent: "center",
                              opacity: inMonth ? 1 : 0.2, cursor: !readOnly || session ? "pointer" : "default",
                              background: isToday ? COLORS.lime : meso?.color ? `${meso.color}35` : "transparent",
                              borderRadius: isToday ? "50%" : 2,
                              borderBottom: !isToday && week?.type && WEEK_TYPE_COLORS[week.type] ? `2px solid ${WEEK_TYPE_COLORS[week.type]}` : "2px solid transparent",
                              boxSizing: "border-box", overflow: "hidden",
                            }}>
                            {isMatch && rivalPhoto
                              ? <img src={rivalPhoto} alt="" style={{ width: "70%", height: "70%", objectFit: "contain" }} />
                              : <span style={{ fontSize: 7.5, fontWeight: isToday ? 700 : 400, color: isToday ? COLORS.bg : COLORS.text, position: lvl ? "absolute" : undefined, top: lvl ? 2 : undefined, left: 0, right: 0, textAlign: "center", lineHeight: 1 }}>
                                  {new Date(`${date}T00:00:00`).getDate()}
                                </span>}
                            {lvl && (
                              <span style={{
                                position: "absolute", left: 2, right: 2, bottom: 2, height: "42%",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                borderRadius: 2, border: `1px solid ${lvl.color}`, background: isToday ? COLORS.bg : lvl.dark,
                                color: isRest ? COLORS.text : lvl.color, fontSize: 6, fontWeight: 700, lineHeight: 1,
                                fontFamily: "'Oswald', sans-serif", boxSizing: "border-box", overflow: "hidden",
                              }}>
                                {isRest ? "REST" : session.sessionType || "MD"}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        };
        return (
          <>
            <MesocyclePanel team={team} roster={team.roster || []} displayNames={displayNames} onMesocyclesChange={setMesocycles} readOnly={readOnly} teamGender={teamGender} />
            <MesoWeekInline mesocycles={mesocycles} weekMonday={weekMonday} onMesocyclesChange={setMesocycles} readOnly={true} sjPercentages={team.sjPercentages || null} customTemplates={team.customMesoTemplates || []} />
            <MesoYearCalendar />
          </>
        );
      })()}

      {viewMode === "week" ? (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <button onClick={() => setWeekMonday(addDays(weekMonday, -7))} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 12px", cursor: "pointer" }}>←</button>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 14, color: COLORS.lime }}>
                {weekNum !== null ? `Semana ${weekNum}` : "Elige una semana"}
              </div>
              <div style={{ fontSize: 11, color: COLORS.text }}>{fmtDateLong(days[0])} – {fmtDateLong(days[6])}</div>
            </div>
            <button onClick={() => setWeekMonday(addDays(weekMonday, 7))} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 12px", cursor: "pointer" }}>→</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
            {days.map((date) => {
              const session = sessionByDate[date];
              const isToday = date === today;
              const intensity = session && !session.isRest ? INTENSITY_LEVELS[session.intensity] : null;
              const MENSTRUAL_PHASES_CAL = [{ emoji: "🌕" }, { emoji: "🔴" }, { emoji: "🔥💪" }, { emoji: "💙" }];
              const mesoColors = mesocycles.filter((m) => m.color && date >= m.startDate && date <= m.endDate).map((m) => m.color);
              const weekTypeColor = (() => {
                const WEEK_TYPE_COLORS = { carga: "#ff9f40", sobrecarga: "#ff5a5f", descarga: "#60a5fa" };
                for (const m of mesocycles) {
                  if (date < m.startDate || date > m.endDate) continue;
                  const week = (m.weeks || []).find((w) => date >= w.weekStart && date <= w.weekEnd);
                  if (week?.type) return WEEK_TYPE_COLORS[week.type] || null;
                }
                return null;
              })();
              const menstrualPhase = (() => {
                for (const m of mesocycles) {
                  if (!m.isMenstrual || date < m.startDate || date > m.endDate) continue;
                  const weekIdx = (m.weeks || []).findIndex((w) => date >= w.weekStart && date <= w.weekEnd);
                  if (weekIdx >= 0) return MENSTRUAL_PHASES_CAL[weekIdx] || MENSTRUAL_PHASES_CAL[MENSTRUAL_PHASES_CAL.length - 1];
                }
                return null;
              })();
              const relaxin = mesocycles.some((m) => {
                if (!m.isMenstrual || date < m.startDate || date > m.endDate) return false;
                const diff = Math.round((new Date(date + "T00:00:00") - new Date(m.startDate + "T00:00:00")) / 86400000) + 1;
                return diff === 20 || diff === 21 || diff === 22;
              });
              const indSessions = (session?.individualSessions || []).filter(s => s.title);
              return (
                <div key={date} style={{
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                  background: COLORS.panel, border: `1px solid ${isToday ? COLORS.lime : COLORS.line}`,
                  borderRadius: 10, padding: "0.6rem 0.3rem", minWidth: 0, overflow: "hidden",
                }}>
                  <div style={{ display: "flex", gap: 2, minHeight: 6, alignItems: "center" }}>
                    {mesoColors.map((c, i) => <span key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: c, display: "inline-block" }} />)}
                    {menstrualPhase && <span style={{ fontSize: 8, lineHeight: 1 }}>{menstrualPhase.emoji}</span>}
                    {relaxin && <span style={{ fontSize: 8, lineHeight: 1 }}>⚡</span>}
                    {!readOnly && session && (session.sessionType || session.isRest) && (
                      <button onClick={(e) => { e.stopPropagation(); setCopySessionDate(date); }} title="Copiar sesión a otro equipo" style={{ padding: "1px 4px", borderRadius: 4, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 9, cursor: "pointer", lineHeight: 1.4 }}>⧉</button>
                    )}
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 10, fontWeight: 600, color: isToday ? COLORS.lime : COLORS.text }}>{weekdayLabel(date).slice(0, 3)}</div>
                    <div style={{ fontSize: 9, color: COLORS.text }}>{fmtDateShort(date)}</div>
                  </div>
                  {session && (session.sessionType || session.isRest) ? (() => {
                    const wkMatchInfo = (session.isMatch || session.sessionType === "MD(H)" || session.sessionType === "MD(A)") ? parseMatchDesc(session.description) : null;
                    const wkHasScore = wkMatchInfo && (wkMatchInfo.scoreHome !== "" || wkMatchInfo.scoreAway !== "");
                    return (
                    <div style={{ borderRadius: 6, overflow: "hidden", width: "100%", background: intensity ? intensity.dark : COLORS.panelRaised }}>
                      <div onClick={() => setViewDetail(date)} style={{ padding: "5px 3px", textAlign: "center", cursor: "pointer" }}>
                        <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 11, fontWeight: 600, color: intensity ? intensity.color : COLORS.textFaint }}>{session.isRest ? "Descanso" : session.sessionType}</div>
                        {(team.kind || "equipo") === "equipo" ? (
                          <>
                            {wkMatchInfo?.rivalPhoto && <div style={{ display: "flex", justifyContent: "center", marginTop: 3 }}><img src={wkMatchInfo.rivalPhoto} alt="" style={{ width: 22, height: 22, objectFit: "contain", borderRadius: 3 }} /></div>}
                            {wkMatchInfo?.rivalText && <div style={{ fontSize: 8, color: "#f87171", fontWeight: 700, marginTop: 1, wordBreak: "break-word", lineHeight: 1.2 }}>vs {wkMatchInfo.rivalText}</div>}
                            {(() => { const sl = wkMatchInfo ? scoreLabel(wkMatchInfo, session.sessionType) : null; const rc = sl ? scoreResultColor(wkMatchInfo) : null; return sl ? <div style={{ fontSize: 8, color: rc, fontWeight: 700 }}>{sl}</div> : null; })()}
                          </>
                        ) : (
                          <>
                            {wkMatchInfo?.rivalText && <div style={{ fontSize: 8, color: "#f87171", fontWeight: 700, marginTop: 1, wordBreak: "break-word", lineHeight: 1.2 }}>{wkMatchInfo.rivalText}</div>}
                            {wkMatchInfo?.rivalPhoto && <div style={{ display: "flex", justifyContent: "center", marginTop: 3 }}><img src={wkMatchInfo.rivalPhoto} alt="" style={{ width: 30, height: 30, objectFit: "contain", borderRadius: 3 }} /></div>}
                            {wkMatchInfo?.resultText && <div style={{ fontSize: 8, color: COLORS.text, fontWeight: 700, wordBreak: "break-word", lineHeight: 1.2, textAlign: "center" }}>{wkMatchInfo.resultText}</div>}
                          </>
                        )}
                        {session.duration > 0 && !session.isRest && <div style={{ fontSize: 9, color: intensity ? intensity.color : COLORS.textFaint, opacity: 0.7 }}>{session.duration} min</div>}
                      </div>
                      {!readOnly && (session.isMatch || session.sessionType === "MD(H)" || session.sessionType === "MD(A)") && (team.kind || "equipo") === "equipo" && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setSquadDate(date); }}
                          style={{ width: "100%", padding: "4px 2px", background: "#1a2a1a", border: "none", borderTop: `1px solid ${COLORS.lime}44`, color: COLORS.lime, fontSize: 8, fontWeight: 700, cursor: "pointer", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}
                        >
                          <span style={{ fontSize: 11 }}>📋</span>
                          <span style={{ letterSpacing: 0.2, lineHeight: 1.2 }}>Convocatoria</span>
                        </button>
                      )}
                    </div>
                    );
                  })() : !readOnly ? (
                    <div onClick={() => openEditor(date)} style={{ display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 6, border: `1px dashed ${COLORS.line}`, width: "100%", height: 36, cursor: "pointer" }}>
                      <span style={{ fontSize: 16, color: COLORS.text }}>+</span>
                    </div>
                  ) : (
                    <div style={{ fontSize: 9, color: COLORS.text, padding: "8px 0" }}>—</div>
                  )}
                  {getDoble(session?.description) && (
                    <div title="Doble sesión" style={{ fontSize: 9, fontWeight: 700, color: COLORS.text, textAlign: "center", width: "100%", background: COLORS.panelRaised, border: `1px solid ${INTENSITY_LEVELS[getDoble(session.description).intensity]?.color || COLORS.line}`, borderRadius: 6, padding: "2px 3px" }}>×2</div>
                  )}
                  {indSessions.map((s, i) => (
                    <div key={i} onClick={() => openEditor(date, "individual")} style={{ borderRadius: 6, padding: "4px 3px", textAlign: "center", width: "100%", background: COLORS.panelRaised, border: `1px solid ${COLORS.blue}`, cursor: "pointer" }}>
                      <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 10, fontWeight: 700, color: COLORS.blue, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.title}</div>
                    </div>
                  ))}
                  {weekTypeColor && <div style={{ height: 3, width: "100%", background: weekTypeColor, borderRadius: 2, marginTop: "auto" }} />}
                </div>
              );
            })}
          </div>
        </>
      ) : viewMode === "month" ? (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <button onClick={() => setMonthAnchor(addMonths(monthAnchor, -1))} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 12px", cursor: "pointer" }}>←</button>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 14, color: COLORS.lime, textTransform: "capitalize" }}>{monthLabel(monthAnchor)}</div>
            <button onClick={() => setMonthAnchor(addMonths(monthAnchor, 1))} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 12px", cursor: "pointer" }}>→</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, marginBottom: 6 }}>
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} style={{ textAlign: "center", fontSize: 10, color: COLORS.text, fontWeight: 600 }}>{label.slice(0, 3)}</div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 }}>
            {monthCells.map(({ date, inMonth }) => <DayCell key={date} date={date} inMonth={inMonth} />)}
          </div>
        </>
      ) : null}

      {/* ── Vista ciclo menstrual ────────────────────────────────────── */}
      {viewMode === "ciclo" && (team.sexo === "femenino" || Object.values(playerProfiles).some((p) => p?.sexo === "femenino")) && (
        <CycleWeekPanel
          team={team}
          weekMonday={weekMonday}
          playerProfiles={playerProfiles}
          displayNames={displayNames}
          onPrev={() => setWeekMonday(addDays(weekMonday, -7))}
          onNext={() => setWeekMonday(addDays(weekMonday, 7))}
          onTeamUpdate={() => {}}
        />
      )}

      {/* ── Editor microciclo activo ─────────────────────────────────── */}
      {viewMode !== "mesociclo" && viewMode !== "ciclo" && (
        <MesoWeekInline
          mesocycles={mesocycles}
          weekMonday={weekMonday}
          onMesocyclesChange={setMesocycles}
          readOnly={true}
          sjPercentages={team.sjPercentages || null}
          customTemplates={team.customMesoTemplates || []}
        />
      )}

      {/* Diálogo Ver / Editar sesión */}
      {sessionChoiceDate && (() => {
        const choiceSess = sessionByDate[sessionChoiceDate];
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 150, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={() => setSessionChoiceDate(null)}>
            <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: "20px 22px", minWidth: 240, maxWidth: 320, width: "100%" }} onClick={(e) => e.stopPropagation()}>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 16, color: COLORS.text, marginBottom: 4 }}>
                {choiceSess?.sessionType || "Sesión"} · {fmtDateLong(sessionChoiceDate)}
              </div>
              <div style={{ fontSize: 12, color: COLORS.text, opacity: 0.6, marginBottom: 18 }}>{weekdayLabel(sessionChoiceDate)}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <button onClick={() => { setViewDetail(sessionChoiceDate); setSessionChoiceDate(null); }} style={{ padding: "12px 0", borderRadius: 10, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>👁 Ver sesión</button>
                {!readOnly && <button onClick={() => { openEditor(sessionChoiceDate); setSessionChoiceDate(null); }} style={{ padding: "12px 0", borderRadius: 10, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>✎ Editar</button>}
                <button onClick={() => setSessionChoiceDate(null)} style={{ padding: "10px 0", borderRadius: 10, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontSize: 13, cursor: "pointer" }}>✕ Cancelar</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Panel batería desde planificación */}
      {showBattery && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1.5rem", zIndex: 60 }} onClick={(e) => { if (e.target === e.currentTarget) setShowBattery(false); }}>
          <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, width: "100%", maxWidth: 900, maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <ExerciseBatteryPanel coachUsername={coachUsernameProp || team.coachUsername || ""} onClose={() => setShowBattery(false)} />
          </div>
        </div>
      )}

      {editDate && (
        <SessionEditorModal
          key={editDate}
          date={editDate}
          existing={existingSession}
          onClose={() => setEditDate(null)}
          onSaveGroup={handleSaveGroup}
          onSaveInd={handleSaveInd}
          onRepeatInd={handleRepeatInd}
          onDelete={handleDelete}
          defaultTab={editDefaultTab}
          defaultMatchDuration={team.defaultMatchDuration}
          isTrainingGroup={team.isTrainingGroup || false}
          isIndividualAthlete={(team.kind || "equipo") === "individual"}
          isEquipo={(team.kind || "equipo") === "equipo"}
          mesocycles={mesocycles}
          roster={team.roster || []}
          displayNames={displayNames}
          allSessions={sessions}
          teamId={team.id || ""}
          teamName={team.name || ""}
          playerProfiles={playerProfiles}
          coachUsername={coachUsernameProp || team.coachUsername || ""}
        />
      )}
      {viewDetail && sessionByDate[viewDetail] && (
        <SessionDetailModal date={viewDetail} session={sessionByDate[viewDetail]} onClose={() => setViewDetail(null)} onEdit={!readOnly ? () => { openEditor(viewDetail); setViewDetail(null); } : undefined} isEquipo={(team.kind || "equipo") === "equipo"} />
      )}
      {squadDate && (
        <SquadModal
          team={team}
          date={squadDate}
          roster={team.roster || []}
          displayNames={displayNames}
          onClose={() => setSquadDate(null)}
          onSaved={() => { setSquadDate(null); onSessionsChange?.(); }}
        />
      )}
      {showPdf && (
        <CalendarPdfExport
          team={team}
          sessions={sessions}
          mesocycles={mesocycles}
          currentWeekMonday={weekMonday}
          currentMonthAnchor={monthAnchor}
          currentMesoId={mesocycles[0]?.id}
          coachName={coachName}
          displayNames={displayNames}
          onClose={() => setShowPdf(false)}
          isEquipo={(team.kind || "equipo") === "equipo"}
        />
      )}

      {showCopyWeek && (
        <div style={{ position: "fixed", inset: 0, background: "#0009", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "24px 22px", width: "100%", maxWidth: 380 }}>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 17, color: COLORS.text, marginBottom: 4 }}>Copiar semana</div>
            <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 16 }}>
              {fmtDateLong(weekDates(weekMonday)[0])} – {fmtDateLong(weekDates(weekMonday)[6])}
            </div>
            {copyDone ? (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>✓</div>
                <div style={{ color: COLORS.lime, fontWeight: 700, fontSize: 14 }}>Semana copiada</div>
                <button onClick={() => setShowCopyWeek(false)} style={{ marginTop: 16, padding: "9px 24px", borderRadius: 9, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, cursor: "pointer" }}>Cerrar</button>
              </div>
            ) : (
              <>
                <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 8, fontWeight: 600 }}>Equipo destino:</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14, maxHeight: 180, overflowY: "auto" }}>
                  {copyTeams.map((t) => (
                    <button key={t.teamId} onClick={() => setCopyTarget(t.teamId)} style={{ padding: "10px 14px", borderRadius: 9, border: `2px solid ${copyTarget === t.teamId ? COLORS.lime : COLORS.line}`, background: copyTarget === t.teamId ? `${COLORS.lime}18` : COLORS.panelRaised, color: COLORS.text, fontWeight: copyTarget === t.teamId ? 700 : 400, fontSize: 13, cursor: "pointer", textAlign: "left" }}>
                      {t.name}
                      <span style={{ fontSize: 10, color: t._isCurrent ? COLORS.lime : COLORS.text, marginLeft: 6, opacity: t._isCurrent ? 1 : 0.6 }}>{t._isCurrent ? "este equipo" : (t.kind || "equipo")}</span>
                    </button>
                  ))}
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6, fontWeight: 600 }}>Semana destino (lunes):</div>
                  <input
                    type="date"
                    value={copyWeekTargetMonday || ""}
                    onChange={(e) => setCopyWeekTargetMonday(e.target.value ? mondayOf(e.target.value) : null)}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 13, boxSizing: "border-box" }}
                  />
                  {copyWeekTargetMonday && <div style={{ fontSize: 11, color: COLORS.text, opacity: 0.6, marginTop: 4 }}>{fmtDateLong(copyWeekTargetMonday)} – {fmtDateLong(addDays(copyWeekTargetMonday, 6))}</div>}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setShowCopyWeek(false)} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
                  <button onClick={handleCopyWeek} disabled={!copyTarget || !copyWeekTargetMonday || copyLoading} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: "none", background: (copyTarget && copyWeekTargetMonday) ? COLORS.lime : COLORS.line, color: "#14171c", fontWeight: 700, cursor: (copyTarget && copyWeekTargetMonday) ? "pointer" : "default" }}>
                    {copyLoading ? "Copiando..." : "Copiar"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {copySessionDate && (
        <div style={{ position: "fixed", inset: 0, background: "#0009", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "24px 22px", width: "100%", maxWidth: 380 }}>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 17, color: COLORS.text, marginBottom: 4 }}>Copiar sesión</div>
            <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 16 }}>{fmtDateLong(copySessionDate)}</div>
            {copyDone ? (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>✓</div>
                <div style={{ color: COLORS.lime, fontWeight: 700, fontSize: 14 }}>Sesión copiada</div>
                <button onClick={() => setCopySessionDate(null)} style={{ marginTop: 16, padding: "9px 24px", borderRadius: 9, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, cursor: "pointer" }}>Cerrar</button>
              </div>
            ) : (
              <>
                <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 8, fontWeight: 600 }}>Selecciona el equipo destino:</div>
                {copyTeams.length === 0 ? (
                  <div style={{ fontSize: 12, color: COLORS.text, padding: "12px 0" }}>No tienes otros equipos.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18, maxHeight: 240, overflowY: "auto" }}>
                    {copyTeams.map((t) => (
                      <button key={t.teamId} onClick={() => setCopyTarget(t.teamId)} style={{ padding: "10px 14px", borderRadius: 9, border: `2px solid ${copyTarget === t.teamId ? COLORS.lime : COLORS.line}`, background: copyTarget === t.teamId ? `${COLORS.lime}18` : COLORS.panelRaised, color: COLORS.text, fontWeight: copyTarget === t.teamId ? 700 : 400, fontSize: 13, cursor: "pointer", textAlign: "left" }}>
                        {t.name}
                        <span style={{ fontSize: 10, color: t._isCurrent ? COLORS.lime : COLORS.text, marginLeft: 6, opacity: t._isCurrent ? 1 : 0.6 }}>{t._isCurrent ? "este equipo" : (t.kind || "equipo")}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 12, color: COLORS.text, marginBottom: 6, fontWeight: 600 }}>Fecha destino:</div>
                  <input
                    type="date"
                    value={copySessionTargetDate || ""}
                    onChange={(e) => setCopySessionTargetDate(e.target.value)}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 13, boxSizing: "border-box" }}
                  />
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setCopySessionDate(null)} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
                  <button onClick={handleCopySession} disabled={!copyTarget || !copySessionTargetDate || copyLoading} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: "none", background: (copyTarget && copySessionTargetDate) ? COLORS.lime : COLORS.line, color: "#14171c", fontWeight: 700, cursor: (copyTarget && copySessionTargetDate) ? "pointer" : "default" }}>
                    {copyLoading ? "Copiando..." : "Copiar"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
