"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { documentacionFaltante, hoyYmd, liberarReparto } from "@/lib/reparto-liberar";

const UUID = /^[0-9a-f-]{36}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const volver = (q: string) => redirect(`/admin/reparto?${q}`);

const txt = (f: FormData, k: string, max = 200) => {
  const v = String(f.get(k) ?? "").trim().slice(0, max);
  return v || null;
};

// Crea o actualiza la ficha de un beneficiario (closer, socio...).
export async function guardarBeneficiario(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const nombre = txt(formData, "nombre", 120);
  const rol = String(formData.get("rol") ?? "closer");
  const tipo = String(formData.get("tipo") ?? "autonomo");
  if (!nombre || !["closer", "socio", "otro"].includes(rol) || !["sociedad", "autonomo", "no_residente"].includes(tipo)) {
    return volver("error=datos");
  }
  const codigoRaw = (txt(formData, "codigo", 30) ?? "").toLowerCase();
  if (codigoRaw && !/^[a-z0-9-]{3,30}$/.test(codigoRaw)) return volver("error=codigo");
  if (rol === "closer" && !codigoRaw) return volver("error=codigo");

  const ret = Number(String(formData.get("retencion_irpf") ?? "0").replace(",", "."));
  if (!Number.isFinite(ret) || ret < 0 || ret > 100) return volver("error=datos");
  const cert = txt(formData, "certificado_residencia_hasta", 10);
  const mand = txt(formData, "mandato_firmado_en", 10);
  if ((cert && !FECHA.test(cert)) || (mand && !FECHA.test(mand))) return volver("error=datos");

  const gasto = Number(String(formData.get("gasto_transferencia_pct") ?? "0").replace(",", "."));
  if (!Number.isFinite(gasto) || gasto < 0 || gasto > 20) return volver("error=datos");
  const comisionRaw = String(formData.get("comision_pct") ?? "").trim().replace(",", ".");
  const comision = comisionRaw === "" ? null : Number(comisionRaw);
  if (comision !== null && (!Number.isFinite(comision) || comision <= 0 || comision > 100)) return volver("error=porcentaje");
  const via = String(formData.get("via_pago") ?? "stripe");
  if (!["stripe", "manual"].includes(via)) return volver("error=datos");

  const fila = {
    via_pago: via,
    comision_pct: comision,
    gasto_transferencia_pct: gasto,
    nombre,
    rol,
    tipo,
    nif: txt(formData, "nif", 40),
    pais: txt(formData, "pais", 60),
    direccion: txt(formData, "direccion", 200),
    email: txt(formData, "email", 120),
    retencion_irpf: ret,
    certificado_residencia_hasta: cert,
    mandato_firmado_en: mand,
    stripe_account_id: txt(formData, "stripe_account_id", 60),
    codigo: codigoRaw || null,
    activo: formData.get("activo") === "on",
    notas: txt(formData, "notas", 500),
  };

  const admin = createAdminClient();
  const { error } = UUID.test(id)
    ? await admin.from("beneficiarios").update(fila).eq("id", id)
    : await admin.from("beneficiarios").insert(fila);
  if (error) {
    console.error("[reparto] guardarBeneficiario:", error.message);
    return volver(error.code === "23505" ? "error=codigo-repetido" : "error=datos");
  }
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

// Añade o sustituye una línea del reparto de un servicio.
export async function guardarLineaReparto(formData: FormData) {
  await requireAdmin();
  const serviceId = String(formData.get("service_id") ?? "");
  const concepto = String(formData.get("concepto") ?? "");
  const benef = String(formData.get("beneficiario_id") ?? "");
  const base = String(formData.get("base") ?? "neto_proveedor");
  const pct = Number(String(formData.get("porcentaje") ?? "").replace(",", "."));
  if (!UUID.test(serviceId) || !["closer", "fijo"].includes(concepto)) return volver("error=datos");
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return volver("error=porcentaje");
  if (!["neto_proveedor", "base_imponible", "precio_final"].includes(base)) return volver("error=datos");
  if (concepto === "fijo" && !UUID.test(benef)) return volver("error=datos");

  const admin = createAdminClient();
  // Una línea por closer y servicio, y una por beneficiario fijo: se reemplaza.
  const borrar = admin.from("reparto_servicio").delete().eq("service_id", serviceId);
  await (concepto === "closer" ? borrar.eq("concepto", "closer") : borrar.eq("concepto", "fijo").eq("beneficiario_id", benef));
  const { error } = await admin.from("reparto_servicio").insert({
    service_id: serviceId,
    concepto,
    beneficiario_id: concepto === "fijo" ? benef : null,
    porcentaje: pct,
    base: concepto === "closer" ? base : "neto_proveedor",
  });
  if (error) {
    console.error("[reparto] guardarLineaReparto:", error.message);
    return volver("error=datos");
  }
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

export async function borrarLineaReparto(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return volver("error=datos");
  await createAdminClient().from("reparto_servicio").delete().eq("id", id);
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

// ---- Pagos del reparto ----

// Ejecuta ahora la revisión diaria: paga o libera las comisiones cuyo plazo ya ha pasado.
export async function ejecutarLiberacion() {
  await requireAdmin();
  const r = await liberarReparto(createAdminClient());
  revalidatePath("/admin/reparto");
  volver(`info=${encodeURIComponent(`Pagadas ${r.pagadas} · para pago manual ${r.liberadas} · bloqueadas ${r.bloqueadas} · anuladas ${r.anuladas} · errores ${r.errores}`)}`);
}

// Solo para pruebas: adelanta a hoy la fecha de liberación de una línea.
export async function adelantarFecha(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return volver("error=datos");
  await createAdminClient().from("reparto_lineas").update({ liberar_desde: hoyYmd() }).eq("id", id).eq("estado", "pendiente");
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

// Marca como pagada a mano (transferencia bancaria) una línea. No se permite sin la documentación en regla.
export async function marcarPagadaManual(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const ref = String(formData.get("referencia") ?? "").trim().slice(0, 120);
  if (!UUID.test(id)) return volver("error=datos");
  const admin = createAdminClient();
  const { data: l } = await admin
    .from("reparto_lineas")
    .select("id, importe, estado, beneficiarios ( activo, tipo, mandato_firmado_en, certificado_residencia_hasta, gasto_transferencia_pct )")
    .eq("id", id)
    .maybeSingle();
  const b = (l as any)?.beneficiarios;
  if (!l || !b || !["pendiente", "liberada"].includes((l as any).estado)) return volver("error=datos");
  if (documentacionFaltante(b)) return volver("error=docs");
  const gasto = Math.round(Number((l as any).importe) * Number(b.gasto_transferencia_pct ?? 0)) / 100;
  await admin
    .from("reparto_lineas")
    .update({ estado: "pagada", pagada_en: new Date().toISOString(), gasto_transferencia: gasto, nota: ref ? `Pago manual · ${ref}` : "Pago manual" })
    .eq("id", id);
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

export async function anularLinea(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return volver("error=datos");
  await createAdminClient()
    .from("reparto_lineas")
    .update({ estado: "anulada", nota: "Anulada desde Admin" })
    .eq("id", id)
    .in("estado", ["pendiente", "liberada"]);
  revalidatePath("/admin/reparto");
  volver("ok=1");
}

// Crea (si hace falta) la cuenta conectada de un beneficiario y genera su enlace de alta en Stripe.
export async function crearEnlaceStripe(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const pais = String(formData.get("pais") ?? "ES");
  if (!UUID.test(id) || !["ES", "US"].includes(pais)) return volver("error=datos");
  const admin = createAdminClient();
  const { data: b } = await admin.from("beneficiarios").select("id, nombre, tipo, email, stripe_account_id").eq("id", id).maybeSingle();
  if (!b) return volver("error=datos");

  let url = "";
  try {
    let accountId = b.stripe_account_id as string | null;
    if (!accountId) {
      const cuenta = await stripe.accounts.create(
        {
          type: "express",
          country: pais,
          ...(b.email ? { email: b.email } : {}),
          business_type: b.tipo === "sociedad" ? "company" : "individual",
          capabilities: { transfers: { requested: true } },
          tos_acceptance: { service_agreement: "full" },
          metadata: { beneficiario_id: b.id },
        },
        { idempotencyKey: `coxiro-benef-${b.id}-${pais}` }
      );
      accountId = cuenta.id;
      await admin.from("beneficiarios").update({ stripe_account_id: accountId, pais: pais === "US" ? "Estados Unidos" : undefined }).eq("id", b.id);
    }
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.coxiro.es";
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${site}/admin/reparto`,
      return_url: `${site}/admin/reparto`,
      type: "account_onboarding",
    });
    url = link.url;
  } catch (e: any) {
    console.error("[reparto] crearEnlaceStripe:", e?.message);
    return volver(`error=stripe&detalle=${encodeURIComponent(String(e?.message ?? "").slice(0, 200))}`);
  }
  volver(`enlace=${encodeURIComponent(url)}`);
}

// Pregunta a Stripe si la cuenta de un beneficiario ya puede recibir transferencias.
export async function comprobarCuentaStripe(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return volver("error=datos");
  const { data: b } = await createAdminClient().from("beneficiarios").select("nombre, stripe_account_id").eq("id", id).maybeSingle();
  if (!b?.stripe_account_id) return volver(`info=${encodeURIComponent(`${b?.nombre ?? "El beneficiario"} no tiene cuenta de Stripe todavía.`)}`);
  try {
    const a = await stripe.accounts.retrieve(b.stripe_account_id);
    const ok = a.capabilities?.transfers === "active";
    const falta = (a.requirements?.currently_due ?? []).length;
    return volver(`info=${encodeURIComponent(`${b.nombre}: ${ok ? "puede recibir transferencias" : `todavía no puede recibir transferencias (faltan ${falta} datos por completar en Stripe)`}.`)}`);
  } catch (e: any) {
    return volver(`error=stripe&detalle=${encodeURIComponent(String(e?.message ?? "").slice(0, 200))}`);
  }
}
