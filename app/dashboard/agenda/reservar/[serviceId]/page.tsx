import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tieneAcceso } from "@/lib/content-access";
import { huecosLibres, sesionesRestantes, etiquetaDia, hoyMadrid, calendarioDisponibilidad, AVISO_MINIMO_H } from "@/lib/agenda";
import CalendarioMes, { type DiaCalendario } from "@/components/dashboard/CalendarioMes";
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
  searchParams: Promise<{ error?: string; m?: string; dia?: string }>;
}) {
  const { serviceId } = await params;
  const { error, m, dia } = await searchParams;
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
  const huecos = restantes > 0 ? await huecosLibres(admin, s.provider_id, s.duracion_min, 62) : [];
  const porDia = new Map<string, typeof huecos>();
  for (const h of huecos) porDia.set(h.dia, [...(porDia.get(h.dia) ?? []), h]);

  // Calendario: verde = muchos huecos, rojo = casi completo; gris = sin horario. Pulsar un día lleva a sus horas.
  const hoy = hoyMadrid();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? (m as string) : (dia ?? hoy).slice(0, 7);
  const cap = restantes > 0 ? await calendarioDisponibilidad(admin, s.provider_id, s.duracion_min, 62) : {};
  const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  const dias: Record<string, DiaCalendario> = {};
  for (let d = 1; d <= ultimo; d++) {
    const ymd = `${mes}-${String(d).padStart(2, "0")}`;
    const c = cap[ymd];
    if (!c) {
      dias[ymd] = { tono: "gris", citas: [], nota: "Sin horario" };
    } else if (c.libres === 0) {
      dias[ymd] = { tono: "rojo", citas: [], nota: "Completo", ocupacion: 1 };
    } else {
      dias[ymd] = {
        tono: "verde",
        citas: [],
        nota: `${c.libres} ${c.libres === 1 ? "hueco libre" : "huecos libres"}`,
        ocupacion: 1 - c.libres / c.total,
        href: `/dashboard/agenda/reservar/${serviceId}?m=${mes}&dia=${ymd}#horas`,
      };
    }
  }
  const diaElegido = dia && porDia.has(dia) ? dia : null;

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
          <>
            <p className="text-sm text-cx-texto-2">Pulsa un día para ver sus horas. Los más verdes tienen más huecos libres.</p>
            <CalendarioMes
              mes={mes}
              base={`/dashboard/agenda/reservar/${serviceId}`}
              dias={dias}
              degradado
              seleccion={diaElegido ?? undefined}
              leyenda={[{ tono: "gris", texto: "Sin horario" }]}
            />
            <div id="horas">
              {diaElegido ? (
                <Card className="p-4">
                  <p className="font-medium text-cx-noche capitalize mb-3">{etiquetaDia(diaElegido)}</p>
                  <div className="flex flex-wrap gap-2">
                    {porDia.get(diaElegido)!.map((h) => (
                      <form key={h.iso} action={reservarSesion}>
                        <input type="hidden" name="service_id" value={serviceId} />
                        <input type="hidden" name="starts_at" value={h.iso} />
                        <button className={`${BTN_SECONDARY} min-w-20 justify-center py-3`}>{h.hora}</button>
                      </form>
                    ))}
                  </div>
                </Card>
              ) : (
                <p className="text-sm text-cx-texto-2">Elige un día del calendario para ver las horas disponibles.</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
