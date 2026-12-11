import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { avisarCita } from "@/lib/agenda-avisos";
import { liberarReparto } from "@/lib/reparto-liberar";

export const dynamic = "force-dynamic";

// GET /api/cron/recordatorios
// Manda el recordatorio de las 24 h y el de 1 h de las citas confirmadas.
// Protegido con CRON_SECRET (igual que pay-partners). Cada recordatorio se marca
// ANTES de enviarlo, así una doble ejecución no duplica emails.
// Con el plan gratuito de Vercel solo corre una vez al día (vercel.json): sirve el de 24 h.
// Para el de 1 h hay que llamarlo cada ~10 minutos (ver supabase/agenda-cron-opcional.sql).
export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || secreto.length < 16 || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const admin = createAdminClient();
  const ahora = Date.now();
  const en = (h: number) => new Date(ahora + h * 3600_000).toISOString();
  let enviados = 0;

  // 24 h: citas que empiezan en las próximas 24 h (y a más de 90 min, para no pisar el de 1 h).
  const { data: d24 } = await admin
    .from("bookings")
    .select("id")
    .eq("status", "confirmada")
    .is("reminder_24h_at", null)
    .gt("starts_at", en(1.5))
    .lte("starts_at", en(24));
  for (const c of d24 ?? []) {
    const { data: m } = await admin
      .from("bookings")
      .update({ reminder_24h_at: new Date().toISOString() })
      .eq("id", c.id)
      .is("reminder_24h_at", null)
      .select("id");
    if (m?.length) {
      await avisarCita(admin, c.id, "recordatorio24");
      enviados++;
    }
  }

  // 1 h: citas que empiezan en la próxima hora.
  const { data: d1 } = await admin
    .from("bookings")
    .select("id")
    .eq("status", "confirmada")
    .is("reminder_1h_at", null)
    .gt("starts_at", new Date(ahora).toISOString())
    .lte("starts_at", en(1));
  for (const c of d1 ?? []) {
    const { data: m } = await admin
      .from("bookings")
      .update({ reminder_1h_at: new Date().toISOString() })
      .eq("id", c.id)
      .is("reminder_1h_at", null)
      .select("id");
    if (m?.length) {
      await avisarCita(admin, c.id, "recordatorio1");
      enviados++;
    }
  }

  // Aprovecha esta misma ejecución diaria para liberar las comisiones del reparto
  // (el plan gratuito de Vercel solo permite dos procesos programados).
  let reparto = null;
  try {
    reparto = await liberarReparto(admin);
  } catch (e: any) {
    console.error("[cron recordatorios] Error liberando el reparto:", e?.message);
  }

  return NextResponse.json({ ok: true, enviados, reparto });
}
