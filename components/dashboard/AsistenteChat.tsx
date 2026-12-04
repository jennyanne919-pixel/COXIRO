"use client";

import { useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; content: string };

const SUGERENCIAS = ["Ventas de este mes", "Mi próxima cita", "Mi servicio más vendido", "Cuánto llevo este año", "Cuánto he ganado extra con Coxiro"];

export default function AsistenteChat() {
  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState<Msg[]>([]);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);

  async function enviar(pregunta: string) {
    const q = pregunta.trim().slice(0, 1000);
    if (!q || cargando) return;
    const nuevos: Msg[] = [...mensajes, { role: "user", content: q }];
    setMensajes(nuevos);
    setTexto("");
    setCargando(true);
    try {
      const res = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: nuevos.slice(-10) }),
      });
      const j = await res.json();
      setMensajes([...nuevos, { role: "assistant", content: j.respuesta ?? j.error ?? "No he podido responder." }]);
    } catch {
      setMensajes([...nuevos, { role: "assistant", content: "No he podido conectar. Inténtalo de nuevo." }]);
    } finally {
      setCargando(false);
      setTimeout(() => fin.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }

  return (
    <>
      <button
        onClick={() => setAbierto((v) => !v)}
        className="fixed bottom-5 right-5 z-40 rounded-full bg-cx-celeste text-cx-noche font-semibold text-sm px-5 py-3 shadow-lg hover:brightness-105 transition"
      >
        {abierto ? "Cerrar" : "Pregúntale a Coxiro"}
      </button>

      {abierto && (
        <div className="fixed z-40 bottom-20 right-5 left-5 md:left-auto md:w-96 max-h-[75vh] flex flex-col rounded-2xl bg-white border border-cx-borde shadow-2xl">
          <div className="px-4 py-3 border-b border-cx-borde">
            <p className="font-display font-bold text-cx-noche">Pregúntale a Coxiro</p>
            <p className="text-[11px] text-cx-texto-2 leading-snug">
              Estás hablando con un asistente de IA. Puede cometer errores; comprueba los datos importantes en tu panel.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 grid gap-2 content-start min-h-[160px]">
            {mensajes.length === 0 && (
              <div className="flex flex-wrap gap-2">
                {SUGERENCIAS.map((s) => (
                  <button
                    key={s}
                    onClick={() => enviar(s)}
                    className="rounded-full border border-cx-borde text-xs px-3 py-1.5 text-cx-noche hover:border-cx-celeste"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {mensajes.map((m, i) => (
              <p
                key={i}
                className={`text-sm whitespace-pre-wrap rounded-2xl px-3 py-2 max-w-[90%] ${
                  m.role === "user" ? "bg-cx-celeste/25 text-cx-noche justify-self-end" : "bg-cx-hielo text-cx-noche"
                }`}
              >
                {m.content}
              </p>
            ))}
            {cargando && <p className="text-xs text-cx-texto-2">Pensando…</p>}
            <div ref={fin} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              enviar(texto);
            }}
            className="p-3 border-t border-cx-borde flex gap-2"
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={1000}
              placeholder="Escribe tu pregunta…"
              className="flex-1 rounded-full border border-cx-borde px-3 py-2 text-sm text-cx-noche"
            />
            <button className="rounded-full bg-cx-noche text-white text-sm px-4" disabled={cargando}>
              Enviar
            </button>
          </form>
        </div>
      )}
    </>
  );
}
