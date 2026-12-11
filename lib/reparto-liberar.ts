import type { SupabaseClient } from "@supabase/supabase-js";
import { stripe } from "@/lib/stripe";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const hoyYmd = () => new Date().toISOString().slice(0, 10);

type BeneficiarioDoc = {
  activo: boolean;
  tipo: string;
  mandato_firmado_en: string | null;
  certificado_residencia_hasta: string | null;
};

// Qué documentación falta para poder pagar a un beneficiario (null = todo en regla).
export function documentacionFaltante(b: BeneficiarioDoc): string | null {
  if (!b.activo) return "beneficiario inactivo";
  if (!b.mandato_firmado_en) return "falta el mandato de facturación firmado";
  if (b.tipo === "no_residente" && (!b.certificado_residencia_hasta || b.certificado_residencia_hasta < hoyYmd())) {
    return "falta el certificado de residencia fiscal vigente";
  }
  return null;
}

// ¿La cuenta conectada puede recibir transferencias?
export async function cuentaListaParaTransferir(accountId: string): Promise<boolean> {
  try {
    const a = await stripe.accounts.retrieve(accountId);
    return a.capabilities?.transfers === "active";
  } catch {
    return false;
  }
}

export type ResumenLiberacion = { pagadas: number; liberadas: number; bloqueadas: number; anuladas: number; errores: number };

// Revisa las comisiones cuyo plazo ya ha pasado y las paga o las deja listas para pago manual.
//  - Venta ya no pagada (reembolso): se anula.
//  - Documentación incompleta: se queda pendiente con una nota; no se paga.
//  - Con cuenta de Stripe lista y vía "stripe": transferencia automática (importe - gasto de transferencia).
//  - Si no: queda "liberada" para pagarla a mano y marcarla desde Admin.
export async function liberarReparto(
  admin: SupabaseClient,
  opts: { lineaId?: string } = {}
): Promise<ResumenLiberacion> {
  const res: ResumenLiberacion = { pagadas: 0, liberadas: 0, bloqueadas: 0, anuladas: 0, errores: 0 };

  let q = admin
    .from("reparto_lineas")
    .select(
      "id, transaction_id, concepto, importe, estado, liberar_desde, beneficiarios ( id, nombre, activo, tipo, via_pago, gasto_transferencia_pct, stripe_account_id, mandato_firmado_en, certificado_residencia_hasta ), transactions ( status )"
    )
    .in("estado", ["pendiente", "liberada"])
    .lte("liberar_desde", hoyYmd())
    .order("liberar_desde", { ascending: true })
    .limit(100);
  if (opts.lineaId) q = q.eq("id", opts.lineaId);
  const { data: lineas } = await q;

  for (const l of (lineas ?? []) as any[]) {
    try {
      const b = l.beneficiarios;
      if (l.transactions?.status !== "paid") {
        await admin.from("reparto_lineas").update({ estado: "anulada", nota: "Venta reembolsada" }).eq("id", l.id).in("estado", ["pendiente", "liberada"]);
        res.anuladas++;
        continue;
      }
      const falta = documentacionFaltante(b);
      if (falta) {
        await admin.from("reparto_lineas").update({ estado: "pendiente", nota: `Bloqueada: ${falta}` }).eq("id", l.id);
        res.bloqueadas++;
        continue;
      }

      const gasto = r2((Number(l.importe) * Number(b.gasto_transferencia_pct ?? 0)) / 100);
      const neto = r2(Number(l.importe) - gasto);

      const porStripe = b.via_pago === "stripe" && !!b.stripe_account_id;
      const lista = porStripe ? await cuentaListaParaTransferir(b.stripe_account_id) : false;
      if (!porStripe || !lista || neto <= 0) {
        if (l.estado === "pendiente") {
          await admin
            .from("reparto_lineas")
            .update({
              estado: "liberada",
              gasto_transferencia: gasto,
              nota: porStripe ? "Pago manual: la cuenta de Stripe aún no puede recibir transferencias" : "Pago manual",
            })
            .eq("id", l.id)
            .eq("estado", "pendiente");
          res.liberadas++;
        }
        continue;
      }

      const grupo = `tx_${l.transaction_id}`;
      // Idempotencia: si ya se hizo la transferencia de esta línea, solo se registra.
      const previas = await stripe.transfers.list({ transfer_group: grupo, limit: 30 });
      const ya = previas.data.find((t) => t.metadata?.linea_id === l.id && !t.reversed);
      const transfer =
        ya ??
        (await stripe.transfers.create(
          {
            amount: Math.round(neto * 100),
            currency: "eur",
            destination: b.stripe_account_id,
            transfer_group: grupo,
            metadata: { transaction_id: l.transaction_id, linea_id: l.id, role: l.concepto },
          },
          { idempotencyKey: `reparto_${l.id}` }
        ));
      await admin
        .from("reparto_lineas")
        .update({ estado: "pagada", stripe_transfer_id: transfer.id, pagada_en: new Date().toISOString(), gasto_transferencia: gasto, nota: null })
        .eq("id", l.id);
      res.pagadas++;
    } catch (e: any) {
      console.error("[reparto] Error liberando la línea", l.id, e?.message);
      await admin.from("reparto_lineas").update({ nota: `Error de Stripe: ${String(e?.message ?? "").slice(0, 150)}` }).eq("id", l.id);
      res.errores++;
    }
  }
  return res;
}
