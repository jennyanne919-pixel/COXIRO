import { filtroAccesoVigente } from "@/lib/content-access";
import { TEXTO_INICIO_CONTENIDO, TEXTO_INICIO_SERVICIO } from "@/lib/consent";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import Logo from "@/components/Logo";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { esAdminEmail } from "@/lib/admin/auth";
import { submitInquiry } from "./inquiry-actions";
import { totalCliente } from "@/lib/pricing";

const TYPE_LABELS: Record<string, string> = {
  video: "Vídeo",
  pdf: "PDF",
  audio: "Audio",
  link: "Enlace",
  document: "Documento",
};

const FAQS = [
  {
    q: "¿Cómo recibo el acceso tras pagar?",
    a: "En cuanto se confirma el pago, el contenido aparece automáticamente en tu panel, dentro de \"Mi contenido\" — sin esperas.",
  },
  {
    q: "¿El pago es seguro?",
    a: "Sí, todos los cobros se procesan a través de Stripe, la misma tecnología que usan miles de plataformas en todo el mundo.",
  },
  {
    q: "¿Recibo factura?",
    a: "Sí, se genera automáticamente y te llega por email en cuanto se completa el pago.",
  },
];

export default async function ServicioPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; cancelled?: string; inquiry_sent?: string; error?: string; v?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  // País por IP (Vercel) solo para preseleccionar la zona; el comprador puede cambiarla.
  const paisIp = ((await headers()).get("x-vercel-ip-country") ?? "").toUpperCase();
  const UE = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"];
  const zonaIp = !paisIp ? "" : UE.includes(paisIp) ? "ue" : "fuera";

  const supabase = createAdminClient();

  const { data: service, error } = await supabase
    .from("services")
    .select(
      `
      id,
      title,
      description,
      price,
      currency,
      is_active,
      review_status,
      requires_inquiry,
      inquiry_url,
      image_url,
      type,
      billing_interval,
      total_installments,
      provider_id,
      providers ( business_name, kyc_status, bio, slug, fiscal_category )
    `
    )
    .eq("id", id)
    .single();

  if (error) {
    console.error("Error cargando el servicio:", error);
  }

  if (!service || !service.is_active) {
    notFound();
  }

  // Ficha en revisión (categoría Mentoría): solo la ven su dueño y el administrador.
  if (service.review_status !== "approved") {
    const { data: { user: viewer } } = await (await createClient()).auth.getUser();
    if (viewer?.id !== service.provider_id && !esAdminEmail(viewer?.email)) notFound();
  }

  const provider = service.providers as any;

  const [{ data: contentItems }, { data: otherServices }] = await Promise.all([
    supabase
      .from("content_items")
      .select("id, title, content_type, is_free")
      .eq("service_id", service.id)
      .eq("status", "published")
      .order("sort_order", { ascending: true }),
    supabase
      .from("services")
      .select("id, title, price, image_url, requires_inquiry")
      .eq("provider_id", service.provider_id)
      .eq("is_public", true)
      .eq("is_active", true)
      .eq("review_status", "approved")
      .neq("id", service.id)
      .limit(3),
  ]);

  const contenidoGratis = contentItems?.filter((c) => c.is_free) ?? [];

  const sessionClient = await createClient();
  const {
    data: { user },
  } = await sessionClient.auth.getUser();

  let yaComprado = false;
  let accesoDesde: Date | null = null;
  if (user) {
    const { data: access } = await supabase
      .from("content_access")
      .select("id, access_from")
      .eq("client_id", user.id)
      .eq("service_id", service.id)
      .or(filtroAccesoVigente())
      .limit(1)
      .maybeSingle();
    if (access?.access_from && new Date(access.access_from) > new Date()) {
      // Compra hecha sin pedir el inicio anticipado: el acceso llega a los 14 días.
      accesoDesde = new Date(access.access_from);
    } else {
      yaComprado = !!access;
    }
  }
  const hayContenidoDePago = (contentItems ?? []).some((c) => !c.is_free);

  return (
    <main className="min-h-screen bg-cx-hielo">
      <header className="px-8 py-5">
        <a href="/">
          <Logo variant="light" />
        </a>
      </header>

      <div className="max-w-5xl mx-auto px-6 py-10 grid md:grid-cols-[1fr_360px] gap-10">
        {/* Columna principal */}
        <div>
          {sp.paid && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 mb-6">
              Pago realizado correctamente. Recibirás la confirmación en tu email.
            </div>
          )}
          {sp.error && (
            <div className="rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 mb-6">
              {sp.error === "no-disponible"
                ? "Este servicio no está disponible para comprar ahora mismo. Inténtalo más tarde o contacta con el profesional."
                : sp.error === "empresa"
                ? "Las compras para una empresa o actividad profesional solo están disponibles si resides fuera de la Unión Europea. Si resides en la UE, compra como particular o escríbenos a coxiro.info@gmail.com."
                : sp.error === "comprador"
                ? "Indica si compras como particular para poder continuar."
                : sp.error === "zona"
                ? "Indica dónde resides para poder calcular el cobro."
                : sp.error === "acepta"
                ? "Para comprar tienes que aceptar los Términos y Condiciones."
                : "No hemos podido iniciar el pago. No se ha cobrado nada. Inténtalo de nuevo en unos minutos."}
            </div>
          )}
          {sp.cancelled && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 mb-6">
              Pago cancelado. Puedes intentarlo de nuevo cuando quieras.
            </div>
          )}

          {service.image_url && (
            <img
              src={service.image_url}
              alt=""
              className="w-full h-64 object-cover rounded-lg mb-6"
            />
          )}

          <p className="text-xs text-cx-texto-2 uppercase tracking-wide font-semibold mb-2">
            {provider?.business_name ?? "Profesional en Coxiro"}
          </p>
          <h1 className="text-3xl font-display font-semibold mb-4">
            {service.title}
          </h1>

          <div className="mb-8">
            <h2 className="text-lg font-medium mb-2">Descripción</h2>
            <p className="text-cx-texto-2 text-sm leading-relaxed whitespace-pre-line">
              {service.description}
            </p>
          </div>

          {/* Vídeo/contenido de presentación gratuito */}
          {contenidoGratis.length > 0 && (
            <div className="mb-10">
              <h2 className="text-lg font-medium mb-3">Adelanto gratuito</h2>
              <div className="grid gap-2">
                {contenidoGratis.map((c) => (
                  <a
                    key={c.id}
                    href={`/curso/${service.id}?leccion=${c.id}`}
                    className="flex items-center justify-between rounded-lg bg-white border border-cx-borde px-4 py-3 hover:border-cx-celeste transition"
                  >
                    <span className="text-sm">{c.title}</span>
                    <span className="text-xs text-cx-prof font-medium">
                      {TYPE_LABELS[c.content_type] ?? c.content_type} →
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Índice de contenido */}
          {contentItems && contentItems.length > 0 && (
            <div className="mb-10">
              <h2 className="text-lg font-medium mb-3">Contenido de este servicio</h2>
              <div className="rounded-lg bg-white border border-cx-borde overflow-hidden">
                {contentItems.map((c, i) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between px-4 py-3 text-sm border-b border-cx-borde last:border-0"
                  >
                    <span className="flex items-center gap-3">
                      <span className="text-cx-texto-2 text-xs w-5">{i + 1}.</span>
                      {c.title}
                    </span>
                    <span className="text-xs text-cx-texto-2 flex items-center gap-1">
                      {TYPE_LABELS[c.content_type] ?? c.content_type}
                      {!c.is_free && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="3" y="11" width="18" height="10" rx="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Garantía */}
          <div className="mb-10 rounded-lg bg-white border border-cx-borde p-5 flex items-start gap-3">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0874BD" strokeWidth="2" className="flex-shrink-0">
              <path d="M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6l-8-4Z" />
            </svg>
            <div>
              <p className="text-sm font-medium">Pago seguro</p>
              <p className="text-xs text-cx-texto-2 mt-0.5">
                Procesado con Stripe, con factura automática. Acceso inmediato tras la confirmación del pago.
              </p>
            </div>
          </div>

          {/* Sobre el creador */}
          <div className="mb-10">
            <h2 className="text-lg font-medium mb-3">Sobre el creador</h2>
            <div className="rounded-lg bg-white border border-cx-borde p-5">
              <p className="font-medium mb-1">{provider?.business_name ?? "Profesional en Coxiro"}</p>
              {provider?.bio ? (
                <p className="text-sm text-cx-texto-2 whitespace-pre-line">{provider.bio}</p>
              ) : (
                <p className="text-sm text-cx-texto-2">Profesional verificado en Coxiro.</p>
              )}
              {provider?.slug && (
                <a
                  href={`/${provider.slug}`}
                  className="inline-block text-sm text-cx-prof hover:underline mt-3"
                >
                  Ver perfil completo →
                </a>
              )}
            </div>
          </div>

          {/* Otros servicios del mismo creador */}
          {otherServices && otherServices.length > 0 && (
            <div className="mb-10">
              <h2 className="text-lg font-medium mb-3">
                Otros servicios de {provider?.business_name ?? "este profesional"}
              </h2>
              <div className="grid sm:grid-cols-3 gap-3">
                {otherServices.map((s) => (
                  <a
                    key={s.id}
                    href={`/servicio/${s.id}`}
                    className="rounded-lg bg-white border border-cx-borde overflow-hidden hover:border-cx-celeste transition"
                  >
                    {s.image_url ? (
                      <img src={s.image_url} alt="" className="w-full h-24 object-cover" />
                    ) : (
                      <div className="w-full h-24 bg-cx-hielo" />
                    )}
                    <div className="p-3">
                      <p className="text-sm font-medium line-clamp-1">{s.title}</p>
                      <p className="text-xs text-cx-texto-2 mt-1">
                        {s.requires_inquiry ? "A medida" : `${totalCliente(Number(s.price)).toFixed(2)} €`}
                      </p>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* FAQ */}
          <div>
            <h2 className="text-lg font-medium mb-3">Preguntas frecuentes</h2>
            <div className="grid gap-2">
              {FAQS.map((f) => (
                <details key={f.q} className="rounded-lg bg-white border border-cx-borde p-4">
                  <summary className="text-sm font-medium cursor-pointer">{f.q}</summary>
                  <p className="text-sm text-cx-texto-2 mt-2">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        {/* Columna lateral: tarjeta de compra, fija al hacer scroll en escritorio */}
        <div className="md:sticky md:top-6 h-fit">
          <div className="rounded-[28px] bg-white border border-cx-borde p-6 md:p-7 shadow-[0_20px_50px_-28px_rgba(8,35,70,.3)]">
            {!service.requires_inquiry && (
              <div className="mb-4">
                <p className="text-4xl font-display font-bold text-cx-prof">
                  {totalCliente(Number(service.price)).toFixed(2).replace(".", ",")} €
                  {service.type === "membership" && (
                    <span className="text-base font-normal text-cx-texto-2">
                      {" "}
                      / {service.billing_interval === "year" ? "año" : "mes"}
                    </span>
                  )}
                </p>
                <p className="text-xs text-cx-texto-2 mt-1">
                  Impuestos incluidos
                  {service.type === "membership" && service.total_installments ? ` · ${service.total_installments} pagos` : ""}
                </p>
                {service.type === "membership" && (
                  <p className="text-xs text-cx-texto-2 mt-1">
                    {service.total_installments
                      ? `Cobro ${service.billing_interval === "year" ? "anual" : "mensual"} con tarjeta — se cobrará ${service.total_installments} ${service.total_installments === 1 ? "vez" : "veces"} en total, y se detiene sola.`
                      : `Cobro ${service.billing_interval === "year" ? "anual" : "mensual"} con tarjeta — se renueva automáticamente hasta que canceles.`}
                  </p>
                )}
              </div>
            )}

            {accesoDesde ? (
              <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                Compra realizada. Tu acceso al contenido empezará el{" "}
                {accesoDesde.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}, al
                terminar el plazo de desistimiento de 14 días.
              </p>
            ) : yaComprado ? (
              <div className="grid gap-2">
                <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                  Ya tienes acceso a este servicio.
                </p>
                <a
                  href="/dashboard/contenido"
                  className="block text-center rounded-full bg-cx-noche text-white font-semibold py-3.5 hover:-translate-y-0.5 transition"
                >
                  Ver mi contenido
                </a>
                <a
                  href="/catalogo"
                  className="block text-center rounded-full border-[1.5px] border-cx-noche text-cx-noche font-semibold py-3 hover:bg-cx-hielo transition"
                >
                  Descubrir más servicios
                </a>
              </div>
            ) : provider?.kyc_status !== "verified" && !service.requires_inquiry ? (
              <p className="text-sm text-cx-texto-2">
                Este profesional todavía no puede recibir cobros. Vuelve más
                adelante.
              </p>
            ) : service.requires_inquiry ? (
              sp.inquiry_sent ? (
                <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                  Solicitud enviada. El profesional se pondrá en contacto
                  contigo pronto.
                </p>
              ) : (
                <form action={submitInquiry} className="grid gap-3">
                  <input type="hidden" name="service_id" value={service.id} />
                  <input
                    type="text"
                    name="name"
                    required
                    placeholder="Tu nombre"
                    className="rounded-xl border border-cx-borde bg-white px-4 py-3 text-sm"
                  />
                  <input
                    type="email"
                    name="email"
                    required
                    placeholder="tu@email.com"
                    className="rounded-xl border border-cx-borde bg-white px-4 py-3 text-sm"
                  />
                  <textarea
                    name="message"
                    rows={3}
                    placeholder="Cuéntanos qué necesitas"
                    className="rounded-xl border border-cx-borde bg-white px-4 py-3 text-sm"
                  />
                  <button className="rounded-full bg-cx-noche text-white font-semibold py-3.5 hover:-translate-y-0.5 transition">
                    {service.inquiry_url ? "Cuéntanos tu proyecto" : "Solicitar información"}
                  </button>
                </form>
              )
            ) : (
              <>
                <form method="GET" action="/api/checkout" className="grid gap-3">
                  <input type="hidden" name="service" value={service.id} />
                  {sp.v && /^[a-z0-9-]{3,30}$/i.test(sp.v) && <input type="hidden" name="v" value={sp.v.toLowerCase()} />}
                  {provider?.fiscal_category === "mentoria" && (
                    <fieldset className="grid gap-1.5 text-xs text-cx-texto-2">
                      <legend className="mb-1">¿Cómo compras?</legend>
                      <label className="flex items-start gap-2 leading-snug">
                        <input type="radio" name="comprador" value="particular" required className="mt-0.5" />
                        <span>Como particular, para uso personal</span>
                      </label>
                      <label className="flex items-start gap-2 leading-snug">
                        <input type="radio" name="comprador" value="empresa" required className="mt-0.5" />
                        <span>Para mi empresa o actividad profesional (solo si resides fuera de la UE)</span>
                      </label>
                    </fieldset>
                  )}
                  <label className="grid gap-1 text-xs text-cx-texto-2">
                    <span>¿Dónde resides?</span>
                    <select
                      name="zona"
                      required
                      defaultValue={zonaIp}
                      className="w-full rounded-lg border border-cx-borde bg-white px-3 py-2 text-sm text-cx-texto"
                    >
                      <option value="" disabled>
                        Elige una opción
                      </option>
                      <option value="ue">España o resto de la Unión Europea</option>
                      <option value="fuera">Fuera de la Unión Europea</option>
                    </select>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-cx-texto-2 leading-snug">
                    <input type="checkbox" name="acepto" value="1" required className="mt-0.5" />
                    <span>
                      He leído y acepto los{" "}
                      <a href="/terminos" target="_blank" className="underline">
                        Términos y Condiciones
                      </a>
                      {" "}y confirmo que soy mayor de edad o que compro con la autorización de mis padres o de mi representante legal.
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-cx-texto-2 leading-snug">
                    <input type="checkbox" name="inicio" value="1" className="mt-0.5" />
                    <span>
                      <strong className="block text-cx-noche mb-0.5">
                        {hayContenidoDePago ? "Acceso inmediato" : "Empezar ya"}
                      </strong>
                      {hayContenidoDePago ? TEXTO_INICIO_CONTENIDO : TEXTO_INICIO_SERVICIO}
                      {hayContenidoDePago && (
                        <>
                          {" "}
                          <em>Si no la marcas, tu acceso empezará a los 14 días de la compra.</em>
                        </>
                      )}
                    </span>
                  </label>
                  <button
                    type="submit"
                    className="rounded-full bg-cx-noche text-white font-semibold py-3.5 hover:-translate-y-0.5 transition"
                  >
                    Comprar y pagar {totalCliente(Number(service.price)).toFixed(2).replace(".", ",")} €
                  </button>
                </form>
                <p className="text-xs text-cx-texto-2 text-center mt-4">
                  Sin crear cuenta · Pago seguro con Stripe · Factura en tu email
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
