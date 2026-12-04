import { createClient } from "@/lib/supabase/server";
import ConectarStripeBoton from "./ConectarStripeBoton";
import ProviderResumenView, { type VentaFila } from "./ProviderResumenView";
import { BTN_PRIMARY, Icon } from "./ui";
import SelectorPeriodo from "./SelectorPeriodo";
import { IVA_PORCENTAJE } from "@/lib/pricing";
import { enTrimestre, etiquetaPeriodo, fechaMadrid, hoyMadrid, leerPeriodo } from "@/lib/admin/contabilidad";

// "JENNY ANNE ABRIAM" -> "Jenny". Las sociedades se muestran tal cual.
function saludoDe(nombre: string | null, legalType: string | null) {
  if (!nombre) return "Hola";
  if (legalType === "sociedad") return `Hola, ${nombre}`;
  const primero = nombre.trim().split(/\s+/)[0];
  const bonito = primero.charAt(0).toUpperCase() + primero.slice(1).toLowerCase();
  return `Hola, ${bonito}`;
}

export default async function ProviderSummary({
  userId,
  sp,
}: {
  userId: string;
  sp: { a?: string; t?: string };
}) {
  const supabase = await createClient();

  const { data: provider } = await supabase
    .from("providers")
    .select("kyc_status, business_name, legal_type")
    .eq("user_id", userId)
    .single();

  // Todas las ventas del profesional (hasta 2.000); el periodo se filtra después.
  const { data: todas } = await supabase
    .from("transactions")
    .select(
      `
      id,
      amount_total,
      provider_net,
      status,
      created_at,
      client_id,
      services ( title, type, billing_interval ),
      clients ( billing_name )
    `
    )
    .eq("provider_id", userId)
    .order("created_at", { ascending: false })
    .limit(2000);
  const ventas = (todas ?? []).map((t: any) => ({ ...t, dia: fechaMadrid(t.created_at) }));

  // Por defecto, el año en curso completo. Con ?a=…&t=… se elige año y trimestre.
  const hoy = hoyMadrid();
  const { anio, trimestre } = sp.a || sp.t ? leerPeriodo(sp) : { anio: Number(hoy.slice(0, 4)), trimestre: 0 };
  const anios = [...new Set([Number(hoy.slice(0, 4)), ...ventas.map((t: any) => Number(t.dia.slice(0, 4)))])].sort(
    (a, b) => b - a
  );

  const delPeriodo = ventas.filter((t: any) => enTrimestre(t.dia, anio, trimestre));
  const pagadasPeriodo = delPeriodo.filter((t: any) => t.status === "paid");
  const cobradoPeriodo = pagadasPeriodo.reduce((sum: number, t: any) => sum + Number(t.provider_net ?? 0), 0);
  const pendiente = ventas
    .filter((t: any) => t.status === "pending")
    .reduce((sum: number, t: any) => sum + Number(t.provider_net ?? 0), 0);
  const acumulado = ventas
    .filter((t: any) => t.status === "paid")
    .reduce((sum: number, t: any) => sum + Number(t.provider_net ?? 0), 0);

  // "Extra" = lo que te corresponde por encima del precio sin impuestos de la venta
  // (el cliente paga precio + 21 %; sin Coxiro te quedarías con el precio sin impuestos).
  const extraDe = (t: any) => Number(t.provider_net ?? 0) - Number(t.amount_total ?? 0) / (1 + IVA_PORCENTAJE / 100);
  const suma = (xs: any[], f: (t: any) => number) => Math.round(xs.reduce((a, t) => a + f(t), 0) * 100) / 100;
  const pagadasAnio = ventas.filter((t: any) => t.status === "paid" && t.dia.startsWith(String(anio)));
  const fila = (etiqueta: string, xs: any[], href?: string) => ({
    etiqueta,
    href,
    ventas: xs.length,
    neto: suma(xs, (t) => Number(t.provider_net ?? 0)),
    extra: suma(xs, extraDe),
  });
  const mesesAMostrar = anio === Number(hoy.slice(0, 4)) ? Number(hoy.slice(5, 7)) : 12;
  const meses = Array.from({ length: mesesAMostrar }, (_, i) => {
    const m = i + 1;
    const nombreMes = new Date(Date.UTC(anio, i, 1)).toLocaleDateString("es-ES", { timeZone: "UTC", month: "long" });
    return fila(nombreMes, pagadasAnio.filter((t: any) => Number(t.dia.slice(5, 7)) === m));
  }).reverse();
  const trimestres = [1, 2, 3, 4].map((q) =>
    fila(`${q}.º trimestre`, pagadasAnio.filter((t: any) => enTrimestre(t.dia, anio, q)), `/dashboard?a=${anio}&t=${q}`)
  );
  const extraPeriodo = suma(pagadasPeriodo, extraDe);

  const clientIds = [...new Set(delPeriodo.map((t: any) => t.client_id))];
  const { data: clientUsers } = clientIds.length
    ? await supabase.from("users").select("id, email").in("id", clientIds)
    : { data: [] };
  const emailById = new Map(clientUsers?.map((u) => [u.id, u.email]));

  const txIds = delPeriodo.map((t: any) => t.id);
  const { data: invoices } = txIds.length
    ? await supabase
        .from("invoices")
        .select("id, transaction_id")
        .in("transaction_id", txIds)
        .eq("type", "provider_settlement")
    : { data: [] };
  const invoiceIdByTx = new Map(invoices?.map((i) => [i.transaction_id, i.id]));

  const filas: VentaFila[] = delPeriodo.map((t: any) => ({
    id: t.id,
    cliente: t.clients?.billing_name ?? emailById.get(t.client_id) ?? "Cliente",
    email: emailById.get(t.client_id) ?? undefined,
    servicio: t.services?.title ?? "Servicio",
    importe: Number(t.provider_net ?? 0),
    estado: t.status === "paid" ? "paid" : "pending",
    fecha: t.created_at,
    facturaHref: invoiceIdByTx.get(t.id) ? `/api/invoices/${invoiceIdByTx.get(t.id)}/pdf` : undefined,
    tipo: t.services?.billing_interval || t.services?.type === "membership" ? "suscripcion" : "servicio",
  }));

  return (
    <ProviderResumenView
      saludo={saludoDe(provider?.business_name ?? null, provider?.legal_type ?? null)}
      titulo="Ventas"
      subtitulo="Todo lo que has vendido, con su fecha y si es suscripción o servicio"
      verificado={provider?.kyc_status === "verified"}
      conectar={
        <ConectarStripeBoton className={BTN_PRIMARY}>
          <Icon name="link" />
          Conectar con Stripe
        </ConectarStripeBoton>
      }
      selector={<SelectorPeriodo base="/dashboard" anio={anio} trimestre={trimestre} anios={anios} />}
      etiquetaCobrado={`Cobrado · ${trimestre === 0 ? anio : `T${trimestre} ${anio}`}`}
      etiquetaVentas="Ventas del periodo"
      tituloLista={`Ventas · ${etiquetaPeriodo(anio, trimestre)}`}
      cobradoMes={cobradoPeriodo}
      pendiente={pendiente}
      ventasTotales={pagadasPeriodo.length}
      acumulado={acumulado}
      extra={extraPeriodo}
      desgloses={[
        { titulo: `Por meses de ${anio}`, filas: meses },
        {
          titulo: `Por trimestres de ${anio}`,
          filas: trimestres,
          nota: "Importes netos: lo que recibes tras la comisión de Coxiro. Extra Coxiro: lo que recibes por encima del precio de tu servicio sin impuestos (si es negativo, tu categoría no tiene extra).",
        },
      ]}
      filas={filas}
    />
  );
}
