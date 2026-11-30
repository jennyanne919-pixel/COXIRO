import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tieneAcceso } from "@/lib/content-access";
import { huecosLibres, sesionesRestantes, etiquetaDia, AVISO_MINIMO_H } from "@/lib/agenda";
import { BTN_SECONDARY, Card, EmptyState, PageHeader } from "@/components/dashboard/ui";
import { reservarSesion } from "../../actions";

export const dynamic = "force-dynamic";

const ERRORES: Record<string, string> = {
  ocupado: "Ese hueco ya no está disponible. Elige otro.",
  acceso: "No tienes acceso a esta mentoría.",
  sin_sesiones: "No te quedan sesiones por reservar.",
  servicio: "Este servicio no admite reservas.",
};

export default async function ReservarPage({
  params,
  searchParams,
}: {
  params: Promise<{ serviceId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { serviceId } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const { data: s } = await admin
    .from("services")
    .select("id, title, type, provider_id, duracion_min, sesiones_incluidas")
    .eq("id", serviceId)
    .maybeSingle();
  if (!s || s.type !== "consult" || !(await tieneAcceso(admin, user.id, serviceId))) redirect("/dashboard/agenda");

  const restantes = await sesionesRestantes(admin, user.id, serviceId, s.sesiones_incluidas);
  const huecos = restantes > 0 ? await huecosLibres(admin, s.provider_id, s.duracion_min) : [];
  const porDia = new Map<string, typeof huecos>();
  for (const h of huecos) porDia.set(h.dia, [...(porDia.get(h.dia) ?? []), h]);

  return (
    <div>
      <PageHeader title="Reservar sesión" subtitle={`${s.title} · ${s.duracion_min} min · hora de Madrid`} />
      <Link href="/dashboard/agenda" className="text-sm text-cx-prof underline">
        ← Volver a mis citas
      </Link>
      {error && ERRORES[error] ? (
        <p className="my-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">{ERRORES[error]}</p>
      ) : null}

      <div className="mt-5 grid gap-4">
        {restantes < 1 ? (
          <Card>
            <EmptyState icon="alert" title="No te quedan sesiones por reservar" />
          </Card>
        ) : porDia.size === 0 ? (
          <Card>
            <EmptyState
              icon="clock"
              title="Ahora mismo no hay huecos libres"
              text={`Tu profesional aún no ha abierto disponibilidad para los próximos días (se reserva con al menos ${AVISO_MINIMO_H} h de antelación). Vuelve a mirar más tarde.`}
            />
          </Card>
        ) : (
          [...porDia.entries()].map(([dia, lista]) => (
            <Card key={dia} className="p-4">
              <p className="font-medium text-cx-noche capitalize mb-3">{etiquetaDia(dia)}</p>
              <div className="flex flex-wrap gap-2">
                {lista.map((h) => (
                  <form key={h.iso} action={reservarSesion}>
                    <input type="hidden" name="service_id" value={serviceId} />
                    <input type="hidden" name="starts_at" value={h.iso} />
                    <button className={BTN_SECONDARY}>{h.hora}</button>
                  </form>
                ))}
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
