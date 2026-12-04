import type { SupabaseClient } from "@supabase/supabase-js";
import { madridAIso } from "@/lib/fechas";

export const AVISO_MINIMO_H = 12; // no se puede reservar con menos de 12 h de antelación
export const CANCELACION_CLIENTE_H = 24; // el cliente cancela gratis hasta 24 h antes
export const DIAS_VISTA = 14;

export const DIAS_SEMANA = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

// Fecha de hoy en Madrid como "YYYY-MM-DD".
export function hoyMadrid(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
}

export function sumarDias(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// 1 = lunes ... 7 = domingo
export function diaSemana(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return js === 0 ? 7 : js;
}

export type Hueco = { iso: string; fin: string; dia: string; hora: string };

const horaMadrid = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });

export const etiquetaDia = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-ES", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
};

// Huecos libres de un profesional para una duración dada, en los próximos días.
export async function huecosLibres(
  admin: SupabaseClient,
  providerId: string,
  duracionMin: number,
  dias = DIAS_VISTA
): Promise<Hueco[]> {
  const hoy = hoyMadrid();
  const hasta = sumarDias(hoy, dias);
  const [{ data: disp }, { data: libres }, { data: citas }] = await Promise.all([
    admin.from("provider_availability").select("weekday, start_time, end_time").eq("provider_id", providerId),
    admin.from("provider_time_off").select("starts_on, ends_on").eq("provider_id", providerId).gte("ends_on", hoy),
    admin
      .from("bookings")
      .select("starts_at, ends_at")
      .eq("provider_id", providerId)
      .in("status", ["confirmada", "propuesta"])
      .gte("ends_at", new Date().toISOString()),
  ]);

  const ocupadas = (citas ?? []).map((c: any) => [new Date(c.starts_at).getTime(), new Date(c.ends_at).getTime()]);
  const limite = Date.now() + AVISO_MINIMO_H * 3600_000;
  const out: Hueco[] = [];

  for (let i = 0; i <= dias; i++) {
    const ymd = sumarDias(hoy, i);
    if (ymd > hasta) break;
    if ((libres ?? []).some((l: any) => ymd >= l.starts_on && ymd <= l.ends_on)) continue;
    const ventanas = (disp ?? []).filter((v: any) => v.weekday === diaSemana(ymd));
    for (const v of ventanas) {
      const ini = madridAIso(`${ymd}T${String(v.start_time).slice(0, 5)}`);
      const fin = madridAIso(`${ymd}T${String(v.end_time).slice(0, 5)}`);
      if (!ini || !fin) continue;
      const finMs = new Date(fin).getTime();
      for (let t = new Date(ini).getTime(); t + duracionMin * 60_000 <= finMs; t += duracionMin * 60_000) {
        const a = t;
        const b = t + duracionMin * 60_000;
        if (a < limite) continue;
        if (ocupadas.some(([x, y]) => a < y && b > x)) continue;
        const isoI = new Date(a).toISOString();
        out.push({ iso: isoI, fin: new Date(b).toISOString(), dia: ymd, hora: horaMadrid(isoI) });
      }
    }
  }
  return out;
}

// Sesiones que le quedan al cliente de un servicio: incluidas por compra vigente menos las citas no canceladas.
export async function sesionesRestantes(
  admin: SupabaseClient,
  clientId: string,
  serviceId: string,
  sesionesIncluidas: number
): Promise<number> {
  const ahora = new Date().toISOString();
  const [{ count: compras }, { count: usadas }] = await Promise.all([
    admin
      .from("content_access")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("service_id", serviceId)
      .or(`expires_at.is.null,expires_at.gt.${ahora}`),
    admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("service_id", serviceId)
      .in("status", ["confirmada", "propuesta"]),
  ]);
  return Math.max(0, (compras ?? 0) * sesionesIncluidas - (usadas ?? 0));
}

// Capacidad y huecos libres de cada día (para pintar el calendario de reservas).
// total = huecos que caben en el horario del profesional; libres = los que se pueden reservar ahora.
export async function calendarioDisponibilidad(
  admin: SupabaseClient,
  providerId: string,
  duracionMin: number,
  dias = 62
): Promise<Record<string, { total: number; libres: number }>> {
  const hoy = hoyMadrid();
  const [{ data: disp }, { data: libres }, { data: citas }] = await Promise.all([
    admin.from("provider_availability").select("weekday, start_time, end_time").eq("provider_id", providerId),
    admin.from("provider_time_off").select("starts_on, ends_on").eq("provider_id", providerId).gte("ends_on", hoy),
    admin
      .from("bookings")
      .select("starts_at, ends_at")
      .eq("provider_id", providerId)
      .in("status", ["confirmada", "propuesta"])
      .gte("ends_at", new Date().toISOString()),
  ]);
  const ocupadas = (citas ?? []).map((c: any) => [new Date(c.starts_at).getTime(), new Date(c.ends_at).getTime()]);
  const limite = Date.now() + AVISO_MINIMO_H * 3600_000;
  const out: Record<string, { total: number; libres: number }> = {};
  for (let i = 0; i <= dias; i++) {
    const ymd = sumarDias(hoy, i);
    if ((libres ?? []).some((l: any) => ymd >= l.starts_on && ymd <= l.ends_on)) continue;
    let total = 0;
    let libre = 0;
    for (const v of (disp ?? []).filter((v: any) => v.weekday === diaSemana(ymd))) {
      const ini = madridAIso(`${ymd}T${String(v.start_time).slice(0, 5)}`);
      const fin = madridAIso(`${ymd}T${String(v.end_time).slice(0, 5)}`);
      if (!ini || !fin) continue;
      const finMs = new Date(fin).getTime();
      for (let t = new Date(ini).getTime(); t + duracionMin * 60_000 <= finMs; t += duracionMin * 60_000) {
        const b = t + duracionMin * 60_000;
        total++;
        if (t < limite) continue;
        if (ocupadas.some(([x, y]) => t < y && b > x)) continue;
        libre++;
      }
    }
    if (total > 0) out[ymd] = { total, libres: libre };
  }
  return out;
}
