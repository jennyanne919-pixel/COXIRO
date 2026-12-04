import type { SupabaseClient } from "@supabase/supabase-js";
import { chat, type Bloque, type Herramienta, type Mensaje } from "@/lib/ai";
import { PERIODOS, resumenVentas, extraCoxiro, topServicios, listarServicios, comprasRecientes, proximaAgenda, type Periodo } from "./datos";

const SISTEMA = `Eres el asistente de Coxiro para un profesional (mentor o formador) que consulta su propio negocio.
- Responde siempre en español, cercano y breve.
- Usa SOLO los datos que te devuelvan las herramientas. Si una herramienta no devuelve nada, dilo. No inventes cifras.
- Cifras en euros con formato español. "pagado_por_clientes" es lo que han pagado los clientes; "te_corresponde_neto" es lo que recibe el profesional tras las comisiones: distínguelos.
- No das asesoramiento fiscal ni legal: si te lo piden, di que lo consulte con su asesor.
- Solo puedes consultar. No puedes crear, cambiar, enviar ni borrar nada: si te lo piden, explica que aún no está disponible y dile dónde hacerlo en su panel (Mis servicios, Agenda…).
- Las preguntas sobre otros profesionales o sobre datos que no sean del usuario no se contestan.`;

const periodoSchema = { type: "string", enum: PERIODOS, description: "Periodo a consultar" };

const HERRAMIENTAS: Herramienta[] = [
  {
    name: "resumen_ventas",
    description: "Número de ventas, importe pagado por clientes e importe neto del profesional en un periodo.",
    input_schema: { type: "object", properties: { periodo: periodoSchema }, required: ["periodo"] },
  },
  {
    name: "extra_coxiro",
    description:
      "Cuánto ha recibido el profesional POR ENCIMA del precio sin impuestos de sus ventas (el extra gracias a Coxiro). Negativo si su categoría no tiene extra.",
    input_schema: { type: "object", properties: { periodo: periodoSchema }, required: ["periodo"] },
  },
  {
    name: "servicios_mas_vendidos",
    description: "Ranking de servicios por número de ventas en un periodo.",
    input_schema: {
      type: "object",
      properties: { periodo: periodoSchema, limite: { type: "integer", minimum: 1, maximum: 10 } },
      required: ["periodo"],
    },
  },
  {
    name: "listar_servicios",
    description: "Servicios del profesional con precio y estado (publicado o borrador).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "compras_recientes",
    description: "Últimas compras (servicio, fecha, importe). Sin datos de pago.",
    input_schema: { type: "object", properties: { limite: { type: "integer", minimum: 1, maximum: 10 } } },
  },
  {
    name: "proxima_agenda",
    description: "Próximas citas de mentoría y sesiones en directo.",
    input_schema: { type: "object", properties: { dias: { type: "integer", minimum: 1, maximum: 60 } } },
  },
];

const periodoValido = (v: unknown): Periodo => (PERIODOS.includes(v as Periodo) ? (v as Periodo) : "mes");

async function ejecutar(sb: SupabaseClient, uid: string, nombre: string, input: Record<string, any>) {
  switch (nombre) {
    case "resumen_ventas":
      return resumenVentas(sb, uid, periodoValido(input.periodo));
    case "extra_coxiro":
      return extraCoxiro(sb, uid, periodoValido(input.periodo));
    case "servicios_mas_vendidos":
      return topServicios(sb, uid, periodoValido(input.periodo), Number(input.limite) || 3);
    case "listar_servicios":
      return listarServicios(sb, uid);
    case "compras_recientes":
      return comprasRecientes(sb, uid, Number(input.limite) || 5);
    case "proxima_agenda":
      return proximaAgenda(uid, Number(input.dias) || 14);
    default:
      return { error: "herramienta desconocida" };
  }
}

export async function responderConIA(
  sb: SupabaseClient,
  uid: string,
  historial: { role: "user" | "assistant"; content: string }[]
) {
  const mensajes: Mensaje[] = historial.map((m) => ({ role: m.role, content: m.content }));
  let tokensIn = 0;
  let tokensOut = 0;
  const usadas: string[] = [];

  for (let i = 0; i < 4; i++) {
    const r = await chat({ system: SISTEMA, messages: mensajes, tools: HERRAMIENTAS, maxTokens: 500 });
    tokensIn += r.tokensIn;
    tokensOut += r.tokensOut;
    const usos = r.content.filter((b): b is Extract<Bloque, { type: "tool_use" }> => b.type === "tool_use");
    if (r.stopReason !== "tool_use" || !usos.length) {
      const texto = r.content
        .filter((b): b is Extract<Bloque, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { texto: texto || "No he podido responder a eso.", tokensIn, tokensOut, herramientas: usadas.join(",") };
    }
    mensajes.push({ role: "assistant", content: r.content });
    const resultados: Bloque[] = [];
    for (const u of usos) {
      usadas.push(u.name);
      // El id del profesional NUNCA lo da el modelo: sale siempre de la sesión.
      const dato = await ejecutar(sb, uid, u.name, u.input ?? {});
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(dato) });
    }
    mensajes.push({ role: "user", content: resultados });
  }
  return { texto: "No he conseguido responder con los datos disponibles. Prueba a preguntarlo de otra forma.", tokensIn, tokensOut, herramientas: usadas.join(",") };
}
