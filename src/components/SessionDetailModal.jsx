"use client";
import { useState, Fragment } from "react";
import { COLORS, INTENSITY_LEVELS } from "@/lib/constants";
import { weekdayLabel, fmtDateLong, getDoble } from "@/lib/utils";
import { saveSession } from "@/lib/db";
import StatusPill from "./StatusPill";
import SessionTvModal from "./SessionTvModal";

const ATHLETE_NOTE_BLOCK_NAME = "Nota del atleta";

function IndSessionCard({ s, compact = false }) {
  const intens = INTENSITY_LEVELS[s.intensity] || INTENSITY_LEVELS["amarillo"];
  const blocks = s.blocks || [];
  return (
    <div style={{ background: COLORS.panelRaised, border: `1px solid ${intens.color}44`, borderRadius: 10, padding: compact ? "8px 10px" : "12px 14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: compact ? 12 : 14, color: intens.color }}>{s.title}</div>
        {s.duration > 0 && <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.7 }}>{s.duration} min</div>}
      </div>
      {s.players?.length > 0 && <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.7, marginBottom: compact ? 0 : 6 }}>{s.players.join(", ")}</div>}
      {!compact && blocks.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
          {blocks.map((b, i) => (
            <div key={i} style={{ fontSize: 11, color: COLORS.text }}>· {b.name || b.title || `Bloque ${i + 1}`}{b.duration ? ` (${b.duration} min)` : ""}</div>
          ))}
        </div>
      )}
    </div>
  );
}
const STRENGTH_BLOCK_TYPES = ["FUERZA", "HIIT", "EMOM", "AMRAP", "MOVEMENT PREP", "METABÓLICO"];

function getBlocks(description) {
  try {
    const p = JSON.parse(description || "{}");
    if (p.blocks) return p.blocks;
  } catch {}
  return [];
}

export default function SessionDetailModal({ date, session, onClose, onEdit, user, refreshData, isEquipo = false, embedded = false, tv = null }) {
  const intensity = session.isRest ? INTENSITY_LEVELS["descanso"] : (INTENSITY_LEVELS[session.intensity] || INTENSITY_LEVELS["amarillo"]);

  const existingBlocks = getBlocks(session.description);
  const existingNoteBlock = existingBlocks.find((b) => b.name === ATHLETE_NOTE_BLOCK_NAME);
  const [note, setNote] = useState(existingNoteBlock?.content || "");
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);

  const indSessions = (session.individualSessions || []).filter((s) => s.title);
  const [indView, setIndView] = useState("single"); // "single" | "grid"
  const [indIdx, setIndIdx] = useState(0);
  const [tvOpen, setTvOpen] = useState(false);
  const doble = getDoble(session.description);
  const tvBlocks = [...existingBlocks, ...(doble?.blocks || [])].filter((b) => b.name !== ATHLETE_NOTE_BLOCK_NAME);

  const handleSaveNote = async () => {
    setSavingNote(true);
    try {
      const otherBlocks = existingBlocks.filter((b) => b.name !== ATHLETE_NOTE_BLOCK_NAME);
      const newBlocks = note.trim()
        ? [...otherBlocks, { name: ATHLETE_NOTE_BLOCK_NAME, duration: "", content: note.trim() }]
        : otherBlocks;
      let previous = {};
      try { previous = JSON.parse(session.description || "{}"); } catch {}
      const newDescription = JSON.stringify({ ...previous, blocks: newBlocks });
      await saveSession({ ...session, description: newDescription });
      if (refreshData) await refreshData();
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 2000);
    } catch (e) { console.error(e); }
    finally { setSavingNote(false); }
  };

  const renderContent = (description = session.description) => {
    if (!description) return null;
    let parsed = null;
    try { parsed = JSON.parse(description); } catch {}

    // Partido / competición: texto plano (legacy) o JSON con rivalText/rivalPhoto
    if (!parsed || typeof parsed !== "object") {
      return (
        <div style={{ background: COLORS.panelRaised, borderRadius: 10, padding: "12px 14px", fontSize: 13, color: COLORS.text, marginBottom: 18 }}>
          <div style={{ fontSize: 11, color: COLORS.text, fontWeight: 600, marginBottom: 4 }}>Rival</div>
          <div>{description}</div>
        </div>
      );
    }
    if (parsed.rivalText !== undefined || parsed.rivalPhoto !== undefined) {
      return (
        <div style={{ background: COLORS.panelRaised, borderRadius: 10, padding: "12px 14px", marginBottom: 18, display: "flex", alignItems: "center", gap: 14 }}>
          {parsed.rivalPhoto && <img src={parsed.rivalPhoto} alt="Escudo rival" style={{ width: 56, height: 56, objectFit: "contain", borderRadius: 8, background: COLORS.panel, padding: 4, flexShrink: 0 }} />}
          <div>
            <div style={{ fontSize: 11, color: COLORS.text, fontWeight: 600, marginBottom: 4 }}>Rival</div>
            {parsed.rivalText && <div style={{ fontSize: 14, fontWeight: 700, color: COLORS.text }}>{parsed.rivalText}</div>}
          </div>
        </div>
      );
    }

    // Nuevo formato con bloques
    if (parsed.blocks) {
      const blocks = parsed.blocks.filter((b) => (b.name || b.content) && b.name !== ATHLETE_NOTE_BLOCK_NAME);
      if (blocks.length === 0) return null;
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
          {blocks.map((b, i) => (
            <div key={i} style={{ background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, borderRadius: 10, padding: "12px 14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: b.content ? 8 : 0 }}>
                <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 14, color: COLORS.text }}>{b.name || `Bloque ${i + 1}`}</div>
                {b.duration && <div style={{ fontSize: 11, color: COLORS.lime, fontWeight: 600 }}>{b.duration} min</div>}
              </div>
              {b.content && <div style={{ fontSize: 13, color: COLORS.text, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{b.content}</div>}
              {b.exercises?.length > 0 && STRENGTH_BLOCK_TYPES.includes(b.blockType || b.name) && (
                <div style={{ marginTop: 10, overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                    <thead>
                      <tr style={{ background: COLORS.bg || "#14171c" }}>
                        {["#", "Ejercicio", "Series", "Reps", "Intensidad", "Recup."].map((h) => (
                          <th key={h} style={{ padding: "4px 7px", textAlign: "left", color: COLORS.text, fontWeight: 700, borderBottom: `1px solid ${COLORS.line}` }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.exercises.map((ex, ei) => (
                        <Fragment key={ex.id || ei}>
                          <tr key={ex.id || ei} style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                            <td style={{ padding: "4px 7px", color: "#a78bfa", fontWeight: 700 }}>E{ei + 1}</td>
                            <td style={{ padding: "4px 7px" }}>
                              {ex.videoUrl ? (
                                <a href={ex.videoUrl} target="_blank" rel="noreferrer" style={{ color: "#a78bfa", fontWeight: 700, textDecoration: "underline" }}>{ex.name}</a>
                              ) : (
                                <span style={{ color: COLORS.text }}>{ex.name}</span>
                              )}
                            </td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{ex.series}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{ex.repeticiones}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{ex.intensidad}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{ex.recuperacion}</td>
                          </tr>
                          {ex.videoUrl && (
                            <tr key={`${ex.id || ei}-video`} style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                              <td colSpan={6} style={{ padding: "4px 7px" }}>
                                <a href={ex.videoUrl} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: "#a78bfa" }}>Ver vídeo</a>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {b.tasks?.length > 0 && (
                <div style={{ marginTop: 10, overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                    <thead>
                      <tr style={{ background: COLORS.bg || "#14171c" }}>
                        {["#", "Nombre", "T. trabajo", "T. descanso", "Espacio", "Área rel."].map((h) => (
                          <th key={h} style={{ padding: "4px 7px", textAlign: "left", color: COLORS.text, fontWeight: 700, borderBottom: `1px solid ${COLORS.line}` }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.tasks.map((t, ti) => (
                        <Fragment key={t.id || ti}>
                          <tr key={t.id || ti} style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                            <td style={{ padding: "4px 7px", color: COLORS.lime, fontWeight: 700 }}>T{ti + 1}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{t.name}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{t.workTime}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{t.restTime}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{t.space}</td>
                            <td style={{ padding: "4px 7px", color: COLORS.text }}>{t.relativeArea}</td>
                          </tr>
                          {t.imageBase64 && (
                            <tr key={`${t.id || ti}-img`} style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                              <td colSpan={6} style={{ padding: "6px 7px" }}>
                                <img src={t.imageBase64} alt={`Tarea ${ti + 1}`} style={{ maxWidth: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 6 }} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      );
    }

    // Formato antiguo gimnasio/campo
    if (parsed.g !== undefined || parsed.c !== undefined) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
          {parsed.g && (
            <div style={{ background: COLORS.panelRaised, borderRadius: 10, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: COLORS.text, marginBottom: 4 }}>Gimnasio</div>
              <div style={{ fontSize: 13, color: COLORS.text }}>{parsed.g}</div>
            </div>
          )}
          {parsed.c && (
            <div style={{ background: COLORS.panelRaised, borderRadius: 10, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: COLORS.text, marginBottom: 4 }}>Entreno de campo</div>
              <div style={{ fontSize: 13, color: COLORS.text }}>{parsed.c}</div>
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const inner = (
      <div style={{
        background: COLORS.panel, border: embedded ? "none" : `1px solid ${COLORS.line}`, borderRadius: embedded ? 0 : 16,
        padding: "1.5rem", width: "100%", maxWidth: embedded ? "100%" : 420, maxHeight: embedded ? "none" : "85vh", overflowY: embedded ? "visible" : "auto",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 13, color: COLORS.text, marginBottom: 2 }}>{weekdayLabel(date)}</div>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 18 }}>{fmtDateLong(date)}</div>
          </div>
          {!embedded && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
              {onEdit && <button onClick={onEdit} style={{ padding: "6px 14px", borderRadius: 20, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><span>✏️</span> Editar</button>}
              <button onClick={onClose} style={{ padding: "6px 10px", borderRadius: 20, border: `1px solid ${COLORS.line}`, background: "transparent", color: COLORS.text, fontWeight: 700, fontSize: 15, cursor: "pointer", lineHeight: 1 }}>✕</button>
            </div>
          )}
        </div>
        <div style={{
          background: intensity.dark, borderRadius: 10, padding: "12px 14px", marginBottom: 14,
          display: "flex", justifyContent: "space-between", alignItems: "center",
        }}>
          <span style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 18, color: intensity.color }}>{session.isRest ? "Descanso" : session.sessionType}</span>
          <StatusPill label={intensity.label} color={intensity.color} bg="transparent" />
        </div>
        {!session.isRest && session.duration > 0 && (
          <div style={{ fontSize: 13, color: COLORS.text, marginBottom: 14 }}>Duración total: <strong style={{ color: COLORS.text }}>{session.duration} min</strong></div>
        )}
        {tv && tvBlocks.length > 0 && (
          <button onClick={() => setTvOpen(true)} style={{ width: "100%", marginBottom: 14, padding: "11px 0", borderRadius: 10, border: `1px solid ${COLORS.lime}`, background: COLORS.limeDark, color: COLORS.lime, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>📺 Ver en modo TV</button>
        )}
        {tvOpen && (
          <SessionTvModal teamId={tv.teamId} teamName={tv.teamName} date={date} sessionType={session.sessionType || ""} blocks={tvBlocks} roster={tv.roster} myUsername={tv.myUsername} onClose={() => setTvOpen(false)} />
        )}
        {doble && <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.lime, marginBottom: 8 }}>1ª SESIÓN</div>}
        {renderContent()}
        {doble && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: INTENSITY_LEVELS[doble.intensity]?.color || COLORS.lime }}>2ª SESIÓN</div>
              {doble.duration > 0 && <div style={{ fontSize: 11, color: COLORS.text }}>{doble.duration} min</div>}
            </div>
            {renderContent(JSON.stringify({ blocks: doble.blocks || [] }))}
          </>
        )}

        {/* Nota del atleta editable (solo para el propio atleta) */}
        {session.allowPlayerNote && user && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: COLORS.text, marginBottom: 4 }}>Nota del atleta</div>
            <div style={{ fontSize: 11, color: COLORS.text, marginBottom: 8 }}>Tu preparador/a te pide que añadas información sobre esta sesión.</div>
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value); setNoteSaved(false); }}
              placeholder="Escribe aquí tus sensaciones u observaciones..."
              rows={4}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 10, background: COLORS.panelRaised, border: `1px solid ${COLORS.lime}`, color: COLORS.text, fontSize: 14, fontFamily: "'Inter', sans-serif", resize: "vertical", outline: "none", boxSizing: "border-box" }}
            />
            <button onClick={handleSaveNote} disabled={savingNote} style={{ marginTop: 8, width: "100%", padding: "11px 0", borderRadius: 10, border: "none", background: noteSaved ? COLORS.limeDark : COLORS.lime, color: noteSaved ? COLORS.lime : "#14171c", fontWeight: 700, fontSize: 14, cursor: savingNote ? "default" : "pointer" }}>
              {savingNote ? "Guardando..." : noteSaved ? "✓ Guardado" : "Guardar nota"}
            </button>
          </div>
        )}

        {/* Sesiones individuales */}
        {indSessions.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.text, textTransform: "uppercase", letterSpacing: 0.5 }}>Sesiones individuales ({indSessions.length})</div>
              {indSessions.length > 1 && (
                <div style={{ display: "flex", gap: 4 }}>
                  <button onClick={() => setIndView("single")} style={{ padding: "3px 8px", borderRadius: 6, border: `1px solid ${indView === "single" ? COLORS.lime : COLORS.line}`, background: indView === "single" ? COLORS.limeDark : "transparent", color: indView === "single" ? COLORS.lime : COLORS.text, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>1×1</button>
                  <button onClick={() => setIndView("grid")} style={{ padding: "3px 8px", borderRadius: 6, border: `1px solid ${indView === "grid" ? COLORS.lime : COLORS.line}`, background: indView === "grid" ? COLORS.limeDark : "transparent", color: indView === "grid" ? COLORS.lime : COLORS.text, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>⊞ Grid</button>
                </div>
              )}
            </div>
            {indView === "single" ? (
              <div>
                {indSessions.length > 1 && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <button onClick={() => setIndIdx((i) => Math.max(0, i - 1))} disabled={indIdx === 0} style={{ background: "none", border: "none", color: indIdx > 0 ? COLORS.lime : COLORS.line, fontSize: 20, cursor: indIdx > 0 ? "pointer" : "default", padding: "0 8px" }}>‹</button>
                    <span style={{ fontSize: 11, color: COLORS.text }}>{indIdx + 1} / {indSessions.length}</span>
                    <button onClick={() => setIndIdx((i) => Math.min(indSessions.length - 1, i + 1))} disabled={indIdx === indSessions.length - 1} style={{ background: "none", border: "none", color: indIdx < indSessions.length - 1 ? COLORS.lime : COLORS.line, fontSize: 20, cursor: indIdx < indSessions.length - 1 ? "pointer" : "default", padding: "0 8px" }}>›</button>
                  </div>
                )}
                <IndSessionCard s={indSessions[Math.min(indIdx, indSessions.length - 1)]} />
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
                {indSessions.slice(0, 4).map((s, i) => <IndSessionCard key={i} s={s} compact />)}
              </div>
            )}
          </div>
        )}

        {/* Nota del atleta solo lectura (para el entrenador: cuando no hay user = vista coach, o user distinto del atleta) */}
        {!user && note && (
          <div style={{ marginBottom: 16, background: COLORS.panelRaised, border: `1px solid ${COLORS.lime}44`, borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: COLORS.lime, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5 }}>Nota del atleta</div>
            <div style={{ fontSize: 13, color: COLORS.text, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{note}</div>
          </div>
        )}
      </div>
  );

  if (embedded) return inner;

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex",
      alignItems: "center", justifyContent: "center", padding: "1.5rem", zIndex: 50,
    }}>
      {inner}
    </div>
  );
}
