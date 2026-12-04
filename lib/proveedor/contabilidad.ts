import type { SupabaseClient } from "@supabase/supabase-js";
import { madridAIso } from "@/lib/fechas";
import { enTrimestre, fechaMadrid } from "@/lib/admin/contabilidad";

export const CATEGORIAS_GASTO = [
  "Software y herramientas",
  "Publicidad y marketing",
  "Formación",
  "Equipamiento",
  "Asesoría y gestoría",
  "Cuota de autónomos",
  "Viajes y desplazamientos",
  "Otros",
] as const;

export type Ingreso = { id: string; fecha: string; servicio: string; neto: number };
export type GastoProv = {
  id: string;
  fecha: string;
  concepto: string;
  categoria: string;
  base: number;
  cuota: number;
  total: number;
  deducible: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

// Ingresos (ventas cobradas) y gastos de un año. Todo se filtra por el profesional de la sesión.
export async function cargarContabilidadProveedor(admin: SupabaseClient, uid: string, anio: number) {
  const desde = madridAIso(`${anio}-01-01T00:00`)!;
  const hasta = madridAIso(`${anio + 1}-01-01T00:00`)!;

  const [{ data: tx }, { data: gs }, { data: todas }] = await Promise.all([
    admin
      .from("transactions")
      .select("id, created_at, provider_net, services ( title )")
      .eq("provider_id", uid)
      .eq("status", "paid")
      .gte("created_at", desde)
      .lt("created_at", hasta)
      .order("created_at", { ascending: false })
      .limit(5000),
    admin
      .from("provider_expenses")
      .select("id, fecha, concepto, categoria, base, cuota, total, deducible")
      .eq("provider_id", uid)
      .gte("fecha", `${anio}-01-01`)
      .lte("fecha", `${anio}-12-31`)
      .order("fecha", { ascending: false })
      .limit(5000),
    admin.from("transactions").select("created_at, provider_net").eq("provider_id", uid).eq("status", "paid").limit(20000),
  ]);

  const ingresos: Ingreso[] = (tx ?? []).map((t: any) => ({
    id: t.id,
    fecha: fechaMadrid(t.created_at),
    servicio: t.services?.title ?? "Servicio",
    neto: Number(t.provider_net ?? 0),
  }));
  const gastos: GastoProv[] = (gs ?? []).map((g: any) => ({
    id: g.id,
    fecha: g.fecha,
    concepto: g.concepto,
    categoria: g.categoria,
    base: Number(g.base),
    cuota: Number(g.cuota),
    total: Number(g.total),
    deducible: !!g.deducible,
  }));
  const acumulado = r2((todas ?? []).reduce((a: number, t: any) => a + Number(t.provider_net ?? 0), 0));
  const primeraVenta = (todas ?? []).map((t: any) => fechaMadrid(t.created_at)).sort()[0] ?? null;
  return { ingresos, gastos, acumulado, primeraVenta };
}

export function resumenPeriodo(ing: Ingreso[], gas: GastoProv[], anio: number, t: number) {
  const i = ing.filter((x) => enTrimestre(x.fecha, anio, t));
  const g = gas.filter((x) => enTrimestre(x.fecha, anio, t));
  const ingresos = r2(i.reduce((a, x) => a + x.neto, 0));
  const gastosDeducibles = r2(g.filter((x) => x.deducible).reduce((a, x) => a + x.base, 0));
  const gastosTotales = r2(g.reduce((a, x) => a + x.total, 0));
  return { ventas: i.length, ingresos, gastosDeducibles, gastosTotales, resultado: r2(ingresos - gastosDeducibles) };
}
