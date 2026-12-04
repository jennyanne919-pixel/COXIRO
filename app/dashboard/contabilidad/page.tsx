import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rolEfectivo } from "@/lib/admin/vista";
import { enTrimestre, etiquetaPeriodo, hoyMadrid, leerPeriodo } from "@/lib/admin/contabilidad";
import { CATEGORIAS_GASTO, cargarContabilidadProveedor, resumenPeriodo } from "@/lib/proveedor/contabilidad";
import { OBLIGACIONES_PROVEEDOR, proximoVencimientoProveedor, type TipoLegal } from "@/lib/proveedor/obligaciones";
import SelectorPeriodo from "@/components/dashboard/SelectorPeriodo";
import { Badge, BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, fmtEur, PageHeader, StatCard } from "@/components/dashboard/ui";
import { crearGastoProveedor, borrarGastoProveedor } from "./actions";

export const dynamic = "force-dynamic";

const INPUT = "rounded-lg border border-cx-borde bg-white px-2.5 py-1.5 text-sm text-cx-noche";
const fechaLarga = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("es-ES", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export default async function ContabilidadPage({
  searchParams,
}: {
  searchParams: Promise<{ a?: string; t?: string; ok?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await supabase.from("users").select("role").eq("id", user.id).single();
  if ((await rolEfectivo(user.email, perfil?.role)) !== "provider") redirect("/dashboard");

  const admin = createAdminClient();
  const hoy = hoyMadrid();
  const { anio, trimestre } = sp.a || sp.t ? leerPeriodo(sp) : { anio: Number(hoy.slice(0, 4)), trimestre: 0 };

  const [{ data: provider }, datos] = await Promise.all([
    admin.from("providers").select("legal_type").eq("user_id", user.id).maybeSingle(),
    cargarContabilidadProveedor(admin, user.id, anio),
  ]);
  const tipoLegal: TipoLegal = provider?.legal_type === "sociedad" ? "sociedad" : "autonomo";
  const anioHoy = Number(hoy.slice(0, 4));
  const primero = datos.primeraVenta ? Number(datos.primeraVenta.slice(0, 4)) : anioHoy;
  const anios = Array.from({ length: Math.max(anioHoy, anio) - Math.min(primero, anio) + 1 }, (_, i) => Math.max(anioHoy, anio) - i);

  const res = resumenPeriodo(datos.ingresos, datos.gastos, anio, trimestre);
  const porTrimestre = [1, 2, 3, 4].map((q) => ({ q, ...resumenPeriodo(datos.ingresos, datos.gastos, anio, q) }));
  const gastosPeriodo = datos.gastos.filter((g) => enTrimestre(g.fecha, anio, trimestre));
  const qs = `a=${anio}&t=${trimestre}`;

  const obligaciones = OBLIGACIONES_PROVEEDOR.filter((o) => o.aplica.includes(tipoLegal))
    .map((o) => ({ o, ...proximoVencimientoProveedor(o, hoy) }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  return (
    <div>
      <PageHeader
        title="Contabilidad"
        subtitle="Tus ingresos a través de Coxiro, tus gastos y los plazos fiscales que suelen tocarte"
      />

      <p className="rounded-xl bg-cx-hielo border border-cx-borde text-xs text-cx-texto-2 px-4 py-3 mb-6 max-w-3xl">
        Información orientativa para ordenar tus cuentas. No sustituye el consejo de tu gestor: los impuestos que te
        corresponden dependen de tu situación, de tu zona y de tu actividad.
      </p>

      {sp.ok && <p className="mb-4 rounded-xl bg-green-50 text-green-800 text-sm px-4 py-3">Gasto guardado.</p>}
      {sp.error && (
        <p className="mb-4 rounded-xl bg-amber-50 text-amber-900 text-sm px-4 py-3">
          No se ha podido guardar el gasto. Revisa la fecha, el concepto y los importes.
        </p>
      )}

      <SelectorPeriodo base="/dashboard/contabilidad" anio={anio} trimestre={trimestre} anios={anios} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <StatCard className="col-span-2 sm:col-span-1" dark icon="trend" label="Ingresos netos" value={fmtEur(res.ingresos)} />
        <StatCard icon="doc" label="Gastos deducibles" value={fmtEur(res.gastosDeducibles)} />
        <StatCard icon="bag" label="Resultado orientativo" value={fmtEur(res.resultado)} />
        <StatCard icon="trend" label="Cobrado desde el inicio" value={fmtEur(datos.acumulado)} />
      </div>
      <p className="text-xs text-cx-texto-2 -mt-5 mb-8">
        Ingresos netos = lo que Coxiro te corresponde por tus ventas cobradas ({res.ventas}{" "}
        {res.ventas === 1 ? "venta" : "ventas"} en el periodo). Resultado = ingresos menos la base de tus gastos
        deducibles, antes de impuestos.
      </p>

      <h2 className="font-display font-bold text-lg text-cx-noche mb-3">Por trimestres de {anio}</h2>
      <Card className="mb-3">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-cx-texto-2 border-b border-cx-borde">
                <th className="px-4 py-2.5 font-medium">Trimestre</th>
                <th className="px-4 py-2.5 font-medium text-right">Ventas</th>
                <th className="px-4 py-2.5 font-medium text-right">Ingresos</th>
                <th className="px-4 py-2.5 font-medium text-right">Gastos deducibles</th>
                <th className="px-4 py-2.5 font-medium text-right">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cx-borde text-cx-noche">
              {porTrimestre.map((q) => (
                <tr key={q.q}>
                  <td className="px-4 py-2.5">
                    <a href={`/dashboard/contabilidad?a=${anio}&t=${q.q}`} className="hover:underline">
                      {q.q}.º trimestre
                    </a>
                  </td>
                  <td className="px-4 py-2.5 text-right">{q.ventas}</td>
                  <td className="px-4 py-2.5 text-right">{fmtEur(q.ingresos)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtEur(q.gastosDeducibles)}</td>
                  <td className="px-4 py-2.5 text-right font-medium">{fmtEur(q.resultado)}</td>
                </tr>
              ))}
              {(() => {
                const t = resumenPeriodo(datos.ingresos, datos.gastos, anio, 0);
                return (
                  <tr className="font-bold bg-cx-hielo/60">
                    <td className="px-4 py-2.5">Año {anio}</td>
                    <td className="px-4 py-2.5 text-right">{t.ventas}</td>
                    <td className="px-4 py-2.5 text-right">{fmtEur(t.ingresos)}</td>
                    <td className="px-4 py-2.5 text-right">{fmtEur(t.gastosDeducibles)}</td>
                    <td className="px-4 py-2.5 text-right">{fmtEur(t.resultado)}</td>
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="flex gap-2 flex-wrap mb-10">
        <a href={`/dashboard/contabilidad/exportar?tipo=ingresos&${qs}`} className={BTN_SECONDARY}>
          Descargar ingresos (CSV) · {etiquetaPeriodo(anio, trimestre)}
        </a>
        <a href={`/dashboard/contabilidad/exportar?tipo=gastos&${qs}`} className={BTN_SECONDARY}>
          Descargar gastos (CSV) · {etiquetaPeriodo(anio, trimestre)}
        </a>
      </div>

      <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Tus gastos</h2>
      <p className="text-sm text-cx-texto-2 mb-3">
        Apunta lo que gastas en tu actividad para tener el resultado del trimestre y pasárselo a tu gestor.
      </p>
      <Card className="p-5 mb-4">
        <form action={crearGastoProveedor} className="flex items-end gap-3 flex-wrap">
          <label className="text-xs text-cx-texto-2 grid gap-1">
            Fecha
            <input type="date" name="fecha" required defaultValue={hoy} className={INPUT} />
          </label>
          <label className="text-xs text-cx-texto-2 grid gap-1 flex-1 basis-48">
            Concepto
            <input type="text" name="concepto" required maxLength={200} className={INPUT} />
          </label>
          <label className="text-xs text-cx-texto-2 grid gap-1">
            Categoría
            <select name="categoria" className={INPUT}>
              {CATEGORIAS_GASTO.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-cx-texto-2 grid gap-1">
            Base (€)
            <input type="text" inputMode="decimal" name="base" required placeholder="0,00" className={`${INPUT} w-24`} />
          </label>
          <label className="text-xs text-cx-texto-2 grid gap-1">
            Impuesto (€)
            <input type="text" inputMode="decimal" name="cuota" placeholder="0,00" className={`${INPUT} w-24`} />
          </label>
          <label className="text-xs text-cx-noche flex items-center gap-1.5 pb-2">
            <input type="checkbox" name="deducible" defaultChecked /> Deducible
          </label>
          <button className={BTN_PRIMARY}>Añadir gasto</button>
        </form>
      </Card>

      <Card className="mb-10">
        {gastosPeriodo.length ? (
          <ul className="divide-y divide-cx-borde">
            {gastosPeriodo.map((g) => (
              <li key={g.id} className="flex items-center gap-3 px-4 py-3 flex-wrap sm:flex-nowrap">
                <div className="flex-1 min-w-0 basis-48">
                  <p className="font-medium text-cx-noche truncate">{g.concepto}</p>
                  <p className="text-xs text-cx-texto-2">
                    {g.fecha} · {g.categoria}
                  </p>
                </div>
                {!g.deducible && <Badge tone="gris">No deducible</Badge>}
                <p className="font-display font-bold text-cx-noche w-28 text-right">{fmtEur(g.total)}</p>
                <form action={borrarGastoProveedor}>
                  <input type="hidden" name="id" value={g.id} />
                  <button className={BTN_SECONDARY}>Quitar</button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="doc" title="Sin gastos en este periodo" text="Los que añadas aparecerán aquí." />
        )}
      </Card>

      <h2 className="font-display font-bold text-lg text-cx-noche mb-1">Plazos fiscales habituales</h2>
      <p className="text-sm text-cx-texto-2 mb-3">
        Para {tipoLegal === "sociedad" ? "una sociedad" : "un autónomo o persona física"} (según tu perfil). Son plazos
        generales: si el último día cae en fin de semana pasa al siguiente día hábil (los festivos no están
        contemplados). Confirma con tu gestor cuáles te corresponden; en Melilla, Ceuta o Canarias los impuestos
        indirectos son distintos del IVA.
      </p>
      <Card className="mb-10">
        <ul className="divide-y divide-cx-borde">
          {obligaciones.map(({ o, fecha, dias }) => (
            <li key={o.id} className="px-4 py-3.5">
              <div className="flex items-start gap-3 flex-wrap">
                <div className="flex-1 basis-64 min-w-0">
                  <p className="font-medium text-cx-noche">{o.titulo}</p>
                  <p className="text-xs text-cx-texto-2 mt-0.5">{o.que}</p>
                  <p className="text-xs text-cx-texto-2 mt-0.5">{o.cuando}</p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-medium text-cx-noche capitalize">{fechaLarga(fecha)}</p>
                  <Badge tone={dias <= 15 ? "ambar" : "gris"}>
                    {dias === 0 ? "Hoy" : dias === 1 ? "Mañana" : `En ${dias} días`}
                  </Badge>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
