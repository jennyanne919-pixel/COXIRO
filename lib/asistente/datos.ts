import { IVA_PORCENTAJE } from "@/lib/pricing";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { madridAIso } from "@/lib/fechas";
import { hoyMadrid, sumarDias, diaSemana } from "@/lib/agenda";

// Todas las funciones reciben el id del profesional desde la SESIÓN, nunca desde el modelo.
// Las consultas de ventas y servicios usan el cliente de la sesión (RLS).

export type Periodo = "hoy" | "semana" | "mes" | "mes_pasado" | "anio" | "total";
export const PERIODOS: Periodo[] = ["hoy", "semana", "mes", "mes_pasado", "anio", "total"];

export const NOMBRE_PERIODO: Record<Periodo, string> = {
  hoy: "hoy",
  semana: "esta semana",
  mes: "este mes",
  mes_pasado: "el mes pasado",
  anio: "este año",
  total: "desde el inicio",
};

function rango(p: Periodo): { desde: string; hasta: string | null } {
  const hoy = hoyMadrid();
  const [y, m] = hoy.split("-").map(Number);
  const dia = (ymd: string) => madridAIso(`${ymd}T00:00`)!;
  const mm = (n: number) => String(n).padStart(2, "0");
  if (p === "hoy") return { desde: dia(hoy), hasta: null };
  if (p === "semana") return { desde: dia(sumarDias(hoy, -(diaSemana(hoy) - 1))), hasta: null };
  if (p === "mes") return { desde: dia(`${y}-${mm(m)}-01`), hasta: null };
  if (p === "anio") return { desde: dia(`${y}-01-01`), hasta: null };
  if (p === "total") return { desde: "2000-01-01T00:00:00.000Z", hasta: null };
  const ant = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  return { desde: dia(`${ant.y}-${mm(ant.m)}-01`), hasta: dia(`${y}-${mm(m)}-01`) };
}

async function pagadas(sb: SupabaseClient, uid: string, p: Periodo) {
  const r = rango(p);
  let q = sb
    .from("transactions")
    .select("amount_total, provider_net, created_at, services ( title )")
    .eq("provider_id", uid)
    .eq("status", "paid")
    .gte("created_at", r.desde);
  if (r.hasta) q = q.lt("created_at", r.hasta);
  const { data } = await q;
  return (data ?? []) as any[];
}

const suma = (xs: any[], k: string) => Math.round(xs.reduce((a, x) => a + Number(x[k] ?? 0), 0) * 100) / 100;

export async function resumenVentas(sb: SupabaseClient, uid: string, periodo: Periodo) {
  const filas = await pagadas(sb, uid, periodo);
  const out: Record<string, unknown> = {
    periodo: NOMBRE_PERIODO[periodo],
    ventas: filas.length,
    pagado_por_clientes_eur: suma(filas, "amount_total"),
    te_corresponde_neto_eur: suma(filas, "provider_net"),
  };
  if (periodo === "mes") {
    const ant = await pagadas(sb, uid, "mes_pasado");
    out.mes_pasado = { ventas: ant.length, te_corresponde_neto_eur: suma(ant, "provider_net") };
  }
  return out;
}

// Lo que ha recibido el profesional por encima del precio sin impuestos de sus ventas.
export async function extraCoxiro(sb: SupabaseClient, uid: string, periodo: Periodo) {
  const filas = await pagadas(sb, uid, periodo);
  const extra =
    Math.round(
      filas.reduce((a, x) => a + Number(x.provider_net ?? 0) - Number(x.amount_total ?? 0) / (1 + IVA_PORCENTAJE / 100), 0) * 100
    ) / 100;
  return { periodo: NOMBRE_PERIODO[periodo], ventas: filas.length, extra_sobre_precio_sin_impuestos_eur: extra };
}

export async function topServicios(sb: SupabaseClient, uid: string, periodo: Periodo, limite = 3) {
  const filas = await pagadas(sb, uid, periodo);
  const por = new Map<string, { ventas: number; neto: number }>();
  for (const f of filas) {
    const t = f.services?.title ?? "Servicio";
    const a = por.get(t) ?? { ventas: 0, neto: 0 };
    a.ventas += 1;
    a.neto += Number(f.provider_net ?? 0);
    por.set(t, a);
  }
  return {
    periodo: NOMBRE_PERIODO[periodo],
    servicios: [...por.entries()]
      .sort((a, b) => b[1].ventas - a[1].ventas || b[1].neto - a[1].neto)
      .slice(0, Math.min(Math.max(limite, 1), 10))
      .map(([titulo, v]) => ({ titulo, ventas: v.ventas, neto_eur: Math.round(v.neto * 100) / 100 })),
  };
}

export async function listarServicios(sb: SupabaseClient, uid: string) {
  const { data } = await sb
    .from("services")
    .select("title, price, is_active, archived_at, type")
    .eq("provider_id", uid)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(30);
  return {
    servicios: (data ?? []).map((s: any) => ({
      titulo: s.title,
      precio_eur: Number(s.price),
      tipo: s.type,
      estado: s.is_active ? "publicado" : "borrador",
    })),
  };
}

export async function comprasRecientes(sb: SupabaseClient, uid: string, limite = 5) {
  const { data } = await sb
    .from("transactions")
    .select("amount_total, created_at, services ( title )")
    .eq("provider_id", uid)
    .eq("status", "paid")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limite, 1), 10));
  return {
    compras: (data ?? []).map((t: any) => ({
      servicio: t.services?.title ?? "Servicio",
      fecha: t.created_at,
      importe_eur: Number(t.amount_total),
    })),
  };
}

export async function proximaAgenda(uid: string, dias = 14) {
  const admin = createAdminClient();
  const ahora = new Date().toISOString();
  const hasta = new Date(Date.now() + Math.min(Math.max(dias, 1), 60) * 86400_000).toISOString();
  const [{ data: citas }, { data: servicios }] = await Promise.all([
    admin
      .from("bookings")
      .select("starts_at, services ( title )")
      .eq("provider_id", uid)
      .eq("status", "confirmada")
      .gte("starts_at", ahora)
      .lte("starts_at", hasta)
      .order("starts_at")
      .limit(10),
    admin.from("services").select("id").eq("provider_id", uid),
  ]);
  const ids = (servicios ?? []).map((s: any) => s.id);
  const { data: directos } = ids.length
    ? await admin
        .from("live_sessions")
        .select("starts_at, title")
        .in("service_id", ids)
        .gte("starts_at", ahora)
        .lte("starts_at", hasta)
        .order("starts_at")
        .limit(10)
    : { data: [] };
  const items = [
    ...(citas ?? []).map((c: any) => ({ cuando: c.starts_at, tipo: "cita", titulo: c.services?.title ?? "Mentoría" })),
    ...(directos ?? []).map((d: any) => ({ cuando: d.starts_at, tipo: "directo", titulo: d.title })),
  ].sort((a, b) => a.cuando.localeCompare(b.cuando));
  return { proximas: items.slice(0, 10) };
}
