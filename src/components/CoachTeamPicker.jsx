"use client";
import { useState, useEffect, useCallback } from "react";
import { COLORS, TEAM_KINDS, DEFAULT_POSITIONS, INTENSITY_LEVELS } from "@/lib/constants";
import { genTeamCode, todayStr } from "@/lib/utils";
import { inputStyle, primaryBtn, ghostBtn } from "@/lib/utils";
import { getTeam, saveTeam, getTeamIdByCode, saveUser, getSession, countUnreadMessages } from "@/lib/db";
import SessionDetailModal from "./SessionDetailModal";
import { SPORTS, SPORT_EMOJIS } from "@/lib/pitchPositions";
import TopBar from "./TopBar";
import Avatar from "./Avatar";
import ImageUploadButton from "./ImageUploadButton";

// Nombres de los bloques de la sesión (van dentro de description, en JSON)
function sessionSummary(description) {
  let parsed = null;
  try { parsed = JSON.parse(description || "{}"); } catch { /* texto plano */ }
  const names = (blocks, prefix) => (blocks || [])
    .filter((b) => b.name !== "Nota del atleta" && (b.name || b.content || b.exercises?.length || b.tasks?.length))
    .map((b, i) => prefix + (b.name || b.blockType || `Bloque ${i + 1}`));
  const lines = [...names(parsed?.blocks, ""), ...names(parsed?.doble?.blocks, "2ª · ")];
  if (!lines.length && parsed?.rivalText) lines.push(`vs ${parsed.rivalText}`);
  return lines;
}

function SessionTypeBadge({ type, fallbackColor }) {
  const matchMap = { "MD": "#ef4444", "MD(H)": "#ef4444", "MD(A)": "#ef4444" };
  const color = matchMap[type] || fallbackColor || COLORS.lime;
  const label = type || "Sesión";
  return <span style={{ fontSize: 10, fontWeight: 700, color, background: color + "22", borderRadius: 5, padding: "2px 6px" }}>{label}</span>;
}

export default function CoachTeamPicker({ user, onUserUpdate, onEnterTeam, onLogout }) {
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [todaySessions, setTodaySessions] = useState({});
  const [sessionModal, setSessionModal] = useState(null); // { teamIdx, teamsWithSession }
  const [creating, setCreating] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [editingPositionsTeamId, setEditingPositionsTeamId] = useState(null);
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamKind, setNewTeamKind] = useState("equipo");
  const [error, setError] = useState("");
  const [unread, setUnread] = useState({});

  const teamIds = user.team_ids || user.teamIds || [];

  const loadTeams = useCallback(async () => {
    setLoading(true);
    const loaded = await Promise.all(teamIds.map((id) => getTeam(id)));
    const validTeams = loaded.filter(Boolean);
    setTeams(validTeams);
    // Load today's sessions for all teams
    const today = todayStr();
    const sessEntries = await Promise.all(validTeams.map(async (t) => [t.teamId, await getSession(t.teamId, today)]));
    setTodaySessions(Object.fromEntries(sessEntries.filter(([, s]) => s)));
    setLoading(false);
    const counts = await Promise.all(validTeams.map(async (t) => [t.teamId, await countUnreadMessages(t.teamId)]));
    setUnread(Object.fromEntries(counts));
  }, [JSON.stringify(teamIds)]);

  useEffect(() => { loadTeams(); }, [loadTeams]);

  const handleCreateTeam = async () => {
    if (!newTeamName.trim()) { setError("Ponle un nombre a tu equipo o grupo."); return; }
    setError("");
    try {
      let code = genTeamCode();
      for (let i = 0; i < 5; i++) {
        const exists = await getTeamIdByCode(code);
        if (!exists) break;
        code = genTeamCode();
      }
      const teamId = `team_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const team = { teamId, code, name: newTeamName.trim(), kind: newTeamKind, coachUsername: user.username, createdAt: Date.now(), roster: [] };
      await saveTeam(team);
      const newTeamIds = [...teamIds, teamId];
      const updatedUser = { ...user, team_ids: newTeamIds, teamIds: newTeamIds };
      await saveUser(updatedUser);
      onUserUpdate(updatedUser);
      setNewTeamName("");
      setNewTeamKind("equipo");
      setCreating(false);
      await loadTeams();
    } catch (e) {
      setError(e?.message || "No se pudo crear el equipo. Revisa la conexión con Supabase.");
    }
  };

  const handleMove = async (teamId, dir) => {
    const ids = teams.map((t) => t.teamId);
    const idx = ids.indexOf(teamId);
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= ids.length) return;
    [ids[idx], ids[newIdx]] = [ids[newIdx], ids[idx]];
    const updatedUser = { ...user, team_ids: ids, teamIds: ids };
    await saveUser(updatedUser);
    onUserUpdate(updatedUser);
    setTeams((prev) => {
      const next = [...prev];
      [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
      return next;
    });
  };

  const handleUpdateKind = async (teamId, kind) => {
    const team = await getTeam(teamId);
    if (!team) return;
    await saveTeam({ ...team, kind, isTrainingGroup: kind === "grupo" });
    await loadTeams();
  };

  const handleUpdateName = async (teamId) => {
    if (!editingName.trim()) return;
    const team = await getTeam(teamId);
    if (!team) return;
    await saveTeam({ ...team, name: editingName.trim() });
    await loadTeams();
  };

  const handleUpdateCrest = async (teamId, crestUrl) => {
    const team = await getTeam(teamId);
    if (!team) return;
    await saveTeam({ ...team, crestUrl });
    await loadTeams();
  };

  const handleUpdateSport = async (teamId, sport) => {
    const team = await getTeam(teamId);
    if (!team) return;
    await saveTeam({ ...team, sport: sport || null });
    await loadTeams();
  };

  const handleSavePositions = async (teamId, positions) => {
    const team = await getTeam(teamId);
    if (!team) return;
    await saveTeam({ ...team, positions });
    setEditingPositionsTeamId(null);
    await loadTeams();
  };

  return (
    <div style={{ minHeight: "100vh", padding: "2rem 1.25rem 3rem", maxWidth: 480, margin: "0 auto" }}>
      <TopBar title="Tus equipos" rightSlot={
        <button onClick={onLogout} style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 13px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer" }}><svg width="14" height="14" viewBox="0 0 512 512" fill={COLORS.lime}><path d="M320 64H80C62 64 48 78 48 96v320c0 18 14 32 32 32h240c18 0 32-14 32-32v-80h-48v64H96V112h208v64h48V96c0-18-14-32-32-32z"/><path d="M456 234l-92-92-34 34 50 50H192v48h188l-50 50 34 34 92-92c9-9 9-24 0-32z"/></svg> Salir</button>
      } />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, margin: "18px 0 22px" }}>
        <Avatar name={user.display_name || user.displayName} photoUrl={user.photo_url || user.photoUrl} size={64} />
        <div style={{ fontSize: 14, color: COLORS.text }}>Hola, {user.display_name || user.displayName}</div>
        <ImageUploadButton label="Cambiar mi foto" onUploaded={async (dataUrl) => {
          const updated = { ...user, photo_url: dataUrl, photoUrl: dataUrl };
          await saveUser(updated);
          onUserUpdate(updated);
        }} />
      </div>

      {/* Carrusel sesiones de hoy */}
      {!loading && Object.keys(todaySessions).length > 0 && (() => {
        const matchTypeColors = { "MD": "#ef4444", "MD(H)": "#ef4444", "MD(A)": "#ef4444" };
        const teamsWithSession = teams.filter((t) => {
          const s = todaySessions[t.teamId];
          return s && !s.isRest && s.sessionType !== "Libre";
        });
        const today = todayStr();
        return (
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: COLORS.text, opacity: 0.5, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}>Sesión de hoy</div>
            <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 6 }}>
              {teamsWithSession.map((t, idx) => {
                const sess = todaySessions[t.teamId];
                const kindDef = TEAM_KINDS[t.kind || "equipo"];
                const blocks = sessionSummary(sess.description);
                const sessIntensity = sess.intensity || sess.individualSessions?.[0]?.intensity;
                const typeColor = matchTypeColors[sess.sessionType] || INTENSITY_LEVELS[sessIntensity]?.color || COLORS.lime;
                return (
                  <div key={t.teamId}
                    onClick={() => setSessionModal({ teamIdx: idx, teamsWithSession, today })}
                    style={{ flexShrink: 0, width: 220, background: COLORS.panel, border: `1px solid ${typeColor}66`, borderRadius: 14, padding: "12px 14px", cursor: "pointer", transition: "border-color 0.2s" }}
                    onMouseEnter={(e) => e.currentTarget.style.borderColor = typeColor}
                    onMouseLeave={(e) => e.currentTarget.style.borderColor = typeColor + "66"}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                      <Avatar name={t.name} photoUrl={t.crestUrl} size={28} square />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</div>
                        <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.5 }}>{kindDef.label}</div>
                      </div>
                      {sess.sessionType && <SessionTypeBadge type={sess.sessionType} fallbackColor={typeColor} />}
                    </div>
                    {blocks.length > 0 ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        {blocks.slice(0, 3).map((b, i) => (
                          <div key={i} style={{ fontSize: 10, color: COLORS.text, opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {b}</div>
                        ))}
                        {blocks.length > 3 && <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.4 }}>+{blocks.length - 3} más</div>}
                      </div>
                    ) : (
                      <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.4 }}>Sin bloques</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Modal detalle sesión con navegación entre equipos */}
      {sessionModal && (() => {
        const { teamIdx, teamsWithSession, today } = sessionModal;
        const team = teamsWithSession[teamIdx];
        const sess = todaySessions[team.teamId];
        const hasPrev = teamIdx > 0;
        const hasNext = teamIdx < teamsWithSession.length - 1;
        return (
          <div style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", flexDirection: "column" }}>
            {/* Backdrop */}
            <div onClick={() => setSessionModal(null)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.75)" }} />
            {/* Modal container */}
            <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", height: "100%", maxWidth: 480, margin: "0 auto", width: "100%", padding: "16px 0 0" }}>
              {/* Equipo header + navegación */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 16px 10px", flexShrink: 0 }}>
                <button onClick={() => setSessionModal((m) => ({ ...m, teamIdx: m.teamIdx - 1 }))} disabled={!hasPrev} style={{ background: "none", border: "none", color: hasPrev ? COLORS.lime : "transparent", fontSize: 22, cursor: hasPrev ? "pointer" : "default", padding: "4px 8px", lineHeight: 1 }}>‹</button>
                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8 }}>
                  <Avatar name={team.name} photoUrl={team.crestUrl} size={28} square />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.text }}>{team.name}</div>
                    <div style={{ fontSize: 10, color: COLORS.text, opacity: 0.5 }}>{teamIdx + 1} de {teamsWithSession.length}</div>
                  </div>
                </div>
                <button onClick={() => setSessionModal((m) => ({ ...m, teamIdx: m.teamIdx + 1 }))} disabled={!hasNext} style={{ background: "none", border: "none", color: hasNext ? COLORS.lime : "transparent", fontSize: 22, cursor: hasNext ? "pointer" : "default", padding: "4px 8px", lineHeight: 1 }}>›</button>
                <button onClick={() => setSessionModal(null)} style={{ background: "none", border: "none", color: COLORS.text, fontSize: 20, cursor: "pointer", padding: "4px 6px", lineHeight: 1 }}>✕</button>
              </div>
              {/* Session detail (scrollable) */}
              <div style={{ flex: 1, overflowY: "auto" }}>
                <SessionDetailModal
                  date={today}
                  session={sess}
                  onClose={() => setSessionModal(null)}
                  isEquipo={(team.kind || "equipo") === "equipo"}
                  embedded
                />
              </div>
            </div>
          </div>
        );
      })()}

      {loading ? (
        <div style={{ color: COLORS.text, textAlign: "center", fontSize: 14 }}>Cargando equipos...</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 22 }}>
          {teams.map((t, idx) => {
            const kindDef = TEAM_KINDS[t.kind || "equipo"];
            return (
              <div key={t.teamId} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "1rem 1.1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button onClick={() => onEnterTeam(t.teamId)} style={{ background: "none", border: "none", color: COLORS.text, textAlign: "left", cursor: "pointer", flex: 1, display: "flex", alignItems: "center", gap: 10 }}>
                    <Avatar name={t.name} photoUrl={t.crestUrl} size={36} square />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 16, display: "flex", alignItems: "center", gap: 7 }}>
                        {t.name}
                        {unread[t.teamId] > 0 && (
                          <span title={`${unread[t.teamId]} mensajes sin leer`} style={{ background: "#e53e3e", color: "#fff", fontSize: 10, fontWeight: 800, borderRadius: 999, minWidth: 18, height: 18, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px", lineHeight: 1, flexShrink: 0 }}>
                            {unread[t.teamId]}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: COLORS.text, marginTop: 3 }}>
                        {kindDef.label} · {(t.roster || []).length} {(t.roster || []).length === 1 ? kindDef.memberLabel : kindDef.memberLabelPlural}
                      </div>
                    </div>
                  </button>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, marginRight: 8 }}>
                    <button onClick={() => handleMove(t.teamId, -1)} disabled={idx === 0} style={{ background: "none", border: "none", cursor: idx === 0 ? "default" : "pointer", color: idx === 0 ? COLORS.line : COLORS.lime, fontSize: 14, lineHeight: 1, padding: "2px 4px" }}>▲</button>
                    <button onClick={() => handleMove(t.teamId, 1)} disabled={idx === teams.length - 1} style={{ background: "none", border: "none", cursor: idx === teams.length - 1 ? "default" : "pointer", color: idx === teams.length - 1 ? COLORS.line : COLORS.lime, fontSize: 14, lineHeight: 1, padding: "2px 4px" }}>▼</button>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 14, color: COLORS.lime, letterSpacing: "0.05em" }}>{t.code}</div>
                    <button onClick={() => { const next = editingTeamId === t.teamId ? null : t.teamId; setEditingTeamId(next); if (next) setEditingName(t.name); }} style={{ background: "none", border: "none", color: COLORS.text, fontSize: 11, cursor: "pointer", marginTop: 2 }}>Editar</button>
                  </div>
                </div>
                {editingTeamId === t.teamId && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${COLORS.line}` }}>
                    {/* Cambiar nombre */}
                    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                      <input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        placeholder={t.name}
                        style={{ ...inputStyle, flex: 1, fontSize: 13, padding: "8px 12px" }}
                      />
                    </div>
                    {/* Cambiar tipo */}
                    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                      {Object.entries(TEAM_KINDS).map(([key, def]) => (
                        <button key={key} onClick={() => handleUpdateKind(t.teamId, key)} style={{
                          flex: 1, padding: "8px 0", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
                          background: (t.kind || "equipo") === key ? COLORS.panelRaised : "transparent",
                          border: `1px solid ${(t.kind || "equipo") === key ? COLORS.lime : COLORS.line}`,
                          color: (t.kind || "equipo") === key ? COLORS.text : COLORS.textDim,
                        }}>{def.label}</button>
                      ))}
                    </div>
                    {/* Deporte (solo para equipos) */}
                    {(t.kind || "equipo") === "equipo" && (
                      <div style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 11, color: COLORS.text, opacity: 0.6, marginBottom: 6 }}>Deporte</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                          {SPORTS.map((s) => (
                            <button key={s} onClick={() => handleUpdateSport(t.teamId, t.sport === s ? null : s)} style={{ padding: "5px 10px", borderRadius: 7, border: `1px solid ${t.sport === s ? COLORS.lime : COLORS.line}`, background: t.sport === s ? COLORS.limeDark : "transparent", color: t.sport === s ? COLORS.lime : COLORS.text, fontSize: 11, fontWeight: t.sport === s ? 700 : 400, cursor: "pointer" }}>
                              {SPORT_EMOJIS[s] || ""} {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8 }}>
                      <ImageUploadButton label={(t.kind || "equipo") === "equipo" ? "Cambiar escudo" : "Cambiar foto"} onUploaded={(dataUrl) => handleUpdateCrest(t.teamId, dataUrl)} />
                      {(t.kind || "equipo") === "equipo" && (
                        <button onClick={() => setEditingPositionsTeamId(t.teamId)} style={{ background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 12, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                          Editar posiciones
                        </button>
                      )}
                    </div>
                    <button
                      onClick={async () => {
                        // Tipo, deporte y foto se guardan al tocarlos; aquí se guarda el nombre y se cierra.
                        if (editingName.trim() && editingName.trim() !== t.name) await handleUpdateName(t.teamId);
                        setEditingTeamId(null);
                      }}
                      style={{ width: "100%", marginTop: 14, padding: "11px 0", borderRadius: 10, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
                    >
                      💾 Guardar
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {teams.length === 0 && (
            <div style={{ color: COLORS.text, fontSize: 14, textAlign: "center", padding: "1rem 0" }}>Aún no tienes ningún equipo creado.</div>
          )}
        </div>
      )}

      {creating ? (
        <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: "1.1rem" }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            {Object.entries(TEAM_KINDS).map(([key, def]) => (
              <button key={key} onClick={() => setNewTeamKind(key)} style={{
                flex: 1, padding: "10px 0", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
                background: newTeamKind === key ? COLORS.panelRaised : "transparent",
                border: `1px solid ${newTeamKind === key ? COLORS.lime : COLORS.line}`,
                color: newTeamKind === key ? COLORS.text : COLORS.textDim,
              }}>{def.label}</button>
            ))}
          </div>
          <input placeholder={newTeamKind === "grupo" ? "Nombre del grupo (ej. Fondo Élite)" : newTeamKind === "individual" ? "Nombre del atleta (ej. Carlos López)" : "Nombre del equipo (ej. Lobos Sub-19)"} value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)} style={inputStyle} autoFocus />
          {error && <div style={{ color: COLORS.coral, fontSize: 13, marginTop: 8 }}>{error}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={() => { setCreating(false); setError(""); }} style={{ ...ghostBtn, flex: 1 }}>Cancelar</button>
            <button onClick={handleCreateTeam} style={{ ...primaryBtn(false), flex: 1 }}>Crear</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setCreating(true)} style={ghostBtn}>+ Crear nuevo equipo o grupo</button>
      )}

      {editingPositionsTeamId && (
        <PositionsEditorModal
          team={teams.find((t) => t.teamId === editingPositionsTeamId)}
          onClose={() => setEditingPositionsTeamId(null)}
          onSave={(positions) => handleSavePositions(editingPositionsTeamId, positions)}
        />
      )}
    </div>
  );
}

function PositionsEditorModal({ team, onClose, onSave }) {
  const inputStyle = { width: "100%", padding: "12px 14px", borderRadius: 10, background: "#1c2128", border: "1px solid #2e3640", color: "#eef1f4", fontSize: 15, outline: "none" };
  const [positions, setPositions] = useState(team && team.positions ? team.positions : DEFAULT_POSITIONS);
  const [newPosition, setNewPosition] = useState("");

  const handleAdd = () => {
    const trimmed = newPosition.trim();
    if (!trimmed || positions.includes(trimmed)) return;
    setPositions((p) => [...p, trimmed]);
    setNewPosition("");
  };
  const handleRemove = (pos) => setPositions((p) => p.filter((x) => x !== pos));

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1.5rem", zIndex: 50 }}>
      <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: "1.5rem", width: "100%", maxWidth: 400, maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: 18, marginBottom: 6 }}>Posiciones de {team ? team.name : ""}</div>
        <p style={{ fontSize: 12, color: COLORS.text, marginTop: 0, marginBottom: 16 }}>Ajusta la lista según el deporte de este equipo.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
          {positions.map((pos) => (
            <div key={pos} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: COLORS.panelRaised, borderRadius: 10, padding: "8px 12px" }}>
              <span style={{ fontSize: 14 }}>{pos}</span>
              <button onClick={() => handleRemove(pos)} style={{ background: "none", border: "none", color: COLORS.coral, fontSize: 12, cursor: "pointer" }}>Quitar</button>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 22 }}>
          <input placeholder="Nueva posición (ej. Base, Ala-pívot...)" value={newPosition}
            onChange={(e) => setNewPosition(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            style={{ ...inputStyle, flex: 1 }} />
          <button onClick={handleAdd} style={{ width: "auto", padding: "10px 16px", borderRadius: 12, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>Añadir</button>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "13px 0", borderRadius: 12, fontWeight: 600, fontSize: 14, background: "transparent", border: `1px solid ${COLORS.line}`, color: COLORS.text, cursor: "pointer" }}>Cancelar</button>
          <button onClick={() => onSave(positions)} style={{ flex: 1, padding: "13px 0", borderRadius: 12, border: "none", background: COLORS.lime, color: "#14171c", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>Guardar</button>
        </div>
      </div>
    </div>
  );
}
