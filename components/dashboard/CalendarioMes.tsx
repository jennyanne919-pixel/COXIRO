import Link from "next/link";
import { diaSemana, etiquetaDia, hoyMadrid } from "@/lib/agenda";

export type TonoDia = "verde" | "naranja" | "rojo" | "azul" | "gris";

export type DiaCalendario = {
  tono: TonoDia;
  citas: { hora: string; titulo: string; enlace?: string | null }[];
  nota?: string; // texto cuando no hay citas ("No atiendes este día", "Libre"…)
  ocupacion?: number; // 0 (libre, verde) a 1 (completo, rojo): color en degradado
  href?: string; // si existe, el día es un enlace (para elegir día al reservar)
};

// Verde (libre) → amarillo → naranja → rojo (completo).
const colorOcupacion = (o: number) => {
  const x = Math.min(1, Math.max(0, o));
  const h = Math.round(135 * (1 - x));
  return { backgroundColor: `hsl(${h} 70% 82%)`, borderColor: `hsl(${h} 55% 58%)`, color: "#07142B" };
};

const TONOS: Record<TonoDia, string> = {
  verde: "bg-emerald-100 text-emerald-900 border-emerald-200",
  naranja: "bg-amber-100 text-amber-900 border-amber-300",
  rojo: "bg-red-100 text-red-900 border-red-300",
  azul: "bg-cx-celeste/25 text-cx-noche border-cx-celeste/50",
  gris: "bg-cx-hielo text-cx-texto-2 border-cx-borde",
};

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const CABECERA = ["L", "M", "X", "J", "V", "S", "D"];

export type LeyendaItem = { tono: TonoDia; texto: string };

// Calendario mensual sin JavaScript en cliente: el desplegable de cada día sale
// al pasar el ratón (escritorio) o al tocar el día (móvil).
export default function CalendarioMes({
  mes,
  base,
  dias,
  leyenda,
  degradado = false,
  seleccion,
  extraQuery,
}: {
  mes: string; // "YYYY-MM"
  base: string; // ruta para los enlaces de mes anterior y siguiente
  dias: Record<string, DiaCalendario>;
  leyenda: LeyendaItem[];
  degradado?: boolean; // leyenda en degradado libre → completo
  seleccion?: string; // día marcado ("YYYY-MM-DD")
  extraQuery?: string; // parámetros que se conservan al cambiar de mes (p. ej. "cambiar=…")
}) {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const huecosInicio = diaSemana(`${mes}-01`) - 1;
  const hoy = hoyMadrid();
  const ant = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const sig = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const mesHoy = hoy.slice(0, 7);

  const celdas: (number | null)[] = [
    ...Array.from({ length: huecosInicio }, () => null),
    ...Array.from({ length: ultimo }, (_, i) => i + 1),
  ];

  const navCls =
    "rounded-full border border-cx-borde bg-white px-3 py-1 text-xs font-medium text-cx-texto-2 hover:border-cx-celeste";

  return (
    <div className="rounded-2xl border border-cx-borde bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-4">
        <Link href={`${base}?m=${ant}${extraQuery ? `&${extraQuery}` : ""}`} className={navCls} aria-label="Mes anterior">
          ← Anterior
        </Link>
        <div className="text-center">
          <p className="font-display font-bold text-cx-noche capitalize">
            {MESES[m - 1]} {y}
          </p>
          {mes !== mesHoy && (
            <Link href={`${base}?m=${mesHoy}${extraQuery ? `&${extraQuery}` : ""}`} className="text-xs text-cx-prof underline">
              Ir a hoy
            </Link>
          )}
        </div>
        <Link href={`${base}?m=${sig}${extraQuery ? `&${extraQuery}` : ""}`} className={navCls} aria-label="Mes siguiente">
          Siguiente →
        </Link>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[11px] font-medium text-cx-texto-2 mb-1.5">
        {CABECERA.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {celdas.map((d, i) => {
          if (d === null) return <span key={`v${i}`} />;
          const ymd = `${mes}-${String(d).padStart(2, "0")}`;
          const info = dias[ymd];
          const tono: TonoDia = info?.tono ?? "gris";
          const n = info?.citas.length ?? 0;
          const col = i % 7;
          const lado = col <= 2 ? "left-0" : col >= 4 ? "right-0" : "left-1/2 -translate-x-1/2";
          const pasado = ymd < hoy;
          const estilo = info?.ocupacion !== undefined ? colorOcupacion(info.ocupacion) : undefined;
          const base = `relative w-full aspect-square sm:aspect-[4/3] rounded-lg border text-sm font-medium flex items-center justify-center ${
            estilo ? "" : TONOS[tono]
          } ${pasado ? "opacity-60" : ""} ${ymd === hoy ? "ring-2 ring-cx-noche" : ""} ${
            ymd === seleccion ? "outline outline-4 outline-cx-noche" : ""
          }`;
          if (info?.href) {
            return (
              <Link
                key={ymd}
                href={info.href}
                style={estilo}
                aria-label={`${etiquetaDia(ymd)}: ${info.nota ?? "disponible"}`}
                className={`${base} hover:brightness-95`}
              >
                {d}
              </Link>
            );
          }
          return (
            <div key={ymd} className="group relative">
              <button
                type="button"
                aria-label={`${etiquetaDia(ymd)}: ${n === 0 ? "sin citas" : n === 1 ? "1 cita" : `${n} citas`}`}
                style={estilo}
                className={base}
              >
                {d}
                {n > 0 && (
                  <span className="absolute top-0.5 right-1 text-[10px] font-bold leading-none">{n}</span>
                )}
              </button>
              <div
                role="tooltip"
                className={`hidden group-hover:block group-focus-within:block absolute z-20 top-full mt-1 w-60 rounded-xl border border-cx-borde bg-white p-3 text-left shadow-lg ${lado}`}
              >
                <p className="text-xs font-medium text-cx-noche capitalize mb-1.5">{etiquetaDia(ymd)}</p>
                {n > 0 ? (
                  <ul className="grid gap-1.5">
                    {info!.citas.map((c, k) => (
                      <li key={k} className="text-xs text-cx-noche">
                        <span className="font-semibold">{c.hora}</span> · {c.titulo}
                        {c.enlace ? (
                          <>
                            {" "}
                            <a
                              href={c.enlace}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-cx-prof underline"
                            >
                              Unirme
                            </a>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-cx-texto-2">{info?.nota ?? "Sin citas"}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {degradado && (
        <div className="mt-4 flex items-center gap-2 text-xs text-cx-texto-2">
          <span>Libre</span>
          <span
            className="h-3 flex-1 max-w-48 rounded-full border border-cx-borde"
            style={{ background: "linear-gradient(to right, hsl(135 70% 82%), hsl(68 70% 82%), hsl(0 70% 82%))" }}
          />
          <span>Completo</span>
        </div>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-xs text-cx-texto-2">
        {leyenda.map((l) => (
          <li key={l.texto} className="flex items-center gap-1.5">
            <span className={`w-3 h-3 rounded border ${TONOS[l.tono]}`} />
            {l.texto}
          </li>
        ))}
      </ul>
    </div>
  );
}
