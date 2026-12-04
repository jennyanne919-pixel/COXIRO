import type { SupabaseClient } from "@supabase/supabase-js";
import { resumenVentas, extraCoxiro, topServicios, listarServicios, comprasRecientes, proximaAgenda, type Periodo } from "./datos";
import { textoResumen, textoExtra, textoTop, textoServicios, textoCompras, textoAgenda } from "./formato";

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¿?¡!.,]/g, " ").replace(/\s+/g, " ").trim();

function periodoDe(t: string): Periodo {
  if (/\bhoy\b/.test(t)) return "hoy";
  if (/(mes pasado|ultimo mes|mes anterior)/.test(t)) return "mes_pasado";
  if (/\bsemana\b/.test(t)) return "semana";
  if (/\b(ano|anio|year)\b/.test(t)) return "anio";
  if (/(en total|total acumulado|acumulado|desde el (inicio|principio|comienzo)|historico|desde siempre|hasta ahora)/.test(t)) return "total";
  return "mes";
}

// Capa sin IA y sin coste: preguntas habituales que se resuelven con una consulta directa.
// Devuelve null si no reconoce la pregunta (entonces decide la capa de IA).
export async function responderConReglas(sb: SupabaseClient, uid: string, pregunta: string): Promise<string | null> {
  const t = norm(pregunta);
  const p = periodoDe(t);

  if (/(mas vendido|mas vende|mejor servicio|servicio top|que mas se vende)/.test(t)) return textoTop(await topServicios(sb, uid, p === "mes" && !/mes/.test(t) ? "mes" : p));
  if (/(proxima|proximas|siguiente).*(cita|sesion|mentoria|directo)|\b(mi agenda|agenda)\b|que tengo (hoy|manana|esta semana)/.test(t)) return textoAgenda(await proximaAgenda(uid));
  if (/(ultimas|recientes).*(compra|venta)|quien ha comprado/.test(t)) return textoCompras(await comprasRecientes(sb, uid, 5));
  if (/(mis servicios|servicios (publicados|creados|tengo)|cuantos servicios)/.test(t)) return textoServicios(await listarServicios(sb, uid));
  if (/(\bextra\b|gracias a coxiro|con coxiro|de mas que|beneficio adicional)/.test(t) && /(gan|cobr|llev|recib|benefici|extra)/.test(t)) {
    const explicito = /(hoy|semana|\bmes\b|mes pasado|\bano\b|\banio\b|en total|acumulado|desde)/.test(t);
    const pe: Periodo = explicito ? p : "total";
    return textoExtra(await extraCoxiro(sb, uid, pe), pe);
  }
  if (/(venta|ventas|vendi|vendo|vendido|factur|ingres|cobr|gan[eo]|llevo)/.test(t)) return textoResumen(await resumenVentas(sb, uid, p), p);
  return null;
}
