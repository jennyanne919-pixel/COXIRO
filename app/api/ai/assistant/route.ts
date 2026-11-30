import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rolEfectivo } from "@/lib/admin/vista";
import { madridAIso } from "@/lib/fechas";
import { hoyMadrid } from "@/lib/agenda";
import { iaDisponible } from "@/lib/ai";
import { responderConReglas } from "@/lib/asistente/reglas";
import { responderConIA } from "@/lib/asistente/ia";

export const dynamic = "force-dynamic";

const MAX_CARACTERES = 1000;
const MAX_HISTORIAL = 10;
const LIMITE_IA_DIA = 50;
const LIMITE_TOTAL_DIA = 300;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { data: perfil } = await supabase.from("users").select("role").eq("id", user.id).single();
  if ((await rolEfectivo(user.email, perfil?.role)) !== "provider") {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  let cuerpo: any;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "Petición no válida" }, { status: 400 });
  }
  const historial = (Array.isArray(cuerpo?.messages) ? cuerpo.messages : [])
    .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string")
    .slice(-MAX_HISTORIAL)
    .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, MAX_CARACTERES) }));
  const ultima = historial[historial.length - 1];
  if (!ultima || ultima.role !== "user" || !ultima.content.trim()) {
    return NextResponse.json({ error: "Escribe una pregunta" }, { status: 400 });
  }
  if (String(cuerpo.messages.at(-1)?.content ?? "").length > MAX_CARACTERES) {
    return NextResponse.json({ respuesta: `Tu mensaje es demasiado largo (máximo ${MAX_CARACTERES} caracteres).`, via: "limite" });
  }

  const admin = createAdminClient();
  const desde = madridAIso(`${hoyMadrid()}T00:00`)!;
  const [{ count: total }, { count: ia }] = await Promise.all([
    admin.from("ai_usage_log").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", desde),
    admin.from("ai_usage_log").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("via", "ia").gte("created_at", desde),
  ]);
  if ((total ?? 0) >= LIMITE_TOTAL_DIA) {
    return NextResponse.json({ respuesta: "Has llegado al límite de consultas de hoy. Mañana podrás seguir.", via: "limite" });
  }

  // 1) Reglas fijas: sin IA y sin coste.
  try {
    const r = await responderConReglas(supabase, user.id, ultima.content);
    if (r) {
      await admin.from("ai_usage_log").insert({ user_id: user.id, via: "regla" });
      return NextResponse.json({ respuesta: r, via: "regla" });
    }
  } catch (e) {
    console.error("[asistente] reglas", e);
  }

  // 2) IA con herramientas cerradas.
  if (!iaDisponible()) {
    return NextResponse.json({
      respuesta:
        "De momento solo puedo contestar a preguntas concretas, como «¿cuántas ventas llevo este mes?», «¿cuál es mi servicio más vendido?» o «¿cuál es mi próxima cita?».",
      via: "sin_ia",
    });
  }
  if ((ia ?? 0) >= LIMITE_IA_DIA) {
    return NextResponse.json({ respuesta: "Has llegado al límite de preguntas con IA de hoy. Las preguntas básicas (ventas, citas, servicios) siguen disponibles.", via: "limite" });
  }
  try {
    const r = await responderConIA(supabase, user.id, historial);
    await admin
      .from("ai_usage_log")
      .insert({ user_id: user.id, via: "ia", herramientas: r.herramientas || null, tokens_in: r.tokensIn, tokens_out: r.tokensOut });
    return NextResponse.json({ respuesta: r.texto, via: "ia" });
  } catch {
    return NextResponse.json({ respuesta: "El asistente no está disponible ahora mismo. Inténtalo más tarde.", via: "error" });
  }
}
