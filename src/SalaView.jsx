import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabase";

const T = {
  bg: "#0a0a0f", surface: "#13131a", surface2: "#1c1c26", border: "#2a2a3a",
  borderStrong: "#3a3a50", borderAccent: "#2563ff", text: "#f0f0f8",
  textDim: "#8888aa", textFaint: "#55556a", accent: "#2563ff", accentHi: "#4d7fff",
  accentSoft: "rgba(37,99,255,.13)", accentGlow: "rgba(37,99,255,.35)", radius: 14,
};
const pcolors = ["#6366f1","#ec4899","#f59e0b","#10b981","#3b82f6","#ef4444","#8b5cf6","#14b8a6"];
const pcolor = i => pcolors[i % pcolors.length];
const initials = n => n?.trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const fmtCLP = n => "$" + Math.round(n).toLocaleString("es-CL");

export default function SalaView({ sessionId }) {
  const [session, setSession] = useState(null);
  const [marks, setMarks] = useState({});
  const [myMemberId, setMyMemberId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const channelRef = useRef(null);

  // Load session
  useEffect(() => {
    async function load() {
      const { data, error } = await supabase
        .from("sessions")
        .select("*")
        .eq("id", sessionId)
        .single();
      if (error || !data) { setError("Sala no encontrada"); setLoading(false); return; }
      setSession(data);
      setMarks(deserializeMarks(data.marks || {}));
      setLoading(false);
    }
    load();
  }, [sessionId]);

  // Realtime subscription
  useEffect(() => {
    if (!session) return;
    const channel = supabase
      .channel(`session-${sessionId}`)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "sessions", filter: `id=eq.${sessionId}`
      }, payload => {
        setMarks(deserializeMarks(payload.new.marks || {}));
        setSession(current => current ? {
          ...current,
          members: payload.new.members || current.members,
          items: payload.new.items || current.items,
        } : current);
      })
      .subscribe();
    channelRef.current = channel;
    return () => { supabase.removeChannel(channel); };
  }, [session?.id, sessionId]);

  const deserializeMarks = (raw) => {
    const out = {};
    for (const [k, v] of Object.entries(raw || {})) out[k] = new Set(v);
    return out;
  };

  const serializeMarks = (m) => {
    const out = {};
    for (const [k, v] of Object.entries(m)) out[k] = [...v];
    return out;
  };

  const toggleMark = async (itemId, memberId) => {
    const next = { ...marks };
    if (!next[itemId]) next[itemId] = new Set();
    else next[itemId] = new Set(next[itemId]);
    if (next[itemId].has(memberId)) next[itemId].delete(memberId);
    else next[itemId].add(memberId);
    setMarks(next);
    await supabase.from("sessions").update({ marks: serializeMarks(next) }).eq("id", sessionId);
  };

  if (loading) return (
    <div style={{ minHeight: "100svh", background: T.bg, display: "grid", placeItems: "center", color: T.textDim, fontFamily: "Geist, sans-serif" }}>
      Cargando sala…
    </div>
  );

  if (error) return (
    <div style={{ minHeight: "100svh", background: T.bg, display: "grid", placeItems: "center", color: T.textDim, fontFamily: "Geist, sans-serif", textAlign: "center", padding: 24 }}>
      <div>
        <div style={{ fontSize: 40, marginBottom: 16 }}>😕</div>
        <div style={{ fontSize: 18, color: T.text, marginBottom: 8 }}>Sala no encontrada</div>
        <div style={{ fontSize: 14 }}>{error}</div>
      </div>
    </div>
  );

  const { items, members, tip, disc, disc_mode: discMode } = session;
  const subtotal = items.reduce((s, i) => s + i.price, 0);
  const discAmt = subtotal * (disc || 0) / 100;
  const tipBase = discMode === "con" ? subtotal - discAmt : subtotal;
  const tipAmt = tipBase * (tip || 0) / 100;
  const grand = subtotal - discAmt + tipAmt;
  const factor = subtotal > 0 ? grand / subtotal : 1;
  const memberIds = new Set(members.map(m => m.id));
  const unassignedItems = items.filter(it => ![...(marks[it.id] || [])].some(id => memberIds.has(id)));
  const unassignedAmount = unassignedItems.reduce((sum, it) => sum + it.price * factor, 0);
  const assignedAmount = Math.max(0, grand - unassignedAmount);
  const assignedPct = grand > 0 ? Math.min(100, Math.round(assignedAmount / grand * 100)) : 0;
  const allItemsAssigned = items.length > 0 && unassignedItems.length === 0;

  const getPerPerson = () => {
    const per = {};
    members.forEach(m => per[m.id] = { base: 0, final: 0 });
    items.forEach(it => {
      const set = marks[it.id];
      if (!set || set.size === 0) return;
      const assignedMembers = [...set].filter(pid => per[pid] !== undefined);
      if (!assignedMembers.length) return;
      const share = it.price / assignedMembers.length;
      assignedMembers.forEach(pid => { per[pid].base += share; });
    });
    members.forEach(m => { per[m.id].final = per[m.id].base * factor; });
    return per;
  };
  const per = getPerPerson();

  const myIdx = myMemberId ? members.findIndex(m => m.id === myMemberId) : -1;
  const myMember = myIdx >= 0 ? members[myIdx] : null;
  const genericNamesOnly = members.length > 0 && members.every(m => /^persona\s+\d+$/i.test(m.name?.trim() || ""));

  return (
    <div style={{ minHeight: "100svh", background: T.bg, fontFamily: "Geist, sans-serif", color: T.text }}>
      {/* Header */}
      <div style={{ borderBottom: `1px solid ${T.border}`, padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontWeight: 700, fontSize: 17, letterSpacing: "-.02em" }}>
          <span style={{ color: T.text }}>Split </span>
          <span style={{ color: T.accentHi }}>Sin Drama</span>
        </div>
        <div style={{ fontSize: 12, color: T.textDim }}>Sala compartida</div>
      </div>

      <div style={{ maxWidth: 520, margin: "0 auto", padding: "24px 16px 48px" }}>

        <div role="note" style={{ display: "flex", alignItems: "flex-start", gap: 11, padding: "13px 14px", marginBottom: 22, borderRadius: T.radius, border: "1px solid rgba(245,158,11,.38)", background: "rgba(245,158,11,.09)" }}>
          <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>💡</span>
          <div style={{ fontSize: 13, lineHeight: 1.5, color: T.text }}>
            <strong style={{ color: "#fbbf24" }}>¿Compartieron algún plato?</strong>{" "}
            Marca ese ítem para todas las personas que lo compartieron. Su costo se dividirá entre ellas.
          </div>
        </div>

        {/* Elegir mi nombre */}
        {!myMemberId && !genericNamesOnly ? (
          <div>
            <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.03em", marginBottom: 6 }}>¿Quién eres tú?</h2>
            <p style={{ color: T.textDim, fontSize: 14, marginBottom: 20 }}>Elige tu nombre para marcar lo que consumiste.</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {members.map((m, i) => (
                <button key={m.id} onClick={() => setMyMemberId(m.id)} style={{
                  display: "flex", alignItems: "center", gap: 12, padding: "14px 16px",
                  borderRadius: T.radius, border: `1px solid ${T.border}`,
                  background: T.surface, color: T.text, fontFamily: "inherit",
                  fontSize: 15, fontWeight: 500, cursor: "pointer", textAlign: "left",
                  transition: "border-color .15s, background .15s",
                }}>
                  <span style={{ width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, color: "#fff", background: pcolor(i), flexShrink: 0 }}>{initials(m.name)}</span>
                  {m.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div>
            {myMember ? (
              /* Mi nombre seleccionado */
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, color: "#fff", background: pcolor(myIdx) }}>{initials(myMember.name)}</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>{myMember.name}</div>
                    <div style={{ fontSize: 12, color: T.accentHi }}>{fmtCLP(per[myMemberId]?.final || 0)} te toca</div>
                  </div>
                </div>
                <button onClick={() => setMyMemberId(null)} style={{ fontSize: 12, color: T.textDim, background: "none", border: "none", cursor: "pointer", padding: "4px 8px" }}>Cambiar</button>
              </div>
            ) : genericNamesOnly && (
              <p style={{ margin: "0 0 18px", color: T.textDim, fontSize: 13, lineHeight: 1.5 }}>
                Marca cada ítem en las columnas de las personas que lo consumieron. Puedes marcar a más de una si lo compartieron.
              </p>
            )}

            {/* Tabla completa */}
            <div style={{ overflowX: "auto", border: `1px solid ${T.border}`, borderRadius: T.radius, background: T.surface, marginBottom: 24 }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: "max-content" }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left", padding: "13px 16px", fontWeight: 600, fontSize: 12.5, color: T.textDim, borderBottom: `1px solid ${T.border}`, background: T.surface2, minWidth: 180, position: "sticky", top: 0, left: 0, zIndex: 4, boxShadow: "2px 0 6px -2px rgba(0,0,0,.45)" }}>Ítem</th>
                    {members.map((m, i) => (
                      <th key={m.id} style={{ padding: "13px 10px", borderBottom: `1px solid ${T.border}`, background: m.id === myMemberId ? "rgba(37,99,255,.1)" : T.surface2, minWidth: 70, position: "sticky", top: 0, zIndex: 2 }}>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
                          <span style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 10.5, fontWeight: 700, color: "#fff", background: pcolor(i), outline: m.id === myMemberId ? `2px solid ${T.accent}` : "none", outlineOffset: 2 }}>{initials(m.name)}</span>
                          <span style={{ fontSize: 12, fontWeight: m.id === myMemberId ? 700 : 500, color: m.id === myMemberId ? T.accentHi : T.text }}>{m.name}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map(it => (
                    <tr key={it.id}>
                      <td style={{ padding: "13px 16px", borderBottom: `1px solid ${T.border}`, minWidth: 180, position: "sticky", left: 0, background: T.surface, zIndex: 1, boxShadow: "2px 0 6px -2px rgba(0,0,0,.45)" }}>
                        <div style={{ fontSize: 13.5, fontWeight: 500 }}>{it.name}</div>
                        <div style={{ fontSize: 11.5, color: T.textFaint, fontFamily: "monospace", marginTop: 2 }}>{it.qty}× · {fmtCLP(it.price)}</div>
                      </td>
                      {members.map(m => {
                        const on = marks[it.id]?.has(m.id);
                        const isMe = m.id === myMemberId;
                        return (
                          <td key={m.id} style={{ padding: 10, borderBottom: `1px solid ${T.border}`, textAlign: "center", background: isMe && on ? "rgba(37,99,255,.06)" : "transparent" }}>
                            <button
                              onClick={() => toggleMark(it.id, m.id)}
                              style={{
                                width: 30, height: 30, borderRadius: 9, margin: "0 auto", display: "grid", placeItems: "center",
                                background: on ? T.accent : T.surface2,
                                border: `1.5px solid ${on ? T.accent : isMe ? T.borderStrong : T.border}`,
                                color: on ? "#fff" : "transparent",
                                cursor: "pointer", transition: "all .14s",
                              }}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="m5 13 4 4L19 7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {/* Totales iguales al paso 3 */}
                  <tr>
                    <td style={{ padding: "12px 16px", fontWeight: 500, fontSize: 12.5, color: T.textDim, position: "sticky", left: 0, background: T.surface2, zIndex: 1, boxShadow: "2px 0 6px -2px rgba(0,0,0,.45)" }}>Sin propina</td>
                    {members.map(m => (
                      <td key={m.id} style={{ padding: "12px 10px", textAlign: "center", background: T.surface2 }}>
                        <span style={{ fontFamily: "monospace", fontSize: 12, color: T.textDim }}>{fmtCLP(per[m.id]?.base || 0)}</span>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td style={{ padding: "12px 16px", fontWeight: 700, fontSize: 13, color: T.text, position: "sticky", left: 0, background: T.surface2, zIndex: 1, boxShadow: "2px 0 6px -2px rgba(0,0,0,.45)" }}>
                      Con propina{tip > 0 ? ` (${tip}%)` : ""}{disc > 0 ? ` · desc. ${disc}%` : ""}
                    </td>
                    {members.map((m, i) => (
                      <td key={m.id} style={{ padding: "12px 10px", textAlign: "center", background: m.id === myMemberId ? "rgba(37,99,255,.08)" : T.surface2 }}>
                        <span style={{ fontFamily: "monospace", fontSize: 13, fontWeight: 700, color: m.id === myMemberId ? T.accentHi : per[m.id]?.final > 0 ? T.text : T.textFaint }}>
                          {fmtCLP(per[m.id]?.final || 0)}
                        </span>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            <div role="status" style={{ margin: "-4px 0 20px", padding: "14px 16px", borderRadius: T.radius, border: `1px solid ${allItemsAssigned ? "rgba(34,197,94,.35)" : "rgba(245,158,11,.4)"}`, background: allItemsAssigned ? "rgba(34,197,94,.08)" : "rgba(245,158,11,.08)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 8 }}>
                <strong style={{ fontSize: 13.5, color: allItemsAssigned ? "#4ade80" : "#fbbf24" }}>
                  {allItemsAssigned ? "✓ Todo marcado o dividido" : "No transfieran todavía"}
                </strong>
                <span style={{ fontSize: 12, color: T.textDim, whiteSpace: "nowrap" }}>{fmtCLP(assignedAmount)} de {fmtCLP(grand)}</span>
              </div>
              <div style={{ height: 7, borderRadius: 99, background: T.surface2, overflow: "hidden", marginBottom: 9 }}>
                <div style={{ height: "100%", width: `${allItemsAssigned ? 100 : assignedPct}%`, borderRadius: 99, background: allItemsAssigned ? "#22c55e" : "#f59e0b", transition: "width .25s ease" }} />
              </div>
              <div style={{ fontSize: 12.5, lineHeight: 1.45, color: T.textDim }}>
                {allItemsAssigned
                  ? "Revisen que los platos compartidos estén marcados para todas las personas antes de transferir."
                  : `Faltan ${unassignedItems.length} ítem${unassignedItems.length === 1 ? "" : "s"} por asignar · ${fmtCLP(unassignedAmount)} sin repartir. No transfieran hasta marcar cada ítem.`}
              </div>
            </div>

            {/* Resumen todos */}
            <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, padding: "6px 18px 10px" }}>
              {members.map((m, i) => (
                <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: i < members.length - 1 ? `1px solid ${T.border}` : "none" }}>
                  <span style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 10, fontWeight: 700, color: "#fff", background: pcolor(i), flexShrink: 0, outline: m.id === myMemberId ? `2px solid ${T.accent}` : "none", outlineOffset: 2 }}>{initials(m.name)}</span>
                  <span style={{ flex: 1, fontSize: 14, color: m.id === myMemberId ? T.text : T.textDim, fontWeight: m.id === myMemberId ? 700 : 400 }}>{m.name}{m.id === myMemberId ? " (tú)" : ""}</span>
                  <span style={{ fontSize: 14, fontFamily: "monospace", fontWeight: 600, color: m.id === myMemberId ? T.accentHi : per[m.id]?.final > 0 ? T.text : T.textFaint }}>{fmtCLP(per[m.id]?.final || 0)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
