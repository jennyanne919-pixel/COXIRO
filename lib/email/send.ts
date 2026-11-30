import { sendEmail } from "./client";
import { createAdminClient } from "@/lib/supabase/admin";
import WelcomeEmail from "@/components/emails/WelcomeEmail";
import CreatePasswordEmail from "@/components/emails/CreatePasswordEmail";
import RecoverPasswordEmail from "@/components/emails/RecoverPasswordEmail";
import SubscriptionCancelledEmail from "@/components/emails/SubscriptionCancelledEmail";
import LiveSessionEmail from "@/components/emails/LiveSessionEmail";
import CitaEmail, { tituloCita, type CitaVariante } from "@/components/emails/CitaEmail";
import LessonCommentEmail from "@/components/emails/LessonCommentEmail";
import PurchaseConfirmationEmail from "@/components/emails/PurchaseConfirmationEmail";
import ClaimEmail from "@/components/emails/ClaimEmail";
import ProviderSaleEmail from "@/components/emails/ProviderSaleEmail";
import InternalSaleEmail from "@/components/emails/InternalSaleEmail";
import InternalRegistrationEmail from "@/components/emails/InternalRegistrationEmail";
import WaitlistWelcomeEmail from "@/components/emails/WaitlistWelcomeEmail";
import WaitlistWarmupEmail from "@/components/emails/WaitlistWarmupEmail";

const EMAIL_INTERNO_COXIRO = "coxiro.info@gmail.com";

export async function sendWelcomeEmail(params: {
  to: string;
  nombre: string;
  esProveedor: boolean;
}) {
  return sendEmail({
    to: params.to,
    subject: "Bienvenido a Coxiro",
    react: WelcomeEmail({ nombre: params.nombre, esProveedor: params.esProveedor }),
    emailType: "welcome",
  });
}

// Genera el enlace de "crear contraseña" con la API de administración
// de Supabase (más seguro y controlado que dejar que Supabase envíe
// su propio email por defecto) y lo manda con nuestra plantilla.
export async function sendCreatePasswordEmail(params: {
  to: string;
  nombre: string;
}) {
  const admin = createAdminClient();

  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: params.to,
  });

  if (error || !data) {
    console.error("Error generando el enlace de crear contraseña:", error);
    return { success: false, error };
  }

  const enlace = `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm?token_hash=${data.properties.hashed_token}&type=recovery&next=${encodeURIComponent("/actualizar-contrasena")}`;

  return sendEmail({
    to: params.to,
    subject: "Hemos creado tu cuenta en Coxiro",
    react: CreatePasswordEmail({
      nombre: params.nombre,
      enlace,
    }),
    emailType: "create_password",
  });
}

// Recuperación de contraseña por nuestro propio correo (Resend) en vez
// del correo por defecto de Supabase, que es lento, limitado y a menudo
// acaba en spam (sobre todo con Hotmail/Outlook).
export async function sendRecoveryEmail(to: string) {
  const admin = createAdminClient();

  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: to,
  });

  // Si el email no tiene cuenta, generateLink falla: no se envía nada.
  if (error || !data) return { success: false };

  const enlace = `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm?token_hash=${data.properties.hashed_token}&type=recovery&next=${encodeURIComponent("/actualizar-contrasena")}`;

  return sendEmail({
    to,
    subject: "Recupera tu contraseña — Coxiro",
    react: RecoverPasswordEmail({ enlace }),
    emailType: "password_recovery",
  });
}

export async function sendSubscriptionCancelled(params: {
  to: string;
  nombreCliente: string;
  servicio: string;
  proveedor: string;
  fechaFin: string;
  porCliente?: boolean;
}) {
  return sendEmail({
    to: params.to,
    subject: "Tu suscripción se ha dado de baja — Coxiro",
    react: SubscriptionCancelledEmail(params),
    emailType: "subscription_cancelled",
  });
}

export async function sendLessonComment(params: {
  to: string;
  destinatario: string;
  autor: string;
  leccion: string;
  servicio: string;
  texto: string;
  enlace: string;
  esRespuesta: boolean;
}) {
  return sendEmail({
    to: params.to,
    subject: params.esRespuesta
      ? `Te han respondido en «${params.leccion}» — Coxiro`
      : `Nueva duda en «${params.leccion}» — Coxiro`,
    react: LessonCommentEmail(params),
    emailType: params.esRespuesta ? "lesson_reply" : "lesson_question",
  });
}

export async function sendLiveSession(params: {
  to: string;
  nombre: string;
  servicio: string;
  proveedor: string;
  titulo: string;
  cuando: string;
  notas?: string;
  enlace: string;
}) {
  return sendEmail({
    to: params.to,
    subject: `Sesión en directo: ${params.titulo} — Coxiro`,
    react: LiveSessionEmail(params),
    emailType: "live_session",
  });
}

export async function sendPurchaseConfirmation(params: {
  to: string;
  nombreCliente: string;
  servicio: string;
  proveedor: string;
  importe: string;
  invoiceUrl: string;
  invoicePdf?: Buffer;
  invoiceNumber?: string;
  acceso?: string;
  eleccion?: string;
  fichaUrl?: string;
  terminosVersion?: string;
}) {
  return sendEmail({
    to: params.to,
    subject: "Tu pago se ha completado — Coxiro",
    react: PurchaseConfirmationEmail(params),
    emailType: "purchase_confirmation",
    attachments: params.invoicePdf
      ? [{ filename: `${params.invoiceNumber ?? "factura"}.pdf`, content: params.invoicePdf }]
      : undefined,
  });
}

export async function sendProviderSale(params: {
  to: string;
  nombreProveedor: string;
  cliente: string;
  servicio: string;
  importeTotal: string;
  neto: string;
  invoicePdf?: Buffer;
  invoiceNumber?: string;
}) {
  return sendEmail({
    to: params.to,
    subject: "Tienes una venta nueva — Coxiro",
    react: ProviderSaleEmail(params),
    emailType: "provider_sale",
    attachments: params.invoicePdf
      ? [{ filename: `${params.invoiceNumber ?? "autofactura"}.pdf`, content: params.invoicePdf }]
      : undefined,
  });
}

export async function sendInternalSale(params: {
  cliente: string;
  clienteEmail: string;
  proveedor: string;
  servicio: string;
  importe: string;
  stripePaymentIntentId: string;
}) {
  return sendEmail({
    to: EMAIL_INTERNO_COXIRO,
    subject: `Nueva venta: ${params.importe} — ${params.servicio}`,
    react: InternalSaleEmail({
      ...params,
      fecha: new Date().toLocaleString("es-ES"),
    }),
    emailType: "internal_sale",
  });
}

export async function sendInternalRegistration(params: {
  nombre: string;
  email: string;
  rol: "provider" | "client";
}) {
  return sendEmail({
    to: EMAIL_INTERNO_COXIRO,
    subject: `Nuevo registro: ${params.rol === "provider" ? "profesional" : "cliente"} — ${params.nombre}`,
    react: InternalRegistrationEmail({
      nombre: params.nombre,
      email: params.email,
      rol: params.rol === "provider" ? "Profesional" : "Cliente",
      fecha: new Date().toLocaleString("es-ES"),
    }),
    emailType: "internal_registration",
  });
}
export async function sendWaitlistWelcome(params: { to: string; nombre: string }) {
  return sendEmail({
    to: params.to,
    subject: "Ya estás en la lista de espera de Coxiro",
    react: WaitlistWelcomeEmail({ nombre: params.nombre }),
    emailType: "waitlist_welcome",
  });
}

// PREPARADA PERO SIN USAR TODAVIA -- para cuando se active la
// secuencia de calentamiento. No se llama desde ningun sitio.
export async function sendWaitlistWarmup(params: {
  to: string;
  nombre: string;
  numeroEnSecuencia: number;
}) {
  return sendEmail({
    to: params.to,
    subject: `[Pendiente de redactar] — email ${params.numeroEnSecuencia}`,
    react: WaitlistWarmupEmail({
      nombre: params.nombre,
      numeroEnSecuencia: params.numeroEnSecuencia,
    }),
    emailType: "waitlist_warmup",
  });
}
// Reclamaciones (formulario de /reclamaciones, Términos cláusula 18): justificante
// duradero para el cliente y aviso interno para Coxiro.
type DatosReclamacion = {
  referencia: string;
  fecha: string;
  nombre: string;
  email: string;
  pedido: string;
  asunto: string;
  mensaje: string;
  peticion: string;
};

export async function sendClaimReceived(d: DatosReclamacion) {
  return sendEmail({
    to: d.email,
    subject: `Hemos recibido tu reclamación ${d.referencia} — Coxiro`,
    react: ClaimEmail({
      titulo: "Hemos recibido tu reclamación",
      intro: `Hola ${d.nombre}, este correo es el justificante de tu reclamación, recibida el ${d.fecha}. Guárdalo: la referencia te servirá para cualquier comunicación posterior.`,
      referencia: d.referencia,
      filas: [
        { label: "Pedido", value: d.pedido },
        { label: "Asunto", value: d.asunto },
        { label: "Qué ha ocurrido", value: d.mensaje },
        { label: "Qué solicitas", value: d.peticion },
      ],
      pie: "Te responderemos de forma motivada en un plazo objetivo de 14 días naturales desde hoy. Si no quedas conforme, te indicaremos por escrito las vías de resolución disponibles. Contacto: coxiro.info@gmail.com.",
    }),
    emailType: "claim_received",
  });
}

export async function sendInternalClaim(d: DatosReclamacion) {
  return sendEmail({
    to: EMAIL_INTERNO_COXIRO,
    subject: `Nueva reclamación ${d.referencia}`,
    react: ClaimEmail({
      titulo: "Nueva reclamación recibida",
      intro: `Reclamación recibida el ${d.fecha}. Plazo de acuse: 48 horas. Objetivo de respuesta: 14 días naturales.`,
      referencia: d.referencia,
      filas: [
        { label: "Nombre", value: d.nombre },
        { label: "Correo", value: d.email },
        { label: "Pedido", value: d.pedido },
        { label: "Asunto", value: d.asunto },
        { label: "Qué ha ocurrido", value: d.mensaje },
        { label: "Qué solicita", value: d.peticion },
      ],
    }),
    emailType: "claim_internal",
  });
}

// Emails de la agenda de mentorías (confirmación, recordatorios y cancelación).
export async function sendCita(params: {
  to: string;
  variante: CitaVariante;
  nombre: string;
  servicio: string;
  conQuien: string;
  cuando: string;
  enlaceVideo?: string | null;
  nota?: string;
  ics?: Buffer;
}) {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.coxiro.es";
  return sendEmail({
    to: params.to,
    subject: `${tituloCita(params.variante)} — Coxiro`,
    react: CitaEmail({
      variante: params.variante,
      nombre: params.nombre,
      servicio: params.servicio,
      conQuien: params.conQuien,
      cuando: params.cuando,
      enlaceVideo: params.enlaceVideo,
      enlacePanel: `${base}/dashboard/agenda`,
      nota: params.nota,
    }),
    emailType: `cita_${params.variante}`,
    attachments: params.ics ? [{ filename: "cita-coxiro.ics", content: params.ics }] : undefined,
  });
}
