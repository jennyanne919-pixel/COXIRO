import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rolEfectivo } from "@/lib/admin/vista";
import { Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, PageHeader } from "@/components/dashboard/ui";
import { fechaMadrid } from "@/lib/fechas";
import { DIAS_SEMANA, CANCELACION_CLIENTE_H, sesionesRestantes } from "@/lib/agenda";
import {
  cancelarCita,
  guardarDisponibilidad,
  añadirBloqueo,
  quitarBloqueo,
  guardarAjustesMentoria,
} from "./actions";

export const dynamic = "force-dynamic";

const INPUT = "rounded-lg border border-cx-borde bg-white px-2.5 py-1.5 text-sm text-cx-noche";

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ reservada?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await supabase.from("users").select("role").eq("id", user.id).single();
  const esProveedor = (await rolEfectivo(user.email, perfil?.role)) === "provider";
  const admin = createAdminClient();
  const ahora = new Date().toISOString();

  const aviso = sp.reservada ? (
    <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">Cita reservada. Te hemos enviado un email con los detalles.</p>
  ) : sp.error === "tarde" ? (
    <p className="mb-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">
      Solo puedes cancelar hasta {CANCELACION_CLIENTE_H} horas antes. Escribe a tu profesional para cambiarla.
    </p>
  ) : null;

  // ---------------- PROFESIONAL ----------------
  if (esProveedor) {
    const [{ data: citas }, { data: disp }, { data: libres }, { data: mentorias }] = await Promise.all([
      admin
        .from("bookings")
        .select("id, starts_at, status, client_id, services ( title )")
        .eq("provider_id", user.id)
        .gte("starts_at", ahora)
        .order("starts_at"),
      admin.from("provider_availability").select("weekday, start_time, end_time").eq("provider_id", user.id),
      admin.from("provider_time_off").select("id, starts_on, ends_on, note").eq("provider_id", user.id).order("starts_on"),
      admin
        .from("services")
        .select("id, title, duracion_min, sesiones_incluidas, url_videollamada")
        .eq("provider_id", user.id)
        .eq("type", "consult")
        .is("archived_at", null),
    ]);
    const ids = [...new Set((citas ?? []).map((c: any) => c.client_id))];
    const { data: clientes } = ids.length
      ? await admin.from("clients").select("user_id, billing_name").in("user_id", ids)
      : { data: [] };
    const nombre = new Map((clientes ?? []).map((c: any) => [c.user_id, c.billing_name]));
    const ventana = new Map((disp ?? []).map((v: any) => [v.weekday, v]));
    const proximas = (citas ?? []).filter((c: any) => c.status === "confirmada");

    return (
      <div>
        <PageHeader title="Agenda" subtitle="Tus próximas mentorías, tu disponibilidad y los ajustes de cada servicio" />
        {aviso}

        <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Próximas citas</h2>
        {proximas.length ? (
          <div className="grid gap-3 mb-10">
            {proximas.map((c: any) => (
              <Card key={c.id} className="p-4 flex items-center gap-3 flex-wrap">
                <div className="flex-1 basis-56 min-w-0">
                  <p className="font-medium text-cx-noche capitalize">{fechaMadrid(c.starts_at)}</p>
                  <p className="text-xs text-cx-texto-2">
                    {c.services?.title} · {nombre.get(c.client_id) ?? "Cliente"}
                  </p>
                </div>
                <form action={cancelarCita}>
                  <input type="hidden" name="booking_id" value={c.id} />
                  <button className={BTN_SECONDARY}>Cancelar</button>
                </form>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="mb-10">
            <EmptyState icon="clock" title="Aún no tienes citas" text="Cuando un cliente reserve una sesión aparecerá aquí." />
          </Card>
        )}

        <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Tu disponibilidad semanal</h2>
        <p className="text-sm text-cx-texto-2 mb-3">Hora de Madrid. Una franja por día; déjalo vacío si ese día no atiendes.</p>
        <Card className="p-5 mb-10">
          <form action={guardarDisponibilidad} className="grid gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const v: any = ventana.get(d);
              return (
                <div key={d} className="flex items-center gap-3 flex-wrap">
                  <span className="w-24 text-sm text-cx-noche">{DIAS_SEMANA[d]}</span>
                  <input type="time" name={`ini_${d}`} defaultValue={v ? String(v.start_time).slice(0, 5) : ""} className={INPUT} />
                  <span className="text-cx-texto-2 text-sm">a</span>
                  <input type="time" name={`fin_${d}`} defaultValue={v ? String(v.end_time).slice(0, 5) : ""} className={INPUT} />
                </div>
              );
            })}
            <div className="mt-3">
              <button className={BTN_PRIMARY}>Guardar disponibilidad</button>
            </div>
          </form>
        </Card>

        <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Días que no atiendes</h2>
        <p className="text-sm text-cx-texto-2 mb-3">Vacaciones, viajes… No se podrá reservar en esas fechas.</p>
        <Card className="p-5 mb-10">
          {(libres ?? []).length ? (
            <ul className="mb-4 grid gap-2">
              {(libres ?? []).map((l: any) => (
                <li key={l.id} className="flex items-center gap-3 text-sm text-cx-noche">
                  <span className="flex-1">
                    {l.starts_on === l.ends_on ? l.starts_on : `${l.starts_on} → ${l.ends_on}`}
                    {l.note ? ` · ${l.note}` : ""}
                  </span>
                  <form action={quitarBloqueo}>
                    <input type="hidden" name="id" value={l.id} />
                    <button className={BTN_SECONDARY}>Quitar</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : null}
          <form action={añadirBloqueo} className="flex items-end gap-3 flex-wrap">
            <label className="text-xs text-cx-texto-2 grid gap-1">
              Desde
              <input type="date" name="desde" required className={INPUT} />
            </label>
            <label className="text-xs text-cx-texto-2 grid gap-1">
              Hasta (opcional)
              <input type="date" name="hasta" className={INPUT} />
            </label>
            <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-40">
              Nota
              <input type="text" name="nota" maxLength={120} className={INPUT} />
            </label>
            <button className={BTN_PRIMARY}>Añadir</button>
          </form>
        </Card>

        <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Ajustes de tus mentorías</h2>
        <p className="text-sm text-cx-texto-2 mb-3">
          Duración de cada sesión, cuántas sesiones incluye una compra y tu enlace de videollamada (Meet, Zoom…).
        </p>
        {(mentorias ?? []).length ? (
          <div className="grid gap-3">
            {(mentorias ?? []).map((m: any) => (
              <Card key={m.id} className="p-5">
                <p className="font-medium text-cx-noche mb-3">{m.title}</p>
                <form action={guardarAjustesMentoria} className="flex items-end gap-3 flex-wrap">
                  <input type="hidden" name="service_id" value={m.id} />
                  <label className="text-xs text-cx-texto-2 grid gap-1">
                    Duración (min)
                    <input type="number" name="duracion_min" min={15} max={480} step={5} defaultValue={m.duracion_min} className={`${INPUT} w-24`} />
                  </label>
                  <label className="text-xs text-cx-texto-2 grid gap-1">
                    Sesiones por compra
                    <input type="number" name="sesiones_incluidas" min={1} max={100} defaultValue={m.sesiones_incluidas} className={`${INPUT} w-24`} />
                  </label>
                  <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-56">
                    Enlace de videollamada
                    <input type="url" name="url_videollamada" placeholder="https://meet.google.com/…" defaultValue={m.url_videollamada ?? ""} className={INPUT} />
                  </label>
                  <button className={BTN_PRIMARY}>Guardar</button>
                </form>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState icon="servicios" title="Aún no tienes mentorías" text="Crea un servicio de tipo mentoría para poder recibir reservas." />
          </Card>
        )}
      </div>
    );
  }

  // ---------------- CLIENTE ----------------
  const [{ data: citas }, { data: accesos }] = await Promise.all([
    admin
      .from("bookings")
      .select("id, starts_at, status, join_url, provider_id, services ( title )")
      .eq("client_id", user.id)
      .gte("starts_at", ahora)
      .eq("status", "confirmada")
      .order("starts_at"),
    admin
      .from("content_access")
      .select("service_id, services ( id, title, type, duracion_min, sesiones_incluidas, provider_id )")
      .eq("client_id", user.id)
      .or(`expires_at.is.null,expires_at.gt.${ahora}`),
  ]);

  const vistos = new Set<string>();
  const mentoriasCompradas = (accesos ?? [])
    .map((a: any) => a.services)
    .filter((s: any) => s && s.type === "consult" && !vistos.has(s.id) && vistos.add(s.id));
  const restantes = await Promise.all(
    mentoriasCompradas.map((s: any) => sesionesRestantes(admin, user.id, s.id, s.sesiones_incluidas))
  );

  return (
    <div>
      <PageHeader title="Mis citas" subtitle="Tus mentorías reservadas y las sesiones que puedes reservar" />
      {aviso}

      <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Para reservar</h2>
      {mentoriasCompradas.length ? (
        <div className="grid gap-3 mb-10">
          {mentoriasCompradas.map((s: any, i: number) => (
            <Card key={s.id} className="p-4 flex items-center gap-3 flex-wrap">
              <div className="flex-1 basis-56 min-w-0">
                <p className="font-medium text-cx-noche">{s.title}</p>
                <p className="text-xs text-cx-texto-2">
                  {s.duracion_min} min · {restantes[i]} {restantes[i] === 1 ? "sesión disponible" : "sesiones disponibles"}
                </p>
              </div>
              {restantes[i] > 0 ? (
                <Link href={`/dashboard/agenda/reservar/${s.id}`} className={BTN_PRIMARY}>
                  Reservar sesión
                </Link>
              ) : (
                <Badge tone="gris">Sin sesiones</Badge>
              )}
            </Card>
          ))}
        </div>
      ) : (
        <Card className="mb-10">
          <EmptyState icon="bag" title="No tienes mentorías contratadas" text="Cuando compres una mentoría podrás reservar aquí tus sesiones." />
        </Card>
      )}

      <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Próximas citas</h2>
      {(citas ?? []).length ? (
        <div className="grid gap-3">
          {(citas ?? []).map((c: any) => (
            <Card key={c.id} className="p-4 flex items-center gap-3 flex-wrap">
              <div className="flex-1 basis-56 min-w-0">
                <p className="font-medium text-cx-noche capitalize">{fechaMadrid(c.starts_at)}</p>
                <p className="text-xs text-cx-texto-2">{c.services?.title} · hora de Madrid</p>
              </div>
              {c.join_url ? (
                <a href={c.join_url} target="_blank" rel="noopener noreferrer" className={BTN_PRIMARY}>
                  Unirme
                </a>
              ) : null}
              <form action={cancelarCita}>
                <input type="hidden" name="booking_id" value={c.id} />
                <button className={BTN_SECONDARY}>Cancelar</button>
              </form>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon="clock" title="No tienes citas próximas" />
        </Card>
      )}
      <p className="text-xs text-cx-texto-2 mt-4">Puedes cancelar gratis hasta {CANCELACION_CLIENTE_H} horas antes de la sesión.</p>
    </div>
  );
}
