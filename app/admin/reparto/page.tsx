import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader, Card, Badge, BTN_PRIMARY, BTN_SECONDARY, fmtEur } from "@/components/dashboard/ui";
import { guardarBeneficiario, guardarLineaReparto, borrarLineaReparto } from "./actions";

const INPUT = "rounded-lg border border-cx-borde bg-white px-3 py-1.5 text-sm w-full";
const LABEL = "grid gap-1 text-xs text-cx-texto-2";
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.coxiro.es";

const ERRORES: Record<string, string> = {
  datos: "Datos no válidos. Revisa los campos.",
  codigo: "El código de una closer es obligatorio: 3 a 30 caracteres, solo minúsculas, números y guiones.",
  "codigo-repetido": "Ese código ya lo usa otra persona.",
  porcentaje: "El porcentaje debe estar entre 0 y 100.",
};

function FormBeneficiario({ b }: { b?: any }) {
  return (
    <form action={guardarBeneficiario} className="grid gap-3 sm:grid-cols-2">
      {b && <input type="hidden" name="id" value={b.id} />}
      <label className={LABEL}>Nombre o razón social
        <input name="nombre" required defaultValue={b?.nombre ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Rol
        <select name="rol" defaultValue={b?.rol ?? "closer"} className={INPUT}>
          <option value="closer">Closer</option>
          <option value="socio">Socio / colaborador</option>
          <option value="otro">Otro</option>
        </select>
      </label>
      <label className={LABEL}>Tipo
        <select name="tipo" defaultValue={b?.tipo ?? "autonomo"} className={INPUT}>
          <option value="sociedad">Sociedad</option>
          <option value="autonomo">Autónomo</option>
          <option value="no_residente">No residente</option>
        </select>
      </label>
      <label className={LABEL}>NIF / CIF / número fiscal
        <input name="nif" defaultValue={b?.nif ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>País de residencia fiscal
        <input name="pais" defaultValue={b?.pais ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Dirección
        <input name="direccion" defaultValue={b?.direccion ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Email
        <input name="email" type="email" defaultValue={b?.email ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Retención de IRPF (%) — la fija el asesor
        <input name="retencion_irpf" inputMode="decimal" defaultValue={b ? String(b.retencion_irpf) : "0"} className={INPUT} />
      </label>
      <label className={LABEL}>Certificado de residencia válido hasta
        <input name="certificado_residencia_hasta" type="date" defaultValue={b?.certificado_residencia_hasta ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Mandato de facturación firmado el
        <input name="mandato_firmado_en" type="date" defaultValue={b?.mandato_firmado_en ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Cuenta de Stripe (acct_…), si la tiene
        <input name="stripe_account_id" defaultValue={b?.stripe_account_id ?? ""} className={INPUT} />
      </label>
      <label className={LABEL}>Código del enlace (solo closers)
        <input name="codigo" defaultValue={b?.codigo ?? ""} placeholder="ej. ana-lopez" className={INPUT} />
      </label>
      <label className={`${LABEL} sm:col-span-2`}>Notas
        <input name="notas" defaultValue={b?.notas ?? ""} className={INPUT} />
      </label>
      <label className="flex items-center gap-2 text-sm text-cx-noche">
        <input type="checkbox" name="activo" defaultChecked={b ? b.activo : true} /> Activo
      </label>
      <div className="sm:col-span-2">
        <button className={BTN_PRIMARY}>{b ? "Guardar cambios" : "Añadir"}</button>
      </div>
    </form>
  );
}

export default async function AdminRepartoPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const admin = createAdminClient();

  const [{ data: benef }, { data: reparto }, { data: servicios }, { data: lineas }] = await Promise.all([
    admin.from("beneficiarios").select("*").order("nombre", { ascending: true }),
    admin.from("reparto_servicio").select("id, service_id, concepto, beneficiario_id, porcentaje, base, created_at").order("created_at", { ascending: true }),
    admin.from("services").select("id, title, providers ( business_name, legal_name )").order("title", { ascending: true }),
    admin
      .from("reparto_lineas")
      .select("id, transaction_id, beneficiario_id, concepto, porcentaje, importe, estado, liberar_desde, created_at")
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  const nombreB = new Map<string, string>((benef ?? []).map((b: any) => [b.id, b.nombre]));
  const closers = (benef ?? []).filter((b: any) => b.rol === "closer" && b.activo && b.codigo);
  const servTitulo = new Map<string, string>(
    (servicios ?? []).map((s: any) => [s.id, `${s.title} (${s.providers?.business_name || s.providers?.legal_name || "—"})`])
  );
  const serviciosConReparto = Array.from(new Set((reparto ?? []).map((r: any) => r.service_id)));

  // Lo pendiente por persona.
  const pendiente = new Map<string, number>();
  (lineas ?? []).forEach((l: any) => {
    if (l.estado === "pendiente" || l.estado === "liberada") pendiente.set(l.beneficiario_id, (pendiente.get(l.beneficiario_id) ?? 0) + Number(l.importe));
  });

  return (
    <div>
      <PageHeader
        title="Closers y reparto"
        subtitle="Quién cobra una parte de cada venta de un servicio, con qué porcentaje, y el enlace personal de cada closer. De momento solo registra: no mueve dinero."
      />
      {sp.ok && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 mb-4">Guardado.</p>}
      {sp.error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">{ERRORES[sp.error] ?? ERRORES.datos}</p>
      )}

      <h2 className="font-display font-bold text-cx-noche mb-2">Reparto por servicio</h2>
      <p className="text-xs text-cx-texto-2 mb-3">
        «Closer» es un % de la base que elijas, para la closer de la venta (si la venta no tiene closer, no se genera). Los «fijos» se reparten
        lo que queda tras la comisión de la closer y deben sumar 100 %.
      </p>
      <Card className="mb-4">
        {serviciosConReparto.length ? (
          <ul className="divide-y divide-cx-borde">
            {serviciosConReparto.map((sid) => {
              const filas = (reparto ?? []).filter((r: any) => r.service_id === sid);
              const sumaFijos = filas.filter((r: any) => r.concepto === "fijo").reduce((s: number, r: any) => s + Number(r.porcentaje), 0);
              return (
                <li key={sid} className="px-5 py-4">
                  <p className="font-medium text-cx-noche">{servTitulo.get(sid) ?? sid}</p>
                  <ul className="mt-2 grid gap-1.5">
                    {filas.map((r: any) => (
                      <li key={r.id} className="flex items-center gap-3 text-sm flex-wrap">
                        <span className="min-w-40">
                          {r.concepto === "closer" ? "Closer de la venta" : nombreB.get(r.beneficiario_id) ?? "—"}
                        </span>
                        <Badge tone={r.concepto === "closer" ? "ambar" : "celeste"}>{Number(r.porcentaje)} %</Badge>
                        <span className="text-xs text-cx-texto-2">
                          {r.concepto === "closer"
                            ? `sobre ${r.base === "base_imponible" ? "la base imponible" : "lo que recibe el proveedor"}`
                            : "de lo que queda"}
                        </span>
                        <form action={borrarLineaReparto} className="ml-auto">
                          <input type="hidden" name="id" value={r.id} />
                          <button className={BTN_SECONDARY}>Quitar</button>
                        </form>
                      </li>
                    ))}
                  </ul>
                  {Math.abs(sumaFijos - 100) > 0.0005 && filas.some((r: any) => r.concepto === "fijo") && (
                    <p className="text-xs text-amber-700 mt-2">Los fijos suman {sumaFijos} %: deberían sumar 100 %.</p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-cx-texto-2">Aún no hay ningún servicio con reparto.</p>
        )}
      </Card>

      <Card className="mb-8 p-5">
        <h3 className="font-medium text-cx-noche mb-3">Añadir o cambiar una línea</h3>
        <form action={guardarLineaReparto} className="grid gap-3 sm:grid-cols-2">
          <label className={`${LABEL} sm:col-span-2`}>Servicio
            <select name="service_id" required className={INPUT}>
              {(servicios ?? []).map((s: any) => (
                <option key={s.id} value={s.id}>{servTitulo.get(s.id)}</option>
              ))}
            </select>
          </label>
          <label className={LABEL}>Tipo de línea
            <select name="concepto" className={INPUT}>
              <option value="closer">Closer de la venta</option>
              <option value="fijo">Beneficiario fijo (reparte lo que queda)</option>
            </select>
          </label>
          <label className={LABEL}>Beneficiario (solo para «fijo»)
            <select name="beneficiario_id" className={INPUT}>
              <option value="">—</option>
              {(benef ?? []).filter((b: any) => b.activo).map((b: any) => (
                <option key={b.id} value={b.id}>{b.nombre}</option>
              ))}
            </select>
          </label>
          <label className={LABEL}>Porcentaje
            <input name="porcentaje" required inputMode="decimal" placeholder="10" className={INPUT} />
          </label>
          <label className={LABEL}>Base de la closer (solo para «closer»)
            <select name="base" className={INPUT}>
              <option value="neto_proveedor">Lo que recibe el proveedor (base + 6 %)</option>
              <option value="base_imponible">La base imponible (sin el 6 %)</option>
            </select>
          </label>
          <div className="sm:col-span-2"><button className={BTN_PRIMARY}>Guardar línea</button></div>
        </form>
      </Card>

      <h2 className="font-display font-bold text-cx-noche mb-2">Enlaces de las closers</h2>
      <Card className="mb-8">
        {closers.length && serviciosConReparto.length ? (
          <ul className="divide-y divide-cx-borde">
            {serviciosConReparto.map((sid) => (
              <li key={sid} className="px-5 py-4">
                <p className="font-medium text-cx-noche text-sm mb-2">{servTitulo.get(sid)}</p>
                <ul className="grid gap-1">
                  {closers.map((c: any) => (
                    <li key={c.id} className="text-xs text-cx-texto-2 break-all">
                      <span className="font-medium text-cx-noche">{c.nombre}:</span> {SITE}/servicio/{sid}?v={c.codigo}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-cx-texto-2">
            Los enlaces aparecen cuando hay al menos una closer activa con código y un servicio con reparto.
          </p>
        )}
      </Card>

      <h2 className="font-display font-bold text-cx-noche mb-2">Comisiones registradas</h2>
      <Card className="mb-8">
        {lineas?.length ? (
          <ul className="divide-y divide-cx-borde">
            {lineas.map((l: any) => (
              <li key={l.id} className="px-5 py-3 flex items-center gap-3 text-sm flex-wrap">
                <span className="min-w-40 text-cx-noche">{nombreB.get(l.beneficiario_id) ?? "—"}</span>
                <span className="font-medium">{fmtEur(Number(l.importe))}</span>
                <span className="text-xs text-cx-texto-2">{l.concepto === "closer" ? "comisión closer" : "reparto"} · {Number(l.porcentaje)} %</span>
                <span className="text-xs text-cx-texto-2 ml-auto">libre desde {l.liberar_desde}</span>
                <Badge tone={l.estado === "anulada" ? "gris" : l.estado === "pagada" ? "verde" : "ambar"}>{l.estado}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-cx-texto-2">Todavía no hay ventas con reparto.</p>
        )}
      </Card>

      <h2 className="font-display font-bold text-cx-noche mb-2">Beneficiarios</h2>
      <Card className="mb-4">
        {benef?.length ? (
          <ul className="divide-y divide-cx-borde">
            {benef.map((b: any) => (
              <li key={b.id} className="px-5 py-3">
                <details>
                  <summary className="cursor-pointer flex items-center gap-3 flex-wrap text-sm">
                    <span className="font-medium text-cx-noche">{b.nombre}</span>
                    <Badge tone="celeste">{b.rol}</Badge>
                    <span className="text-xs text-cx-texto-2">{b.tipo.replace("_", " ")}{b.pais ? ` · ${b.pais}` : ""}</span>
                    {!b.activo && <Badge tone="gris">inactivo</Badge>}
                    {!b.mandato_firmado_en && <Badge tone="ambar">sin mandato</Badge>}
                    {b.tipo === "no_residente" && !b.certificado_residencia_hasta && <Badge tone="ambar">sin certificado</Badge>}
                    {pendiente.get(b.id) ? <span className="ml-auto text-xs text-cx-texto-2">pendiente: {fmtEur(pendiente.get(b.id) as number)}</span> : null}
                  </summary>
                  <div className="mt-4"><FormBeneficiario b={b} /></div>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-cx-texto-2">Aún no hay beneficiarios.</p>
        )}
      </Card>
      <Card className="p-5">
        <h3 className="font-medium text-cx-noche mb-3">Añadir beneficiario</h3>
        <FormBeneficiario />
      </Card>
    </div>
  );
}
