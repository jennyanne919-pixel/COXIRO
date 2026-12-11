import type { SupabaseClient } from "@supabase/supabase-js";
import { IVA_PORCENTAJE } from "@/lib/pricing";

// Días que se retiene una comisión antes de poder liberarla (plazo de desistimiento).
export const DIAS_RETENCION = 14;

export type LineaConfig = {
  concepto: "closer" | "fijo";
  beneficiario_id: string | null;
  porcentaje: number;
  base: "neto_proveedor" | "base_imponible" | "precio_final";
};

export type LineaCalculada = {
  concepto: "closer" | "fijo";
  beneficiarioId: string;
  porcentaje: number;
  baseImporte: number; // euros
  importe: number; // euros
};

// Calcula el reparto en céntimos. Entradas en euros.
//  - netoProveedor: lo que recibe el proveedor (total - retención de Coxiro).
//  - baseImponible: total / (1 + IVA).
//  - totalCliente: lo que paga el cliente (precio final, impuestos incluidos).
//  - closerId: closer de la venta (null si no hay).
// La comisión de la closer sale de la base elegida y se resta del neto; los
// "fijos" se reparten el resto. Si los fijos suman 100, el último absorbe el
// céntimo de redondeo para que todo cuadre.
export function calcularReparto(args: {
  netoProveedor: number;
  baseImponible: number;
  totalCliente?: number;
  closerId: string | null;
  // Porcentaje propio de la closer (ficha): si existe, sustituye al del servicio.
  closerPct?: number | null;
  config: LineaConfig[];
}): LineaCalculada[] {
  const netoC = Math.round(args.netoProveedor * 100);
  const baseC = Math.round(args.baseImponible * 100);
  const out: LineaCalculada[] = [];
  let restoC = netoC;

  const closerCfg = args.config.find((l) => l.concepto === "closer");
  if (closerCfg && args.closerId) {
    const pctCloser = args.closerPct && args.closerPct > 0 ? args.closerPct : closerCfg.porcentaje;
    const sobre =
      closerCfg.base === "precio_final"
        ? Math.round((args.totalCliente ?? 0) * 100)
        : closerCfg.base === "base_imponible"
          ? baseC
          : netoC;
    const imp = Math.min(Math.round((sobre * pctCloser) / 100), netoC);
    out.push({
      concepto: "closer",
      beneficiarioId: args.closerId,
      porcentaje: pctCloser,
      baseImporte: sobre / 100,
      importe: imp / 100,
    });
    restoC -= imp;
  }

  const fijos = args.config.filter((l) => l.concepto === "fijo" && l.beneficiario_id);
  const suma = fijos.reduce((s, l) => s + l.porcentaje, 0);
  let asignado = 0;
  fijos.forEach((l, i) => {
    let imp = Math.round((restoC * l.porcentaje) / 100);
    if (Math.abs(suma - 100) < 0.0005 && i === fijos.length - 1) imp = restoC - asignado;
    asignado += imp;
    out.push({
      concepto: "fijo",
      beneficiarioId: l.beneficiario_id as string,
      porcentaje: l.porcentaje,
      baseImporte: restoC / 100,
      importe: imp / 100,
    });
  });
  return out;
}

const CODIGO = /^[a-z0-9-]{3,30}$/;

// Devuelve el id de la closer si el código existe y está activo.
export async function closerPorCodigo(admin: SupabaseClient, codigo: string | null | undefined) {
  const c = (codigo ?? "").trim().toLowerCase();
  if (!CODIGO.test(c)) return null;
  const { data } = await admin
    .from("beneficiarios")
    .select("id")
    .eq("codigo", c)
    .eq("rol", "closer")
    .eq("activo", true)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

// Guarda en reparto_lineas lo que corresponde a cada beneficiario de un cobro.
// Si el servicio no tiene reparto configurado, no hace nada. Nunca lanza:
// un fallo aquí no debe cortar la facturación de la venta.
export async function registrarReparto(
  admin: SupabaseClient,
  args: { transactionId: string; serviceId: string; amountTotal: number; platformFee: number; closerId: string | null }
) {
  try {
    const { data: config } = await admin
      .from("reparto_servicio")
      .select("concepto, beneficiario_id, porcentaje, base")
      .eq("service_id", args.serviceId);
    if (!config?.length) return;

    let closerPct: number | null = null;
    if (args.closerId) {
      const { data: c } = await admin.from("beneficiarios").select("comision_pct").eq("id", args.closerId).maybeSingle();
      closerPct = c?.comision_pct != null ? Number(c.comision_pct) : null;
    }

    const lineas = calcularReparto({
      netoProveedor: args.amountTotal - args.platformFee,
      baseImponible: args.amountTotal / (1 + IVA_PORCENTAJE / 100),
      totalCliente: args.amountTotal,
      closerId: args.closerId,
      closerPct,
      config: config.map((c: any) => ({ ...c, porcentaje: Number(c.porcentaje) })) as LineaConfig[],
    });
    if (!lineas.length) return;

    const liberar = new Date();
    liberar.setDate(liberar.getDate() + DIAS_RETENCION);
    const liberarDesde = liberar.toISOString().slice(0, 10);

    const { error } = await admin.from("reparto_lineas").upsert(
      lineas.map((l) => ({
        transaction_id: args.transactionId,
        beneficiario_id: l.beneficiarioId,
        concepto: l.concepto,
        porcentaje: l.porcentaje,
        base_importe: l.baseImporte,
        importe: l.importe,
        liberar_desde: liberarDesde,
      })),
      { onConflict: "transaction_id,concepto,beneficiario_id", ignoreDuplicates: true }
    );
    if (error) console.error("[reparto] Error guardando el reparto:", error.message);
  } catch (e: any) {
    console.error("[reparto] Error inesperado:", e?.message);
  }
}
