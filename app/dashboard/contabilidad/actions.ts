"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIAS_GASTO } from "@/lib/proveedor/contabilidad";

const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

async function proveedorId() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from("providers").select("user_id").eq("user_id", user.id).maybeSingle();
  return data ? user.id : null;
}

export async function crearGastoProveedor(formData: FormData) {
  const uid = await proveedorId();
  if (!uid) redirect("/dashboard");

  const fecha = String(formData.get("fecha") ?? "");
  const concepto = String(formData.get("concepto") ?? "").trim().slice(0, 200);
  const categoria = String(formData.get("categoria") ?? "");
  const base = num(formData.get("base"));
  const cuotaRaw = String(formData.get("cuota") ?? "").trim();
  const cuota = cuotaRaw === "" ? 0 : num(formData.get("cuota"));
  const deducible = formData.get("deducible") === "on";

  const valido =
    /^\d{4}-\d{2}-\d{2}$/.test(fecha) &&
    concepto.length > 0 &&
    (CATEGORIAS_GASTO as readonly string[]).includes(categoria) &&
    Number.isFinite(base) &&
    base >= 0 &&
    base < 10_000_000 &&
    Number.isFinite(cuota) &&
    cuota >= 0 &&
    cuota < 10_000_000;
  if (!valido) redirect("/dashboard/contabilidad?error=1");

  const { error } = await createAdminClient()
    .from("provider_expenses")
    .insert({ provider_id: uid, fecha, concepto, categoria, base, cuota, deducible });
  if (error) {
    console.error("[contabilidad] Error guardando el gasto:", error);
    redirect("/dashboard/contabilidad?error=2");
  }
  revalidatePath("/dashboard/contabilidad");
  redirect(`/dashboard/contabilidad?a=${fecha.slice(0, 4)}&t=0&ok=1`);
}

export async function borrarGastoProveedor(formData: FormData) {
  const uid = await proveedorId();
  if (!uid) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await createAdminClient().from("provider_expenses").delete().eq("id", id).eq("provider_id", uid);
  revalidatePath("/dashboard/contabilidad");
}
