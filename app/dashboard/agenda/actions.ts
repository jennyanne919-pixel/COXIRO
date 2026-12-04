"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tieneAcceso } from "@/lib/content-access";
import { huecosLibres, sesionesRestantes, CANCELACION_CLIENTE_H } from "@/lib/agenda";
import { avisarCita } from "@/lib/agenda-avisos";
import { madridAIso } from "@/lib/fechas";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

async function usuario() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

const refrescar = () => revalidatePath("/dashboard/agenda");

// ---------- Cliente ----------

export async function reservarSesion(formData: FormData) {
  const serviceId = String(formData.get("service_id") ?? "");
  const inicio = String(formData.get("starts_at") ?? "");
  const reemplaza = String(formData.get("reemplaza") ?? "");
  const user = await usuario();
  if (!user || !serviceId || !inicio) redirect("/dashboard/agenda");

  const admin = createAdminClient();
  const volver = (e: string) =>
    redirect(`/dashboard/agenda/reservar/${serviceId}?error=${e}${reemplaza ? `&cambiar=${reemplaza}` : ""}`);

  // Si el cliente elige otra hora en lugar de la propuesta, esa propuesta se sustituye por la nueva cita.
  let propuestaAnterior: { id: string } | null = null;
  if (/^[0-9a-f-]{36}$/i.test(reemplaza)) {
    const { data: p } = await admin
      .from("bookings")
      .select("id, client_id, service_id, status, starts_at")
      .eq("id", reemplaza)
      .maybeSingle();
    if (p && p.client_id === user.id && p.service_id === serviceId && p.status === "propuesta" && new Date(p.starts_at).getTime() > Date.now()) {
      propuestaAnterior = { id: p.id };
    }
  }

  const { data: servicio } = await admin
    .from("services")
    .select("id, provider_id, type, is_active, duracion_min, sesiones_incluidas, url_videollamada")
    .eq("id", serviceId)
    .maybeSingle();
  if (!servicio || servicio.type !== "consult") return volver("servicio");

  // Solo quien ha comprado la mentoría y aún tiene sesiones disponibles.
  if (!(await tieneAcceso(admin, user.id, serviceId))) return volver("acceso");
  // La propuesta que se sustituye ya cuenta como una sesión usada.
  if (!propuestaAnterior && (await sesionesRestantes(admin, user.id, serviceId, servicio.sesiones_incluidas)) < 1) return volver("sin_sesiones");

  // El hueco se vuelve a comprobar en el servidor: no vale una hora inventada.
  const huecos = await huecosLibres(admin, servicio.provider_id, servicio.duracion_min);
  const hueco = huecos.find((h) => h.iso === inicio);
  if (!hueco) return volver("ocupado");

  if (propuestaAnterior) {
    await admin
      .from("bookings")
      .update({
        status: "cancelada",
        cancelled_by: user.id,
        cancelled_at: new Date().toISOString(),
        respuesta: "El cliente ha elegido otra hora.",
      })
      .eq("id", propuestaAnterior.id)
      .eq("status", "propuesta");
  }

  const { data: cita, error } = await admin
    .from("bookings")
    .insert({
      provider_id: servicio.provider_id,
      client_id: user.id,
      service_id: serviceId,
      starts_at: hueco.iso,
      ends_at: hueco.fin,
      join_url: servicio.url_videollamada,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !cita) {
    // La restricción de solapes protege la carrera entre dos reservas; si falla, la propuesta vuelve a su sitio.
    if (propuestaAnterior) {
      await admin
        .from("bookings")
        .update({ status: "propuesta", cancelled_by: null, cancelled_at: null, respuesta: null })
        .eq("id", propuestaAnterior.id)
        .eq("status", "cancelada");
    }
    return volver("ocupado");
  }

  if (propuestaAnterior) {
    // Al cliente le llega la confirmación normal; al profesional, con el aviso de que cambió la hora propuesta.
    await avisarCita(admin, cita.id, "confirmada", ["cliente"]);
    await avisarCita(admin, cita.id, "confirmada", ["proveedor"], "Tu cliente ha elegido esta hora entre tu disponibilidad en lugar de la que propusiste.");
  } else {
    await avisarCita(admin, cita.id, "confirmada");
  }
  refrescar();
  redirect("/dashboard/agenda?reservada=1");
}

// Cancela una cita: el cliente hasta 24 h antes; el profesional, cuando quiera.
export async function cancelarCita(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const user = await usuario();
  if (!user || !id) return;

  const admin = createAdminClient();
  const { data: b } = await admin
    .from("bookings")
    .select("id, provider_id, client_id, starts_at, status")
    .eq("id", id)
    .maybeSingle();
  if (!b || !["confirmada", "propuesta"].includes(b.status)) return;

  const esProveedor = b.provider_id === user.id;
  const esCliente = b.client_id === user.id;
  if (!esProveedor && !esCliente) return;
  if (new Date(b.starts_at).getTime() < Date.now()) return;

  if (esCliente && !esProveedor && b.status === "confirmada") {
    const horas = (new Date(b.starts_at).getTime() - Date.now()) / 3600_000;
    if (horas < CANCELACION_CLIENTE_H) redirect("/dashboard/agenda?error=tarde");
  }

  const { data: hecha } = await admin
    .from("bookings")
    .update({ status: "cancelada", cancelled_by: user.id, cancelled_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["confirmada", "propuesta"])
    .select("id");
  if (!hecha?.length) return;

  // El aviso va a la otra parte (y a quien cancela, como constancia).
  await avisarCita(admin, id, "cancelada");
  refrescar();
}

// ---------- Profesional ----------

async function comoProfesional() {
  const user = await usuario();
  if (!user) return null;
  const { data } = await createAdminClient().from("providers").select("user_id").eq("user_id", user.id).maybeSingle();
  return data ? user : null;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// Una ventana por día (lunes a domingo). Hora vacía = no atiende ese día.
export async function guardarDisponibilidad(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  const filas: { provider_id: string; weekday: number; start_time: string; end_time: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const ini = String(formData.get(`ini_${d}`) ?? "");
    const fin = String(formData.get(`fin_${d}`) ?? "");
    if (HORA.test(ini) && HORA.test(fin) && fin > ini) {
      filas.push({ provider_id: user.id, weekday: d, start_time: ini, end_time: fin });
    }
  }
  const admin = createAdminClient();
  await admin.from("provider_availability").delete().eq("provider_id", user.id);
  if (filas.length) await admin.from("provider_availability").insert(filas);
  refrescar();
}

export async function añadirBloqueo(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  const desde = String(formData.get("desde") ?? "");
  const hasta = String(formData.get("hasta") ?? "") || desde;
  const nota = String(formData.get("nota") ?? "").trim().slice(0, 120) || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta) || hasta < desde) return;
  await createAdminClient()
    .from("provider_time_off")
    .insert({ provider_id: user.id, starts_on: desde, ends_on: hasta, note: nota });
  refrescar();
}

export async function quitarBloqueo(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  await createAdminClient()
    .from("provider_time_off")
    .delete()
    .eq("id", String(formData.get("id") ?? ""))
    .eq("provider_id", user.id);
  refrescar();
}

// Acepta "meet.google.com/abc" o "https://…". Solo https. Vacío = sin enlace.
function normalizarUrl(raw: string): string | null | "mala" {
  const t = raw.trim();
  if (!t) return null;
  const con = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(con);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return "mala";
    return u.toString().slice(0, 500);
  } catch {
    return "mala";
  }
}

export async function guardarAjustesMentoria(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  const id = String(formData.get("service_id") ?? "");
  const duracion = Math.min(480, Math.max(15, Math.round(Number(formData.get("duracion_min")) || 60)));
  const sesiones = Math.min(100, Math.max(1, Math.round(Number(formData.get("sesiones_incluidas")) || 1)));
  const url = normalizarUrl(String(formData.get("url_videollamada") ?? ""));
  if (url === "mala") redirect("/dashboard/agenda?error=enlace");
  await createAdminClient()
    .from("services")
    .update({ duracion_min: duracion, sesiones_incluidas: sesiones, url_videollamada: url })
    .eq("id", id)
    .eq("provider_id", user.id)
    .eq("type", "consult");
  refrescar();
}

// Enlace propio de una cita: prevalece sobre el de la mentoría y se avisa al cliente por email.
export async function cambiarEnlaceCita(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  const id = String(formData.get("booking_id") ?? "");
  const url = normalizarUrl(String(formData.get("join_url") ?? ""));
  if (url === "mala") redirect("/dashboard/agenda?error=enlace");
  const admin = createAdminClient();
  const { data: b } = await admin
    .from("bookings")
    .select("id, provider_id, status, starts_at, join_url")
    .eq("id", id)
    .maybeSingle();
  if (!b || b.provider_id !== user.id || b.status !== "confirmada") return;
  if (new Date(b.starts_at).getTime() < Date.now()) return;
  if ((b.join_url ?? null) === url) return;
  await admin.from("bookings").update({ join_url: url }).eq("id", id);
  if (url) await avisarCita(admin, id, "enlace", ["cliente"]);
  refrescar();
}

// ---------- Propuestas de cita (el profesional propone, el cliente responde) ----------

// El profesional propone una sesión a un cliente que ya ha comprado la mentoría.
export async function proponerCita(formData: FormData) {
  const user = await comoProfesional();
  if (!user) return;
  const [serviceId, clientId] = String(formData.get("destino") ?? "").split("|");
  const fecha = String(formData.get("fecha") ?? "");
  const hora = String(formData.get("hora") ?? "");
  const nota = String(formData.get("nota") ?? "").trim().slice(0, 400);
  const enlaceRaw = String(formData.get("enlace") ?? "");
  const volver = (e: string) => redirect(`/dashboard/agenda?error=${e}`);

  if (!serviceId || !clientId || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !HORA.test(hora)) return volver("propuesta_datos");
  const enlace = normalizarUrl(enlaceRaw);
  if (enlace === "mala") return volver("enlace");
  const inicio = madridAIso(`${fecha}T${hora}`);
  if (!inicio || new Date(inicio).getTime() < Date.now() + 30 * 60_000) return volver("propuesta_pasada");

  const admin = createAdminClient();
  const { data: servicio } = await admin
    .from("services")
    .select("id, provider_id, type, duracion_min, sesiones_incluidas, url_videollamada")
    .eq("id", serviceId)
    .eq("provider_id", user.id)
    .maybeSingle();
  if (!servicio || servicio.type !== "consult") return volver("propuesta_datos");
  if (!(await tieneAcceso(admin, clientId, serviceId))) return volver("propuesta_acceso");
  if ((await sesionesRestantes(admin, clientId, serviceId, servicio.sesiones_incluidas)) < 1) return volver("propuesta_sin_sesiones");

  const fin = new Date(new Date(inicio).getTime() + servicio.duracion_min * 60_000).toISOString();
  const { data: cita, error } = await admin
    .from("bookings")
    .insert({
      provider_id: user.id,
      client_id: clientId,
      service_id: serviceId,
      starts_at: inicio,
      ends_at: fin,
      status: "propuesta",
      join_url: enlace ?? servicio.url_videollamada,
      nota: nota || null,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !cita) return volver("propuesta_ocupado");

  await avisarCita(admin, cita.id, "propuesta", ["cliente"], nota || undefined);
  refrescar();
  redirect("/dashboard/agenda?propuesta=1");
}

// El cliente acepta: la cita pasa a confirmada y se avisa a los dos.
export async function aceptarPropuesta(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const user = await usuario();
  if (!user || !id) return;
  const admin = createAdminClient();
  const { data: b } = await admin
    .from("bookings")
    .select("id, client_id, status, starts_at")
    .eq("id", id)
    .maybeSingle();
  if (!b || b.client_id !== user.id || b.status !== "propuesta") return;
  if (new Date(b.starts_at).getTime() < Date.now()) redirect("/dashboard/agenda?error=propuesta_pasada");

  const { data: hecha } = await admin
    .from("bookings")
    .update({ status: "confirmada" })
    .eq("id", id)
    .eq("status", "propuesta")
    .select("id");
  if (!hecha?.length) return;
  await avisarCita(admin, id, "confirmada");
  refrescar();
  redirect("/dashboard/agenda?aceptada=1");
}

// El cliente dice que no le va bien: se libera el hueco y se avisa al profesional con su mensaje.
export async function rechazarPropuesta(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const mensaje = String(formData.get("mensaje") ?? "").trim().slice(0, 400);
  const user = await usuario();
  if (!user || !id) return;
  const admin = createAdminClient();
  const { data: b } = await admin.from("bookings").select("id, client_id, status").eq("id", id).maybeSingle();
  if (!b || b.client_id !== user.id || b.status !== "propuesta") return;

  const { data: hecha } = await admin
    .from("bookings")
    .update({
      status: "cancelada",
      cancelled_by: user.id,
      cancelled_at: new Date().toISOString(),
      respuesta: mensaje || null,
    })
    .eq("id", id)
    .eq("status", "propuesta")
    .select("id");
  if (!hecha?.length) return;
  await avisarCita(admin, id, "rechazada", ["proveedor"], mensaje || undefined);
  refrescar();
  redirect("/dashboard/agenda?rechazada=1");
}
