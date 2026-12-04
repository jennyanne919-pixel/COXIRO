import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCita } from "@/lib/email/send";
import { fechaMadrid } from "@/lib/fechas";
import { crearIcs } from "@/lib/ics";
import type { CitaVariante } from "@/components/emails/CitaEmail";

// Envía el aviso de una cita al cliente y al profesional.
// `destinos` limita a quién se manda (por ejemplo, la cancelación solo a la otra parte).
export async function avisarCita(
  admin: SupabaseClient,
  bookingId: string,
  variante: CitaVariante,
  destinos: ("cliente" | "proveedor")[] = ["cliente", "proveedor"],
  nota?: string
) {
  const { data: b } = await admin
    .from("bookings")
    .select("id, provider_id, client_id, service_id, starts_at, ends_at, join_url, services ( title )")
    .eq("id", bookingId)
    .maybeSingle();
  if (!b) return;

  const [{ data: prov }, { data: cli }, { data: uProv }, { data: uCli }] = await Promise.all([
    admin.from("providers").select("business_name").eq("user_id", b.provider_id).maybeSingle(),
    admin.from("clients").select("billing_name").eq("user_id", b.client_id).maybeSingle(),
    admin.from("users").select("email, full_name").eq("id", b.provider_id).maybeSingle(),
    admin.from("users").select("email, full_name").eq("id", b.client_id).maybeSingle(),
  ]);

  const servicio = (b as any).services?.title ?? "Mentoría";
  const cuando = fechaMadrid(b.starts_at);
  const nombreProv = prov?.business_name ?? uProv?.full_name ?? "tu profesional";
  const nombreCli = cli?.billing_name ?? uCli?.full_name ?? "tu cliente";
  const ics =
    variante === "confirmada"
      ? crearIcs({
          uid: b.id,
          inicio: b.starts_at,
          fin: b.ends_at,
          titulo: `${servicio} (Coxiro)`,
          descripcion: b.join_url ? `Videollamada: ${b.join_url}` : undefined,
          url: b.join_url,
        })
      : undefined;

  const envios: Promise<unknown>[] = [];
  if (destinos.includes("cliente") && uCli?.email) {
    envios.push(
      sendCita({
        to: uCli.email,
        variante,
        nombre: nombreCli,
        servicio,
        conQuien: nombreProv,
        cuando,
        enlaceVideo: b.join_url,
        nota,
        ics,
      })
    );
  }
  if (destinos.includes("proveedor") && uProv?.email) {
    envios.push(
      sendCita({
        to: uProv.email,
        variante,
        nombre: nombreProv,
        servicio,
        conQuien: nombreCli,
        cuando,
        enlaceVideo: b.join_url,
        nota,
        ics,
      })
    );
  }
  await Promise.allSettled(envios);
}
