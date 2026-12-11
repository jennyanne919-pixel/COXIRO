import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { liberarReparto } from "@/lib/reparto-liberar";

export const dynamic = "force-dynamic";

// GET /api/cron/liberar-reparto
// Revisión del reparto. También la ejecuta cada día /api/cron/recordatorios. Paga o libera las comisiones del reparto cuyo plazo (14 días) ya ha pasado.
// Protegido con CRON_SECRET, igual que los demás procesos automáticos.
export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || secreto.length < 16 || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const resumen = await liberarReparto(createAdminClient());
  console.log("[cron liberar-reparto]", resumen);
  return NextResponse.json(resumen);
}
