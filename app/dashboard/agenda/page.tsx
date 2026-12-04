import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rolEfectivo } from "@/lib/admin/vista";
import { Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, PageHeader } from "@/components/dashboard/ui";
import { fechaMadrid } from "@/lib/fechas";
import { DIAS_SEMANA, CANCELACION_CLIENTE_H, sesionesRestantes, hoyMadrid, sumarDias, diaSemana } from "@/lib/agenda";
import GuardarBtn from "@/components/dashboard/GuardarBtn";
import CalendarioMes, { type DiaCalendario } from "@/components/dashboard/CalendarioMes";
import {
  cancelarCita,
  guardarDisponibilidad,
  añadirBloqueo,
  quitarBloqueo,
  guardarAjustesMentoria,
  cambiarEnlaceCita,
  proponerCita,
  aceptarPropuesta,
  rechazarPropuesta,
} from "./actions";

export const dynamic = "force-dynamic";

const horaMadrid = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
const diaMadrid = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const minutos = (t: string) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));

// Rango UTC que cubre todo el mes (con un día de margen por la zona horaria).
function rangoMes(mes: string) {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    desde: `${sumarDias(`${mes}-01`, -1)}T00:00:00Z`,
    hasta: `${sumarDias(`${mes}-${String(ultimo).padStart(2, "0")}`, 2)}T00:00:00Z`,
    ultimo,
  };
}

const ERRORES_PROPUESTA: Record<string, string> = {
  propuesta_datos: "Revisa los datos de la propuesta: cliente, fecha y hora.",
  propuesta_pasada: "La fecha y hora deben ser futuras (con al menos 30 minutos de margen).",
  propuesta_acceso: "Ese cliente ya no tiene acceso a la mentoría.",
  propuesta_sin_sesiones: "A ese cliente no le quedan sesiones por reservar.",
  propuesta_ocupado: "Ya tienes una cita o propuesta que se solapa con esa hora.",
};

const INPUT = "rounded-lg border border-cx-borde bg-white px-2.5 py-1.5 text-sm text-cx-noche";

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{
    reservada?: string;
    error?: string;
    m?: string;
    propuesta?: string;
    aceptada?: string;
    rechazada?: string;
  }>;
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
  const hoy = hoyMadrid();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? "") ? (sp.m as string) : hoy.slice(0, 7);
  const rango = rangoMes(mes);

  const aviso = sp.reservada ? (
    <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">Cita reservada. Te hemos enviado un email con los detalles.</p>
  ) : sp.propuesta ? (
    <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">
      Propuesta enviada. Tu cliente recibirá un email para aceptarla o proponer otra hora.
    </p>
  ) : sp.aceptada ? (
    <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">Cita confirmada. Te hemos enviado un email con los detalles.</p>
  ) : sp.rechazada ? (
    <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">Hemos avisado a tu profesional de que ese horario no te encaja.</p>
  ) : sp.error && ERRORES_PROPUESTA[sp.error] ? (
    <p className="mb-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">{ERRORES_PROPUESTA[sp.error]}</p>
  ) : sp.error === "tarde" ? (
    <p className="mb-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">
      Solo puedes cancelar hasta {CANCELACION_CLIENTE_H} horas antes. Escribe a tu profesional para cambiarla.
    </p>
  ) : sp.error === "enlace" ? (
    <p className="mb-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">
      Ese enlace no es válido. Pega la dirección completa de la videollamada (por ejemplo https://meet.google.com/abc-defg-hij).
    </p>
  ) : null;

  // ---------------- PROFESIONAL ----------------
  if (esProveedor) {
    const [{ data: citas }, { data: disp }, { data: libres }, { data: mentorias }, { data: citasMes }] = await Promise.all([
      admin
        .from("bookings")
        .select("id, starts_at, status, client_id, join_url, nota, services ( title )")
        .eq("provider_id", user.id)
        .in("status", ["confirmada", "propuesta"])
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
      admin
        .from("bookings")
        .select("id, starts_at, status, client_id, join_url, services ( title )")
        .eq("provider_id", user.id)
        .in("status", ["confirmada", "propuesta"])
        .gte("starts_at", rango.desde)
        .lt("starts_at", rango.hasta)
        .order("starts_at"),
    ]);
    // Clientes a quienes se puede proponer una sesión: han comprado una mentoría tuya y les quedan sesiones.
    const { data: accesosProv } = await admin
      .from("content_access")
      .select("client_id, service_id, services!inner ( id, title, type, provider_id, sesiones_incluidas )")
      .eq("services.provider_id", user.id)
      .eq("services.type", "consult")
      .or(`expires_at.is.null,expires_at.gt.${ahora}`);
    const parejas = new Map<string, any>();
    for (const a of accesosProv ?? []) parejas.set(`${(a as any).service_id}|${(a as any).client_id}`, a);
    const candidatos = (
      await Promise.all(
        [...parejas.entries()].map(async ([clave, a]: [string, any]) => ({
          clave,
          clientId: a.client_id as string,
          titulo: a.services.title as string,
          restantes: await sesionesRestantes(admin, a.client_id, a.service_id, a.services.sesiones_incluidas),
        }))
      )
    ).filter((c) => c.restantes > 0);
    const ids = [
      ...new Set([...(citas ?? []), ...(citasMes ?? [])].map((c: any) => c.client_id).concat(candidatos.map((c) => c.clientId))),
    ];
    const { data: clientes } = ids.length
      ? await admin.from("clients").select("user_id, billing_name").in("user_id", ids)
      : { data: [] };
    const { data: correos } = ids.length ? await admin.from("users").select("id, email").in("id", ids) : { data: [] };
    const correoDe = new Map((correos ?? []).map((u: any) => [u.id, u.email]));
    const nombre = new Map((clientes ?? []).map((c: any) => [c.user_id, c.billing_name]));
    const ventana = new Map((disp ?? []).map((v: any) => [v.weekday, v]));
    const proximas = citas ?? [];

    // Calendario: verde = libre, naranja = con citas y aún con huecos, rojo = completo, gris = no atiendes.
    const duracion = Math.min(...(mentorias ?? []).map((m: any) => Number(m.duracion_min) || 60), 480);
    const porDia = new Map<string, any[]>();
    for (const c of citasMes ?? []) {
      const k = diaMadrid((c as any).starts_at);
      porDia.set(k, [...(porDia.get(k) ?? []), c]);
    }
    const dias: Record<string, DiaCalendario> = {};
    for (let d = 1; d <= rango.ultimo; d++) {
      const ymd = `${mes}-${String(d).padStart(2, "0")}`;
      const lista = porDia.get(ymd) ?? [];
      const citasDia = lista.map((c: any) => ({
        hora: horaMadrid(c.starts_at),
        titulo: `${c.services?.title ?? "Mentoría"} · ${nombre.get(c.client_id) ?? "Cliente"}${
          c.status === "propuesta" ? " (pendiente de respuesta)" : ""
        }`,
        enlace: c.join_url,
      }));
      const bloqueo = (libres ?? []).find((l: any) => l.starts_on <= ymd && ymd <= l.ends_on);
      const v: any = ventana.get(diaSemana(ymd));
      let tono: DiaCalendario["tono"] = "gris";
      let ocupacion: number | undefined;
      let nota = "No atiendes este día";
      if (bloqueo) {
        nota = `Bloqueado${bloqueo.note ? `: ${bloqueo.note}` : ""}`;
      } else if (v) {
        const capacidad = Math.max(1, Math.floor((minutos(v.end_time) - minutos(v.start_time)) / duracion));
        ocupacion = Math.min(1, lista.length / capacidad);
        tono = lista.length === 0 ? "verde" : lista.length >= capacidad ? "rojo" : "naranja";
        nota = `${capacidad - Math.min(capacidad, lista.length)} de ${capacidad} huecos libres`;
      }
      if (lista.length && tono === "gris") tono = "naranja";
      dias[ymd] = { tono, citas: citasDia, nota, ocupacion };
    }

    return (
      <div>
        <PageHeader title="Agenda" subtitle="Tus próximas mentorías, tu disponibilidad y los ajustes de cada servicio" />
        {aviso}

        <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Calendario</h2>
        <div className="mb-10">
          <CalendarioMes
            mes={mes}
            base="/dashboard/agenda"
            dias={dias}
            degradado
            leyenda={[{ tono: "gris", texto: "No atiendes / bloqueado" }]}
          />
        </div>

        <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Proponer una cita a un cliente</h2>
        <p className="text-sm text-cx-texto-2 mb-3">
          Elige un cliente que haya comprado tu mentoría, el día y la hora (hora de Madrid). Le llegará un email para
          aceptarla o proponer otra hora. Hasta que responda, ese hueco queda reservado.
        </p>
        <Card className="p-5 mb-10">
          {candidatos.length ? (
            <form action={proponerCita} className="grid gap-3">
              <div className="flex items-end gap-3 flex-wrap">
                <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-64">
                  Cliente y mentoría
                  <select name="destino" required className={INPUT}>
                    {candidatos.map((c) => (
                      <option key={c.clave} value={c.clave}>
                        {nombre.get(c.clientId) ?? correoDe.get(c.clientId) ?? "Cliente"} · {c.titulo} ({c.restantes}{" "}
                        {c.restantes === 1 ? "sesión" : "sesiones"})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-cx-texto-2 grid gap-1">
                  Día
                  <input type="date" name="fecha" required min={hoy} className={INPUT} />
                </label>
                <label className="text-xs text-cx-texto-2 grid gap-1">
                  Hora
                  <input type="time" name="hora" required className={INPUT} />
                </label>
              </div>
              <div className="flex items-end gap-3 flex-wrap">
                <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-64">
                  Enlace de la videollamada (opcional; si lo dejas vacío se usa el de la mentoría)
                  <input type="text" name="enlace" placeholder="https://meet.google.com/…" className={INPUT} />
                </label>
                <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-64">
                  Mensaje para tu cliente (opcional)
                  <input type="text" name="nota" maxLength={400} className={INPUT} />
                </label>
                <GuardarBtn className={BTN_PRIMARY}>Enviar propuesta</GuardarBtn>
              </div>
            </form>
          ) : (
            <p className="text-sm text-cx-texto-2">
              Cuando un cliente compre una mentoría tuya y le queden sesiones, podrás proponerle una cita aquí.
            </p>
          )}
        </Card>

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
                {c.status === "propuesta" && <Badge tone="ambar">Pendiente de respuesta</Badge>}
                <form action={cancelarCita}>
                  <input type="hidden" name="booking_id" value={c.id} />
                  <button className={BTN_SECONDARY}>{c.status === "propuesta" ? "Retirar propuesta" : "Cancelar"}</button>
                </form>
                {c.status === "confirmada" && (
                <form action={cambiarEnlaceCita} className="basis-full flex items-end gap-2 flex-wrap">
                  <input type="hidden" name="booking_id" value={c.id} />
                  <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-56">
                    Enlace de esta cita (sustituye al de la mentoría y se avisa al cliente)
                    <input
                      type="text"
                      name="join_url"
                      placeholder="https://meet.google.com/…"
                      defaultValue={c.join_url ?? ""}
                      className={INPUT}
                    />
                  </label>
                  <GuardarBtn className={BTN_SECONDARY}>Guardar enlace</GuardarBtn>
                </form>
                )}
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
              <GuardarBtn className={BTN_PRIMARY}>Guardar disponibilidad</GuardarBtn>
            </div>
          </form>
          <div className="mt-4 pt-4 border-t border-cx-borde text-sm">
            <p className="text-xs text-cx-texto-2 mb-1">Horario guardado</p>
            {(disp ?? []).length ? (
              <ul className="grid gap-0.5 text-cx-noche">
                {[1, 2, 3, 4, 5, 6, 7]
                  .filter((d) => ventana.get(d))
                  .map((d) => {
                    const v: any = ventana.get(d);
                    return (
                      <li key={d}>
                        {DIAS_SEMANA[d]}: {String(v.start_time).slice(0, 5)} a {String(v.end_time).slice(0, 5)}
                      </li>
                    );
                  })}
              </ul>
            ) : (
              <p className="text-cx-texto-2">Todavía no has guardado ningún horario.</p>
            )}
          </div>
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
            <GuardarBtn className={BTN_PRIMARY}>Añadir</GuardarBtn>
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
                <p className="font-medium text-cx-noche">{m.title}</p>
                <p className="text-xs text-cx-texto-2 mb-3">
                  {m.url_videollamada ? (
                    <>
                      Enlace guardado:{" "}
                      <a href={m.url_videollamada} target="_blank" rel="noopener noreferrer" className="text-cx-prof underline">
                        {m.url_videollamada}
                      </a>
                    </>
                  ) : (
                    "Todavía no hay enlace guardado."
                  )}
                </p>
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
                    <input type="text" name="url_videollamada" placeholder="https://meet.google.com/…" defaultValue={m.url_videollamada ?? ""} className={INPUT} />
                  </label>
                  <GuardarBtn className={BTN_PRIMARY}>Guardar</GuardarBtn>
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
  const [{ data: propuestas }, { data: citas }, { data: citasMesCli }, { data: accesos }] = await Promise.all([
    admin
      .from("bookings")
      .select("id, starts_at, nota, provider_id, service_id, services ( title )")
      .eq("client_id", user.id)
      .eq("status", "propuesta")
      .gte("starts_at", ahora)
      .order("starts_at"),
    admin
      .from("bookings")
      .select("id, starts_at, status, join_url, provider_id, services ( title )")
      .eq("client_id", user.id)
      .gte("starts_at", ahora)
      .eq("status", "confirmada")
      .order("starts_at"),
    admin
      .from("bookings")
      .select("id, starts_at, join_url, services ( title )")
      .eq("client_id", user.id)
      .eq("status", "confirmada")
      .gte("starts_at", rango.desde)
      .lt("starts_at", rango.hasta)
      .order("starts_at"),
    admin
      .from("content_access")
      .select("service_id, services ( id, title, type, duracion_min, sesiones_incluidas, provider_id )")
      .eq("client_id", user.id)
      .or(`expires_at.is.null,expires_at.gt.${ahora}`),
  ]);

  const provIds = [...new Set((propuestas ?? []).map((p: any) => p.provider_id))];
  const { data: provs } = provIds.length
    ? await admin.from("providers").select("user_id, business_name").in("user_id", provIds)
    : { data: [] };
  const nombreProv = new Map((provs ?? []).map((p: any) => [p.user_id, p.business_name]));

  const vistos = new Set<string>();
  const mentoriasCompradas = (accesos ?? [])
    .map((a: any) => a.services)
    .filter((s: any) => s && s.type === "consult" && !vistos.has(s.id) && vistos.add(s.id));
  const restantes = await Promise.all(
    mentoriasCompradas.map((s: any) => sesionesRestantes(admin, user.id, s.id, s.sesiones_incluidas))
  );

  const diasCli: Record<string, DiaCalendario> = {};
  for (let d = 1; d <= rango.ultimo; d++) {
    const ymd = `${mes}-${String(d).padStart(2, "0")}`;
    diasCli[ymd] = { tono: "gris", citas: [], nota: "Sin citas" };
  }
  for (const c of citasMesCli ?? []) {
    const k = diaMadrid((c as any).starts_at);
    if (!diasCli[k]) continue;
    diasCli[k].tono = "azul";
    diasCli[k].citas.push({
      hora: horaMadrid((c as any).starts_at),
      titulo: (c as any).services?.title ?? "Mentoría",
      enlace: (c as any).join_url,
    });
  }

  return (
    <div>
      <PageHeader title="Mis citas" subtitle="Tus mentorías reservadas y las sesiones que puedes reservar" />
      {aviso}

      {(propuestas ?? []).length > 0 && (
        <div className="mb-10">
          <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Propuestas de tu profesional</h2>
          <div className="grid gap-3">
            {(propuestas ?? []).map((p: any) => (
              <Card key={p.id} className="p-4 border-cx-celeste">
                <p className="font-medium text-cx-noche capitalize">{fechaMadrid(p.starts_at)} (hora de Madrid)</p>
                <p className="text-xs text-cx-texto-2 mb-1">
                  {p.services?.title} · {nombreProv.get(p.provider_id) ?? "Tu profesional"}
                </p>
                {p.nota ? <p className="text-sm text-cx-noche mb-2">“{p.nota}”</p> : null}
                <div className="flex items-center gap-3 flex-wrap mt-3">
                  <form action={aceptarPropuesta}>
                    <input type="hidden" name="booking_id" value={p.id} />
                    <button className={BTN_PRIMARY}>Aceptar esta hora</button>
                  </form>
                  <Link href={`/dashboard/agenda/reservar/${p.service_id}?cambiar=${p.id}`} className={BTN_SECONDARY}>
                    Elegir otra hora
                  </Link>
                </div>
                <details className="mt-3">
                  <summary className="text-xs text-cx-texto-2 cursor-pointer">Prefiero escribir a mi profesional</summary>
                  <form action={rechazarPropuesta} className="flex items-end gap-2 flex-wrap mt-2">
                    <input type="hidden" name="booking_id" value={p.id} />
                    <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-48">
                      Dile qué horario te encaja (se anula esta propuesta)
                      <input type="text" name="mensaje" maxLength={400} className={INPUT} />
                    </label>
                    <button className={BTN_SECONDARY}>Enviar</button>
                  </form>
                </details>
              </Card>
            ))}
          </div>
        </div>
      )}

      <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Calendario</h2>
      <div className="mb-10">
        <CalendarioMes
          mes={mes}
          base="/dashboard/agenda"
          dias={diasCli}
          leyenda={[
            { tono: "azul", texto: "Tienes cita" },
            { tono: "gris", texto: "Sin citas" },
          ]}
        />
      </div>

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
