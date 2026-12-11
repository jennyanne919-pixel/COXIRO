import { TERMINOS_VERSION } from "@/lib/legal/terminos";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { calcularPrecios } from "@/lib/pricing";
import { comisionEfectiva } from "@/lib/ajustes";
import { closerPorCodigo } from "@/lib/reparto";

// GET /api/checkout?service=<id>
// Ya NO exige sesión iniciada: el cliente paga directamente, Stripe le
// pide su email y los datos de la tarjeta, y la cuenta de Coxiro se
// crea automáticamente después del pago (ver webhook). Si el visitante
// SÍ tiene sesión iniciada, se usa esa cuenta directamente, sin pedirle
// el email de nuevo.
// Fuerza a que esta ruta se ejecute de verdad en cada visita, nunca
// desde una respuesta guardada en caché -- imprescindible, ya que
// cada llamada debe crear una sesión de pago NUEVA en Stripe.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const serviceId = searchParams.get("service");
  console.log("[checkout] Inicio. serviceId:", serviceId, "origin:", origin);

  if (!serviceId) {
    return NextResponse.json({ error: "Falta el servicio" }, { status: 400 });
  }

  // Sin la casilla de aceptación de los Términos no se inicia el pago.
  if (searchParams.get("acepto") !== "1") {
    return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=acepta`);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  console.log("[checkout] Usuario con sesion:", user?.email ?? "ninguno");

  const admin = createAdminClient();

  const { data: service, error: serviceError } = await admin
    .from("services")
    .select(
      `
      id,
      title,
      is_active,
      review_status,
      price,
      currency,
      type,
      billing_interval,
      total_installments,
      provider_id,
      secondary_transfer_account_id,
      secondary_transfer_percent,
      providers ( stripe_account_id, commission_rate, kyc_status, fiscal_category )
    `
    )
    .eq("id", serviceId)
    .single();

  if (serviceError) {
    console.error("[checkout] Error buscando el servicio:", serviceError);
  }

  const provider = service?.providers as any;
  console.log(
    "[checkout] Servicio encontrado:",
    service?.title,
    "| proveedor stripe_account_id:",
    provider?.stripe_account_id,
    "| kyc_status:",
    provider?.kyc_status
  );

  if (!service || !service.is_active || service.review_status !== "approved" || !provider?.stripe_account_id || provider.kyc_status !== "verified") {
    console.error("[checkout] Bloqueado: servicio o proveedor no listos para cobrar");
    // Se devuelve al comprador a la página del servicio con un aviso
    // claro, en vez de mostrarle un error técnico.
    return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=no-disponible`);
  }

  // Zona de residencia que declara el comprador.
  const zona = searchParams.get("zona");
  if (zona !== "ue" && zona !== "fuera") {
    return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=zona`);
  }

  // Mentoría: dentro de la UE solo se vende a particulares (el gancho no puede aplicarse
  // a una compra profesional, que lleva IVA 21 %). Fuera de la UE puede comprar también
  // una empresa. El comprador lo declara y queda registrado.
  let comprador: "particular" | "empresa" | null = null;
  if (provider?.fiscal_category === "mentoria") {
    const declarado = searchParams.get("comprador");
    if (declarado !== "particular" && declarado !== "empresa") {
      return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=comprador`);
    }
    if (declarado === "empresa" && zona === "ue") {
      return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=empresa`);
    }
    comprador = declarado;
  }

  // Modelo económico (ver lib/pricing.ts): el precio del servicio es la
  // base sin IVA; el cliente paga base + 21 % de IVA; Coxiro retiene
  // comisión + IPSI + ajuste del IPSI (11 % de la base con comisión 10 %)
  // y el resto va al profesional.
  // La comisión sale de la categoría del profesional (si ya aceptó sus condiciones)
  // o de la que tenía antes (lib/ajustes.ts).
  // Fuera de la UE el cobro cuesta más y en Formación se traslada con 1,5 puntos más.
  const comision = await comisionEfectiva(admin, service.provider_id, zona === "fuera");
  const precios = calcularPrecios(Number(service.price), comision);
  const amountCents = precios.totalCents;
  const feeCents = precios.feeCents;
  console.log(
    "[checkout] Base:", precios.baseCents,
    "| total cliente:", amountCents,
    "| retiene Coxiro:", feeCents,
    "| neto proveedor:", precios.netoProveedorCents
  );

  const esMembresia = service.type === "membership";

  // Reparto a tres partes (ej. José Luis/María Luisa en la membresía de
  // Natalie): si el servicio tiene configurado un tercero, el pago entra
  // ENTERO en el balance de Coxiro -- no se usa destination charge/
  // application_fee aquí. El reparto real (proveedor + tercero) se hace
  // con Transfers manuales desde payment-processing.ts, tanto en el
  // primer cobro como en cada renovación si es una membresía.
  // También se retiene el cobro si el servicio tiene un reparto configurado en
  // Admin → "Closers y reparto": las transferencias salen después (cron diario).
  const { count: nRepartoServicio } = await admin
    .from("reparto_servicio")
    .select("id", { count: "exact", head: true })
    .eq("service_id", service.id);
  const tieneRepartoATresPartes =
    !!(service.secondary_transfer_account_id && service.secondary_transfer_percent) ||
    (nRepartoServicio ?? 0) > 0;
  console.log("[checkout] Reparto a tres partes:", tieneRepartoATresPartes);

  // Si el proveedor puso un numero de pagos, calculamos la fecha en
  // la que Stripe debe dejar de cobrar solo -- si no puso nada, la
  // suscripcion es indefinida hasta que se cancele.
  let cancelAt: number | undefined;
  if (esMembresia && service.total_installments) {
    // Se cobra el día 0 y luego cada periodo: con N pagos, el último cobro
    // cae en el periodo N-1. La fecha de fin se pone DESPUÉS de ese último
    // cobro pero ANTES del siguiente (margen de 15 días / 1 mes), para que
    // Stripe no intente un pago N+1 justo en el instante de cancelar.
    const cancelDate = new Date();
    if (service.billing_interval === "year") {
      cancelDate.setFullYear(cancelDate.getFullYear() + service.total_installments - 1);
      cancelDate.setMonth(cancelDate.getMonth() + 1);
    } else {
      cancelDate.setMonth(cancelDate.getMonth() + service.total_installments - 1);
      cancelDate.setDate(cancelDate.getDate() + 15);
    }
    cancelAt = Math.floor(cancelDate.getTime() / 1000);
  }
  // Stripe pide el % que retiene Coxiro sobre el TOTAL cobrado (2 decimales).
  const commissionPercent = Number(((feeCents / amountCents) * 100).toFixed(2));
  // Registro de lo que el cliente aceptó y eligió (queda en la venta y en Stripe).
  const { count: itemsDePago } = await admin
    .from("content_items")
    .select("id", { count: "exact", head: true })
    .eq("service_id", service.id)
    .eq("status", "published")
    .eq("is_free", false);
  // Enlace personal de una closer (?v=código): solo se guarda si existe y está activa.
  const vCodigo = (searchParams.get("v") ?? "").trim().toLowerCase();
  const closerValida = vCodigo ? await closerPorCodigo(admin, vCodigo) : null;
  const metadataComun = {
    ...(closerValida ? { v: vCodigo } : {}),
    terms_v: TERMINOS_VERSION,
    terms_at: new Date().toISOString(),
    inicio: searchParams.get("inicio") === "1" ? "1" : "0",
    zona,
    ...(comprador ? { comprador } : {}),
    inicio_tipo: (itemsDePago ?? 0) > 0 ? "contenido" : "servicio",
    service_id: service.id,
    client_id: user?.id ?? "",
    provider_id: service.provider_id,
    platform_fee: (feeCents / 100).toFixed(2),
    ...(cancelAt ? { cancel_at: String(cancelAt) } : {}),
  };

  try {
    console.log(
      "[checkout] Llamando a stripe.checkout.sessions.create... modo:",
      esMembresia ? "subscription" : "payment"
    );

    const session = esMembresia
      ? await stripe.checkout.sessions.create({
          mode: "subscription",
          customer_email: user?.email,
          billing_address_collection: "auto",
          // Solo tarjeta: la domiciliación SEPA no está activada en la cuenta de
          // Stripe (pedirla hace que Stripe rechace la sesión entera).
          payment_method_types: ["card"],
          line_items: [
            {
              price_data: {
                currency: service.currency?.toLowerCase() ?? "eur",
                product_data: { name: service.title },
                unit_amount: amountCents,
                recurring: {
                  interval: (service.billing_interval as "month" | "year") ?? "month",
                },
              },
              quantity: 1,
            },
          ],
          subscription_data: {
            ...(tieneRepartoATresPartes
              ? {}
              : {
                  application_fee_percent: commissionPercent,
                  transfer_data: { destination: provider.stripe_account_id },
                }),
            metadata: metadataComun,
          },
          metadata: metadataComun,
          success_url: `${origin}/servicio/${service.id}?paid=1`,
          cancel_url: `${origin}/servicio/${service.id}?cancelled=1`,
        })
      : await stripe.checkout.sessions.create({
          mode: "payment",
          customer_email: user?.email,
          billing_address_collection: "auto",
          // Solo tarjeta (incluye Apple Pay, Google Pay y Link). Klarna cuesta
          // un 4,99 % + 0,40 € en España y los métodos con confirmación
          // diferida (SEPA, Multibanco) darían acceso antes de cobrar, porque
          // el webhook solo atiende checkout.session.completed.
          payment_method_types: ["card"],
          line_items: [
            {
              price_data: {
                currency: service.currency?.toLowerCase() ?? "eur",
                product_data: { name: service.title },
                unit_amount: amountCents,
              },
              quantity: 1,
            },
          ],
          payment_intent_data: tieneRepartoATresPartes
            ? {}
            : {
                application_fee_amount: feeCents,
                transfer_data: { destination: provider.stripe_account_id },
              },
          metadata: metadataComun,
          success_url: `${origin}/servicio/${service.id}?paid=1`,
          cancel_url: `${origin}/servicio/${service.id}?cancelled=1`,
        });

    console.log("[checkout] Sesion creada con exito. id:", session.id, "url:", session.url);

    return NextResponse.redirect(session.url!);
  } catch (err: any) {
    console.error("[checkout] ERROR creando la sesion de Stripe:", err?.message, err);
    return NextResponse.redirect(`${origin}/servicio/${serviceId}?error=pago`);
  }
}