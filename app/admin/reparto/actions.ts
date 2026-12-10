"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";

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

  const fila = {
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
  if (!["neto_proveedor", "base_imponible"].includes(base)) return volver("error=datos");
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
