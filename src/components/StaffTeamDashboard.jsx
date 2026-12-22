"use client";
import { useState, useEffect, useCallback } from "react";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { COLORS, TEAM_KINDS, INTENSITY_LEVELS } from "@/lib/constants";
import { todayStr, latestEntryForPlayer, addDays, weightedWellnessScore, acwr, acwrStatus, sessionLoad, fmtDateLong } from "@/lib/utils";
import { getTeam, saveTeam, loadTeamWellness, loadTeamRpe, loadTeamSessions, loadPlayerPhysicalHistory, getUsersDisplayNames, getAllPlayerProfiles } from "@/lib/db";
import TopBar from "./TopBar";
import Avatar from "./Avatar";
import PlayerCard from "./PlayerCard";
import StaffPlayerDetail from "./StaffPlayerDetail";
import CoachCalendarEditor from "./CoachCalendarEditor";
import MessagesTab from "./MessagesTab";
import CoachPhysicalDataTab, { CustomMetricEditor } from "./CoachPhysicalDataTab";
import PhysicalQuadrantSection from "./PhysicalQuadrantSection";
import { ProgressView } from "./PhysicalBulk";
import LoadControlPanel from "./LoadControlPanel";
import MonthlyLoadPanel from "./MonthlyLoadPanel";
import TeamAveragesPanel, { ColorLegend } from "./TeamAveragesPanel";
import SessionDetailModal from "./SessionDetailModal";
import ExportDataModal from "./ExportDataModal";
import HelpPanel from "./HelpPanel";
import PrintableReportModal from "./PrintableReportModal";
import SettingsPanel from "./SettingsPanel";
import SquadModal from "./SquadModal";
import SquadTab from "./SquadTab";
import HiitPrescriptorModal from "./HiitPrescriptorModal";
import SpacesCalculatorModal from "./SpacesCalculatorModal";
import InjuryIndexPanel from "./InjuryIndexPanel";
import ReadaptacionPanel from "./ReadaptacionPanel";

function PhysicalTab({ teamWithPhotos, allPhysical, onTeamUpdate, onDataSaved, playerProfiles, initialPlayer = null, readOnly = false }) {
  const [physTab, setPhysTab] = useState("datos");
  const [selectedPlayer, setSelectedPlayer] = useState(initialPlayer);

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 18, background: COLORS.panelRaised, borderRadius: 10, padding: 4 }}>
        {[{ id: "datos", label: "Datos físicos" }, { id: "evolucion", label: "📈 Evolución" }, { id: "cuadrante", label: "Cuadrante" }].map((t) => (
          <button key={t.id} onClick={() => setPhysTab(t.id)} style={{
            flex: 1, padding: "8px 0", borderRadius: 7, border: "none", fontSize: 12, fontWeight: 600,
            background: physTab === t.id ? COLORS.panel : "transparent",
            color: COLORS.text, cursor: "pointer",
          }}>{t.label}</button>
        ))}
      </div>
      {physTab === "datos" && <CoachPhysicalDataTab team={teamWithPhotos} onTeamUpdate={readOnly ? null : onTeamUpdate} playerProfiles={playerProfiles} selectedPlayer={selectedPlayer} onSelectPlayer={setSelectedPlayer} allPhysical={allPhysical} onDataSaved={onDataSaved} readOnly={readOnly} />}
      {physTab === "evolucion" && <ProgressView team={teamWithPhotos} allPhysical={allPhysical} />}
      {physTab === "cuadrante" && <PhysicalQuadrantSection team={teamWithPhotos} physicalEntries={allPhysical} onTeamUpdate={readOnly ? null : onTeamUpdate} />}
    </div>
  );
}

export default function StaffTeamDashboard({ user, teamId, onBack, onLogout, readOnly = false }) {
  const [team, setTeam] = useState(null);
  const [wellness, setWellness] = useState([]);
  const [rpe, setRpe] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [allPhysical, setAllPhysical] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("resumen");
  const [resumenSubTab, setResumenSubTab] = useState("medias");
  const [planSubTab, setPlanSubTab] = useState("calendario");
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [showExport, setShowExport] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showPrint, setShowPrint] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [displayNames, setDisplayNames] = useState({});
  const [playerProfiles, setPlayerProfiles] = useState({});
  const [playerSort, setPlayerSort] = useState("nombre");
  const [showSessionDetail, setShowSessionDetail] = useState(false);
  const [checkinModal, setCheckinModal] = useState(null);
  const [squadDate, setSquadDate] = useState(null);
  const [tool, setTool] = useState(null); // "hiit" | "spaces" | "injury"
  const [physicalPlayer, setPhysicalPlayer] = useState(null); // jugador abierto desde Plantilla
  const isNarrow = useMediaQuery("(max-width: 480px)");
  const isMid = useMediaQuery("(max-width: 768px)");

  const refreshData = useCallback(async () => {
    const [t, w, r, s] = await Promise.all([getTeam(teamId), loadTeamWellness(teamId), loadTeamRpe(teamId), loadTeamSessions(teamId)]);
    setTeam(t);
    setWellness(w);
    setRpe(r);
    setSessions(s);
    setUnreadCount([...w, ...r].filter((e) => e.comment && !e.commentRead).length);
    const [names, profiles] = await Promise.all([
      t?.roster?.length ? getUsersDisplayNames(t.roster, teamId) : Promise.resolve({}),
      getAllPlayerProfiles(teamId),
    ]);
    setDisplayNames(names);
    setPlayerProfiles(profiles);
    if (t && t.roster) {
      const physicals = await Promise.all(t.roster.map((username) => loadPlayerPhysicalHistory(teamId, username)));
      setAllPhysical(physicals.flat());
    }
  }, [teamId]);

  useEffect(() => { (async () => { await refreshData(); setLoading(false); })(); }, [refreshData]);

  const handleTeamUpdate = useCallback(async (updated) => {
    const safeRoster = (updated.roster || []).map((u) => typeof u === "string" ? u : u.username);
    setTeam({ ...updated, roster: safeRoster });
    await saveTeam(updated);
    await refreshData();
  }, [refreshData]);

  if (loading || !team) {
    return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: COLORS.text }}>Cargando equipo...</div>;
  }

  const kindDef = TEAM_KINDS[team.kind || "equipo"];
  const roster = (team.roster || []).map((u) => typeof u === "string" ? u : u.username);
  const enrichedRosterForTeam = roster.map((username) => {
    const prof = playerProfiles[username];
    const dn = displayNames[username];
    const latestW = latestEntryForPlayer(wellness, username);
    const latestR = latestEntryForPlayer(rpe, username);
    const nameFromEntries = latestW?.displayName || latestR?.displayName;
    return {
      username,
      displayName: nameFromEntries || prof?.displayName || dn?.displayName || username,
      photoUrl: prof?.photoUrl || dn?.photoUrl || null,
      position: prof?.position || dn?.position || null,
      sexo: prof?.sexo || null,
      joinedAt: dn?.joinedAt || null,
    };
  });
  const teamWithPhotos = { ...team, roster: enrichedRosterForTeam };
  const todaySession = sessions.find((s) => s.date === todayStr() && !s.isRest);

  // Compute effective gender for label adaptation
  const teamKind = team.kind || "equipo";
  const teamGender = (() => {
    if (teamKind === "equipo") return team.sexo || "masculino";
    // grupo or individual: derive from player profiles
    const sexos = roster.map((u) => playerProfiles[u]?.sexo).filter(Boolean);
    if (sexos.length === 0) return "masculino";
    if (sexos.every((s) => s === "femenino")) return "femenino";
    if (teamKind === "individual") return sexos[0] || "masculino";
    if (sexos.some((s) => s === "masculino") && sexos.some((s) => s === "femenino")) return "mixto";
    return "masculino";
  })();

  const viewerUsername = user?.username || "";
  const viewerPerms = readOnly ? ((team.viewerPermissions || {})[viewerUsername] || {}) : {};
  // Per-viewer permissions (fall back to legacy team-wide flags for backward compat)
  const viewerCanEditCalendar = readOnly && (viewerPerms.canEditCalendar ?? team.allowViewerEditCalendar ?? false);
  const viewerCanSeeMessages = readOnly && (viewerPerms.canSeeMessages ?? team.allowViewerSeeMessages ?? false);

  const mainTabs = [
    ...(teamKind === "equipo" ? [{ id: "plantilla", label: "Plantilla" }] : []),
    { id: "resumen", label: "Datos de Carga" },
    { id: "calendario", label: "Planificación" },
    ...(!readOnly || viewerCanSeeMessages ? [{ id: "mensajes", label: "Avisos", badge: unreadCount > 0 ? unreadCount : null }] : []),
    { id: "fisicos", label: teamKind === "individual" ? "Datos Atleta" : teamKind === "grupo" ? "Datos Atletas" : teamGender === "femenino" ? "Datos Jugadoras" : "Datos Jugadores" },
    { id: "ajustes", label: "Ajustes" },
  ];

  const resumenSubTabs = [
    { id: "medias", label: `Datos medios del ${ (team.kind || "equipo") === "individual" ? "atleta" : (team.kind || "equipo") === "grupo" ? "grupo" : "equipo"}` },
    { id: "individual", label: "Estado individual" },
    { id: "carga", label: "Control de carga" },
    { id: "mensual", label: "Resumen mensual" },
  ];

  if (selectedPlayer) {
    return (
      <div style={{ minHeight: "100vh", padding: "0 1.25rem 4rem", maxWidth: isMid ? 640 : 1100, margin: "0 auto" }}>
        <StaffPlayerDetail
          player={selectedPlayer}
          wellness={wellness}
          rpe={rpe}
          sessions={sessions}
          team={team}
          onBack={() => setSelectedPlayer(null)}
        />
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", padding: "1.5rem 1.25rem 4rem", maxWidth: isMid ? 640 : 1100, margin: "0 auto" }}>
      <TopBar
        onBack={onBack}
        title={null}
        rightSlot={
          <div style={{ display: "flex", gap: isNarrow ? 4 : 8 }}>
            <button onClick={() => setShowHelp(true)} style={{ display: "flex", alignItems: "center", gap: 6, padding: isNarrow ? "7px 10px" : "7px 13px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
              <svg width="14" height="14" viewBox="0 0 512 512" fill="none" stroke={COLORS.lime} strokeWidth="36" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="256" cy="256" r="220" />
                <path d="M190 186c0-36 29-66 66-66s66 30 66 66c0 44-66 66-66 88" />
                <circle cx="256" cy="370" r="18" fill={COLORS.lime} stroke="none" />
              </svg>
              {!isNarrow && "Ayuda"}
            </button>
            <button onClick={() => setShowExport(true)} style={{ display: "flex", alignItems: "center", gap: 6, padding: isNarrow ? "7px 10px" : "7px 13px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer" }}><svg width="14" height="14" viewBox="0 0 512 512" fill="none" stroke={COLORS.lime} strokeWidth="36" strokeLinecap="round" strokeLinejoin="round"><path d="M320 48H80a32 32 0 0 0-32 32v352a32 32 0 0 0 32 32h352a32 32 0 0 0 32-32V192z"/><path d="M320 48v144h144"/><line x1="176" y1="320" x2="400" y2="320"/><polyline points="336,256 400,320 336,384"/></svg>{!isNarrow && " Exportar"}</button>
            <button onClick={onLogout} style={{ display: "flex", alignItems: "center", gap: 6, padding: isNarrow ? "7px 10px" : "7px 13px", borderRadius: 9, border: `1px solid ${COLORS.line}`, background: COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer" }}><svg width="14" height="14" viewBox="0 0 512 512" fill={COLORS.lime}><path d="M320 64H80C62 64 48 78 48 96v320c0 18 14 32 32 32h240c18 0 32-14 32-32v-80h-48v64H96V112h208v64h48V96c0-18-14-32-32-32z"/><path d="M456 234l-92-92-34 34 50 50H192v48h188l-50 50 34 34 92-92c9-9 9-24 0-32z"/></svg>{!isNarrow && " Salir"}</button>
          </div>
        }
      />

      {readOnly && (
        <div style={{ background: COLORS.amberDark, border: `1px solid ${COLORS.amber}`, borderRadius: 10, padding: "8px 14px", marginBottom: 14, marginTop: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 14 }}>{team.allowViewerEditCalendar ? "✏️" : "👁️"}</span>
          <span style={{ fontSize: 12, color: COLORS.amber, fontWeight: 600 }}>
            {(() => {
              const ps = [];
              if (viewerCanEditCalendar) ps.push("editar la planificación");
              if (viewerCanSeeMessages) ps.push("ver los avisos");
              if (ps.length > 0) return `Modo lectura · El entrenador principal te ha dado permiso para ${ps.join(" y ")}`;
              return "Modo solo lectura — no puedes editar ni enviar cambios";
            })()}
          </span>
        </div>
      )}

      <div style={{ margin: "14px 0 20px" }}>
        {/* Fila 1: avatar + nombre + sesión */}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Avatar name={team.name} photoUrl={team.crestUrl} size={44} square />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 600, fontSize: isNarrow ? 17 : 20, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{team.name}</div>
            <div style={{ fontSize: 11, color: COLORS.text }}>
              {kindDef.label} · <span style={{ color: COLORS.lime, fontWeight: 600 }}>{team.code}</span> · {roster.length} {roster.length === 1 ? kindDef.memberLabel : kindDef.memberLabelPlural}
            </div>
          </div>
          {/* Sesión hoy */}
          {todaySession && (() => {
            const intensity = INTENSITY_LEVELS[todaySession.intensity];
            const isTodayMatch = todaySession.isMatch || todaySession.sessionType === "MD(H)" || todaySession.sessionType === "MD(A)";
            const isEquipo = (team.kind || "equipo") === "equipo";
            return (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {!readOnly && isTodayMatch && isEquipo && (
                  <button onClick={() => setSquadDate(todayStr())} style={{ display: "flex", flexDirection: "column", alignItems: "center", background: "#1a2a1a", border: `1px solid ${COLORS.lime}66`, borderRadius: 10, padding: "6px 10px", cursor: "pointer" }}>
                    <span style={{ fontSize: 16 }}>📋</span>
                    {!isNarrow && <span style={{ fontSize: 9, fontWeight: 700, color: COLORS.lime, marginTop: 1 }}>Convocatoria</span>}
                  </button>
                )}
                <button onClick={() => setShowSessionDetail(true)} style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", background: intensity ? intensity.dark : COLORS.panelRaised, border: `1px solid ${intensity ? intensity.color : COLORS.line}`, borderRadius: 10, padding: "6px 12px", cursor: "pointer" }}>
                  <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: isNarrow ? 18 : 22, color: intensity ? intensity.color : COLORS.textDim, lineHeight: 1 }}>{todaySession.sessionType}</div>
                  {!isNarrow && <div style={{ fontSize: 10, color: COLORS.text, marginTop: 2, textTransform: "capitalize" }}>{fmtDateLong(todayStr())}</div>}
                </button>
              </div>
            );
          })()}
        </div>
        {/* Fila 2: botones de herramientas — siempre debajo */}
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          <button onClick={() => setTool((t) => t === "hiit" ? null : "hiit")} style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: `1px solid ${tool === "hiit" ? COLORS.lime : COLORS.line}`, background: tool === "hiit" ? COLORS.limeDark : COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>{isNarrow ? "⚡ HIIT" : "⚡ Prescriptor HIIT"}</button>
          <button onClick={() => setTool((t) => t === "spaces" ? null : "spaces")} style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: `1px solid ${tool === "spaces" ? COLORS.lime : COLORS.line}`, background: tool === "spaces" ? COLORS.limeDark : COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>{isNarrow ? "📐 Espacios" : "📐 Calc. espacios"}</button>
          <button onClick={() => setTool((t) => t === "injury" ? null : "injury")} style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: `1px solid ${tool === "injury" ? COLORS.coral : COLORS.line}`, background: tool === "injury" ? COLORS.coralDark : COLORS.panelRaised, color: COLORS.text, fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>{isNarrow ? "🩹 Lesional" : "🩹 Índice lesional"}</button>
        </div>
      </div>

      {/* Tabs principales */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", gap: 4, background: COLORS.panel, borderRadius: 12, padding: 4, overflowX: "scroll", scrollbarWidth: "none", WebkitOverflowScrolling: "touch", touchAction: "pan-x" }}>
          {mainTabs.map((t) => (
            <button key={t.id} onClick={() => { setPhysicalPlayer(null); setTab(t.id); }} style={{
              flex: "1 0 auto", padding: "8px 10px", borderRadius: 9, border: "none", fontSize: 11, fontWeight: 600,
              background: tab === t.id ? COLORS.panelRaised : "transparent",
              color: tab === t.id ? COLORS.text : COLORS.textDim, cursor: "pointer", whiteSpace: "nowrap",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
            }}>
              {t.label}
              {t.badge && (
                <span style={{ background: "#e53e3e", color: "#fff", fontSize: 10, fontWeight: 800, borderRadius: 999, minWidth: 18, height: 18, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px", lineHeight: 1 }}>
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
        <div style={{ height: 3, background: COLORS.panelRaised, borderRadius: 2, margin: "4px 30% 0" }} />
      </div>

      {tab === "resumen" && (() => {
        const today = todayStr();
        const todaySessionForBoxes = sessions.find((s) => s.date === today && !s.isRest);
        const todayW = wellness.filter((e) => e.date === today);
        const todayR = todaySessionForBoxes ? rpe.filter((e) => e.date === today && e.sessionType === todaySessionForBoxes.sessionType) : [];
        const totalPlayers = roster.length;
        const wDone = roster.filter((u) => todayW.some((e) => e.username === u));
        const rDone = roster.filter((u) => todayR.some((e) => e.username === u));
        const bothDone = roster.filter((u) => todayW.some((e) => e.username === u) && todayR.some((e) => e.username === u));
        const wMissing = roster.filter((u) => !todayW.some((e) => e.username === u));
        const rMissing = roster.filter((u) => !todayR.some((e) => e.username === u));
        const bothMissing = roster.filter((u) => !todayW.some((e) => e.username === u) || !todayR.some((e) => e.username === u));
        const getName = (u) => displayNames[u]?.displayName || u;
        const modalConfig = {
          wellness: { title: "Check-in Wellness hoy", done: wDone, missing: wMissing },
          rpe: { title: "Check-in RPE hoy", done: rDone, missing: rMissing },
          ambos: { title: "Check-in completo hoy", done: bothDone, missing: bothMissing },
        };
        return (
        <>
          <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
            {[
              { key: "wellness", label: "Check-in Wellness", done: wDone.length },
              { key: "rpe", label: "Check-in RPE", done: rDone.length },
              { key: "ambos", label: "Check-in Ambos", done: bothDone.length },
            ].map(({ key, label, done }) => (
              <div key={key} onClick={() => setCheckinModal(key)} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer", flex: 1 }}>
                <div style={{ fontSize: 10, color: COLORS.text, fontWeight: 600, marginBottom: 4, lineHeight: 1.2 }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1 }}>
                  <span style={{ color: COLORS.lime }}>{done}</span>
                  <span style={{ color: COLORS.text, fontSize: 14 }}>/{totalPlayers}</span>
                </div>
              </div>
            ))}
          </div>
          {checkinModal && (() => {
            const cfg = modalConfig[checkinModal];
            return (
              <div onClick={() => setCheckinModal(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div onClick={(e) => e.stopPropagation()} style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, borderRadius: 16, padding: 20, width: 300, maxHeight: "80vh", overflowY: "auto" }}>
                  <div style={{ fontFamily: "'Oswald', sans-serif", fontWeight: 700, fontSize: 16, color: COLORS.text, marginBottom: 16 }}>{cfg.title}</div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 12, color: COLORS.lime, fontWeight: 600, marginBottom: 6 }}>✓ Completado ({cfg.done.length})</div>
                    {cfg.done.map((u) => (
                      <div key={u} style={{ fontSize: 13, color: COLORS.text, padding: "3px 0" }}>{getName(u)}</div>
                    ))}
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 12, color: COLORS.coral, fontWeight: 600, marginBottom: 6 }}>✗ Pendiente ({cfg.missing.length})</div>
                    {cfg.missing.map((u) => (
                      <div key={u} style={{ fontSize: 13, color: COLORS.text, padding: "3px 0" }}>{getName(u)}</div>
                    ))}
                  </div>
                  <button onClick={() => setCheckinModal(null)} style={{ width: "100%", background: COLORS.panelRaised, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "8px 0", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Cerrar</button>
                </div>
              </div>
            );
          })()}
          {/* Sub-tabs de Resumen */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: "flex", gap: 4, background: COLORS.panelRaised, borderRadius: 10, padding: 4, overflowX: "scroll", scrollbarWidth: "none", WebkitOverflowScrolling: "touch", touchAction: "pan-x" }}>
              {resumenSubTabs.map((t) => (
                <button key={t.id} onClick={() => setResumenSubTab(t.id)} style={{
                  flex: "1 0 auto", padding: "7px 10px", borderRadius: 7, border: "none", fontSize: 11, fontWeight: 600,
                  background: resumenSubTab === t.id ? COLORS.panel : "transparent",
                  color: resumenSubTab === t.id ? COLORS.text : COLORS.textDim, cursor: "pointer", whiteSpace: "nowrap",
                }}>{t.label}</button>
              ))}
            </div>
            <div style={{ height: 3, background: COLORS.panel, borderRadius: 2, margin: "4px 30% 0" }} />
          </div>

          {resumenSubTab === "medias" && (
            <TeamAveragesPanel team={team} wellness={wellness} rpe={rpe} sessions={sessions} displayNames={displayNames} isEquipo={(team.kind || "equipo") === "equipo"} />
          )}

          {resumenSubTab === "individual" && (() => {
            const today2 = todayStr();
            const weekAgo = addDays(today2, -6);
            const todaySession = sessions.find((s) => s.date === today2 && !s.isRest);

            const enriched = roster.map((username) => {
              const prof = playerProfiles[username];
              const dn = displayNames[username];
              const latestW = latestEntryForPlayer(wellness, username);
              const player = { username, displayName: prof?.displayName || dn?.displayName || latestW?.displayName || username, photoUrl: prof?.photoUrl || dn?.photoUrl || null };
              const wEntries = wellness.filter((e) => e.username === username && e.date >= weekAgo && e.date <= today2);
              const rEntries = rpe.filter((e) => e.username === username && e.date >= weekAgo && e.date <= today2);
              const avgWS = wEntries.length ? wEntries.reduce((s, e) => s + weightedWellnessScore(e), 0) / wEntries.length : null;
              const avgRpe = rEntries.length ? rEntries.reduce((s, e) => s + e.rpe, 0) / rEntries.length : null;
              const loads = rpe.filter((e) => e.username === username).map((e) => ({ date: e.date, load: sessionLoad(e) }));
              const acwrVal = acwr(loads, today2);
              const todayW = wellness.find((e) => e.username === username && e.date === today2);
              const todayR = todaySession ? rpe.find((e) => e.username === username && e.date === today2 && e.sessionType === todaySession.sessionType) : null;
              const ALARM_KEYS = ["fatiga", "sueno", "estres", "animo", "dolor"];
              const hasAlarm = todayW && ALARM_KEYS.some((k) => todayW[k] === 1 || todayW[k] === 2);
              return { player, avgWS, avgRpe, acwrVal, hasAlarm };
            });

            const sorted = [...enriched].sort((a, b) => {
              if (playerSort === "buen_estado") return (b.avgWS ?? -1) - (a.avgWS ?? -1);
              if (playerSort === "alta_fatiga") return (b.avgRpe ?? -1) - (a.avgRpe ?? -1);
              if (playerSort === "riesgo") return (b.acwrVal ?? -1) - (a.acwrVal ?? -1);
              if (playerSort === "alarma") return (b.hasAlarm ? 1 : 0) - (a.hasAlarm ? 1 : 0);
              return (a.player.displayName || a.player.username).localeCompare(b.player.displayName || b.player.username);
            });

            const SORT_OPTS = [
              { id: "nombre", label: "Nombre" },
              { id: "buen_estado", label: "Buen estado (WS alto)" },
              { id: "alta_fatiga", label: "Alta fatiga (RPE alto)" },
              { id: "riesgo", label: "En riesgo (ACWR alto)" },
              { id: "alarma", label: "Alarma hoy (Marcador WS <2)" },
            ];

            return (
              <div>
                <ColorLegend />
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <select
                    value={playerSort}
                    onChange={(e) => setPlayerSort(e.target.value)}
                    style={{ background: COLORS.panel, border: `1px solid ${COLORS.line}`, color: COLORS.text, borderRadius: 8, padding: "5px 10px", fontSize: 13, fontWeight: 600, cursor: "pointer", outline: "none", fontFamily: "'Oswald', sans-serif" }}
                  >
                    {SORT_OPTS.map((o) => <option key={o.id} value={o.id} style={{ background: COLORS.panel, color: COLORS.text }}>{o.label}</option>)}
                  </select>
                </div>
                {roster.length === 0 && (
                  <div style={{ color: COLORS.text, fontSize: 14, textAlign: "center", padding: "1.5rem 0" }}>
                    Aún no hay jugadores. Comparte el código <span style={{ color: COLORS.lime, fontWeight: 700 }}>{team.code}</span>.
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {sorted.map(({ player }) => (
                    <PlayerCard
                      key={player.username}
                      player={player}
                      isInjured={(team.injuredPlayers || []).includes(player.username)}
                      wellness={wellness}
                      rpe={rpe}
                      sessions={sessions}
                      onClick={() => setSelectedPlayer(player)}
                    />
                  ))}
                </div>
              </div>
            );
          })()}

          {resumenSubTab === "carga" && (
            <LoadControlPanel
              team={teamWithPhotos}
              wellness={wellness}
              rpe={rpe}
              sessions={sessions}
              onPlayerClick={(player) => setSelectedPlayer(player)}
              teamGender={teamGender}
            />
          )}

          {resumenSubTab === "mensual" && (
            <MonthlyLoadPanel sessions={sessions} defaultMatchDuration={team.defaultMatchDuration} />
          )}
        </>
        );
      })()}

      {tab === "plantilla" && (
        <SquadTab team={team} teamId={teamId} players={enrichedRosterForTeam} onPlayersUpdate={refreshData} readOnly={readOnly}
          wellness={wellness} rpe={rpe} sessions={sessions} allPhysical={allPhysical} playerProfiles={playerProfiles}
          onOpenStatus={(pl) => setSelectedPlayer(pl)}
          onOpenPhysical={(pl) => { setPhysicalPlayer(pl); setTab("fisicos"); }} />
      )}

      {tab === "calendario" && (
        <>
          {!readOnly && (
            <div style={{ display: "flex", gap: 4, background: COLORS.panelRaised, borderRadius: 10, padding: 4, marginBottom: 14 }}>
              {[{ id: "calendario", label: "Planificación" }, { id: "readaptacion", label: "RTP/Readaptación" }].map((t) => (
                <button key={t.id} onClick={() => setPlanSubTab(t.id)} style={{ flex: 1, padding: "7px 0", borderRadius: 7, border: "none", fontSize: 11, fontWeight: 600, background: planSubTab === t.id ? COLORS.panel : "transparent", color: planSubTab === t.id ? COLORS.text : COLORS.textDim, cursor: "pointer" }}>
                  {t.label}
                </button>
              ))}
            </div>
          )}
          {planSubTab === "calendario" && (
            <CoachCalendarEditor team={teamWithPhotos} sessions={sessions} onSessionsChange={refreshData} readOnly={readOnly && !viewerCanEditCalendar} displayNames={displayNames} coachName={user?.display_name || user?.displayName || user?.username || ""} teamGender={teamGender} playerProfiles={playerProfiles} coachUsername={team.coachUsername || user?.username || ""} />
          )}
          {planSubTab === "readaptacion" && !readOnly && (
            <ReadaptacionPanel team={team} roster={enrichedRosterForTeam} onTeamUpdate={handleTeamUpdate} />
          )}
        </>
      )}

      {tab === "mensajes" && (
        <MessagesTab team={teamWithPhotos} wellness={wellness} rpe={rpe} onDataRefresh={refreshData} readOnly={viewerCanSeeMessages} />
      )}

      {tab === "fisicos" && (
        <PhysicalTab teamWithPhotos={teamWithPhotos} allPhysical={allPhysical} onTeamUpdate={handleTeamUpdate} onDataSaved={refreshData} initialPlayer={physicalPlayer} playerProfiles={playerProfiles} readOnly={readOnly} />
      )}

      {tab === "ajustes" && (
        <SettingsPanel team={team} teamWithPhotos={teamWithPhotos} onTeamUpdate={handleTeamUpdate} sessions={sessions} rpe={rpe} coachTeamIds={user?.teamIds || user?.team_ids || []} coachUsername={user?.username || ""} onTeamDeleted={onBack} user={user} readOnly={readOnly} />
      )}

      {showHelp && <HelpPanel onClose={() => setShowHelp(false)} readOnly={readOnly} physicsLabel={teamKind === "individual" ? "Datos Atleta" : teamKind === "grupo" ? "Datos Atletas" : teamGender === "femenino" ? "Datos Jugadoras" : "Datos Jugadores"} />}

      {showExport && (
        <ExportDataModal team={team} wellness={wellness} rpe={rpe} sessions={sessions} onClose={() => setShowExport(false)} />
      )}
      {showPrint && (
        <PrintableReportModal team={teamWithPhotos} wellness={wellness} rpe={rpe} sessions={sessions} onClose={() => setShowPrint(false)} />
      )}
      {showSessionDetail && todaySession && (
        <SessionDetailModal date={todayStr()} session={todaySession} onClose={() => setShowSessionDetail(false)} isEquipo={(team.kind || "equipo") === "equipo"} />
      )}
      {squadDate && (
        <SquadModal team={team} date={squadDate} roster={team.roster || []} displayNames={displayNames} onClose={() => setSquadDate(null)} onSaved={(updated) => { handleTeamUpdate(updated); setSquadDate(null); }} />
      )}
      {tool === "hiit" && <HiitPrescriptorModal onClose={() => setTool(null)} />}
      {tool === "spaces" && <SpacesCalculatorModal onClose={() => setTool(null)} />}
      {tool === "injury" && <InjuryIndexPanel team={team} roster={enrichedRosterForTeam} onClose={() => setTool(null)} onTeamUpdate={refreshData} canEdit={!readOnly} />}
    </div>
  );
}
