import { NOMBRE_PERIODO, type Periodo } from "./datos";

const eur = (n: unknown) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" }).format(Number(n ?? 0));
const cuando = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

export function textoResumen(r: any, periodo: Periodo): string {
  if (!r.ventas) return `No has tenido ventas ${NOMBRE_PERIODO[periodo]}.`;
  let t = `${NOMBRE_PERIODO[periodo][0].toUpperCase()}${NOMBRE_PERIODO[periodo].slice(1)} llevas ${r.ventas} ${
    r.ventas === 1 ? "venta" : "ventas"
  }. Tus clientes han pagado ${eur(r.pagado_por_clientes_eur)} y a ti te corresponden ${eur(r.te_corresponde_neto_eur)} netos.`;
  if (r.mes_pasado) {
    t += ` El mes pasado: ${r.mes_pasado.ventas} ${r.mes_pasado.ventas === 1 ? "venta" : "ventas"} y ${eur(r.mes_pasado.te_corresponde_neto_eur)} netos.`;
  }
  return t;
}

export function textoExtra(r: any, periodo: Periodo): string {
  if (!r.ventas) return `No tienes ventas cobradas ${NOMBRE_PERIODO[periodo]}, así que todavía no hay extra que contar.`;
  const e = Number(r.extra_sobre_precio_sin_impuestos_eur ?? 0);
  const ventas = `${r.ventas} ${r.ventas === 1 ? "venta" : "ventas"}`;
  if (e >= 0) {
    return `${NOMBRE_PERIODO[periodo][0].toUpperCase()}${NOMBRE_PERIODO[periodo].slice(1)} has recibido ${eur(e)} más que el precio sin impuestos de tus servicios (${ventas}). Es la diferencia entre lo que te corresponde y el precio base de cada venta.`;
  }
  return `${NOMBRE_PERIODO[periodo][0].toUpperCase()}${NOMBRE_PERIODO[periodo].slice(1)} recibes ${eur(-e)} menos que el precio sin impuestos de tus servicios (${ventas}): en tu categoría Coxiro cobra comisión y no hay extra.`;
}

export function textoTop(r: any): string {
  if (!r.servicios.length) return `No hay ventas ${r.periodo} todavía.`;
  return (
    `Servicios que más venden ${r.periodo}:\n` +
    r.servicios.map((s: any, i: number) => `${i + 1}. ${s.titulo}: ${s.ventas} ${s.ventas === 1 ? "venta" : "ventas"} (${eur(s.neto_eur)} netos)`).join("\n")
  );
}

export function textoServicios(r: any): string {
  if (!r.servicios.length) return "Todavía no tienes servicios creados.";
  return r.servicios.map((s: any) => `• ${s.titulo} — ${eur(s.precio_eur)} (${s.estado})`).join("\n");
}

export function textoCompras(r: any): string {
  if (!r.compras.length) return "Todavía no tienes compras.";
  return r.compras
    .map((c: any) => `• ${new Date(c.fecha).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" })}: ${c.servicio} — ${eur(c.importe_eur)}`)
    .join("\n");
}

export function textoAgenda(r: any): string {
  if (!r.proximas.length) return "No tienes citas ni directos programados en los próximos días.";
  return r.proximas.map((p: any) => `• ${cuando(p.cuando)} (hora de Madrid): ${p.titulo}${p.tipo === "directo" ? " (directo)" : ""}`).join("\n");
}
