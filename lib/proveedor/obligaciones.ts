// Calendario orientativo de obligaciones del profesional según sea autónomo o sociedad.
// Son plazos generales. Dependen del régimen, de la zona (IVA, IPSI o IGIC) y de la
// actividad: lo que le aplique a cada profesional lo confirma su gestor.
// Última revisión de este listado: 04/12/2026.

export type TipoLegal = "autonomo" | "sociedad";

export type ObligacionProveedor = {
  id: string;
  titulo: string;
  que: string;
  cuando: string;
  fechas?: { mes: number; dia: number }[]; // vencimientos fijos de cada año
  mensual?: boolean;
  aplica: TipoLegal[];
};

const TRIM = [
  { mes: 1, dia: 30 },
  { mes: 4, dia: 20 },
  { mes: 7, dia: 20 },
  { mes: 10, dia: 20 },
];

export const OBLIGACIONES_PROVEEDOR: ObligacionProveedor[] = [
  {
    id: "m130",
    titulo: "Pago fraccionado del IRPF (modelo 130)",
    que: "Adelanto trimestral del IRPF si tributas en estimación directa. En algunos casos no hay que presentarlo (por ejemplo, si la mayor parte de tus ingresos ya lleva retención). Pueden aplicar deducciones según tu zona de residencia.",
    cuando: "Hasta el 20 de abril, julio y octubre, y hasta el 30 de enero.",
    fechas: TRIM,
    aplica: ["autonomo"],
  },
  {
    id: "m303",
    titulo: "IVA trimestral (modelo 303)",
    que: "Solo si repercutes IVA. Si tu actividad está en Melilla (IPSI), Ceuta o Canarias (IGIC), o tus operaciones están exentas, puede que no te corresponda este modelo.",
    cuando: "Hasta el 20 de abril, julio y octubre, y hasta el 30 de enero.",
    fechas: TRIM,
    aplica: ["autonomo", "sociedad"],
  },
  {
    id: "m111",
    titulo: "Retenciones de IRPF (modelo 111)",
    que: "Solo si tienes empleados o pagas a profesionales y les retienes IRPF.",
    cuando: "Hasta el 20 de abril, julio y octubre, y hasta el 30 de enero.",
    fechas: TRIM,
    aplica: ["autonomo", "sociedad"],
  },
  {
    id: "m202",
    titulo: "Pago fraccionado del Impuesto sobre Sociedades (modelo 202)",
    que: "Adelanto a cuenta del Impuesto sobre Sociedades, si te corresponde.",
    cuando: "Hasta el 20 de abril, octubre y diciembre.",
    fechas: [
      { mes: 4, dia: 20 },
      { mes: 10, dia: 20 },
      { mes: 12, dia: 20 },
    ],
    aplica: ["sociedad"],
  },
  {
    id: "m390",
    titulo: "Resumen anual del IVA (modelo 390)",
    que: "Solo si presentas IVA trimestral.",
    cuando: "Hasta el 30 de enero.",
    fechas: [{ mes: 1, dia: 30 }],
    aplica: ["autonomo", "sociedad"],
  },
  {
    id: "m190",
    titulo: "Resumen anual de retenciones (modelo 190)",
    que: "Solo si has presentado el modelo 111 durante el año.",
    cuando: "Hasta el 31 de enero.",
    fechas: [{ mes: 1, dia: 31 }],
    aplica: ["autonomo", "sociedad"],
  },
  {
    id: "m347",
    titulo: "Operaciones con terceros (modelo 347)",
    que: "Declaración anual de clientes y proveedores con los que superes 3.005,06 € en el año.",
    cuando: "Hasta finales de febrero.",
    fechas: [{ mes: 2, dia: 28 }],
    aplica: ["autonomo", "sociedad"],
  },
  {
    id: "renta",
    titulo: "Declaración de la Renta (IRPF anual)",
    que: "Declaración anual del IRPF de la persona física. La campaña empieza en abril.",
    cuando: "Plazo habitual hasta el 30 de junio.",
    fechas: [{ mes: 6, dia: 30 }],
    aplica: ["autonomo"],
  },
  {
    id: "m200",
    titulo: "Impuesto sobre Sociedades (modelo 200)",
    que: "Declaración anual de la sociedad si su ejercicio coincide con el año natural.",
    cuando: "Hasta el 25 de julio.",
    fechas: [{ mes: 7, dia: 25 }],
    aplica: ["sociedad"],
  },
  {
    id: "cuentas",
    titulo: "Depósito de cuentas anuales (Registro Mercantil)",
    que: "La junta aprueba las cuentas dentro de los seis meses siguientes al cierre y se depositan en el mes siguiente a esa aprobación.",
    cuando: "Habitualmente hasta el 30 de julio.",
    fechas: [{ mes: 7, dia: 30 }],
    aplica: ["sociedad"],
  },
  {
    id: "reta",
    titulo: "Cuota de autónomos (RETA)",
    que: "Pago mensual a la Seguridad Social si estás dado de alta como autónomo.",
    cuando: "Cada mes, normalmente el último día hábil.",
    mensual: true,
    aplica: ["autonomo"],
  },
];

const aYmd = (d: Date) => d.toISOString().slice(0, 10);

// Si el último día cae en fin de semana, pasa al lunes. (Los festivos no se contemplan.)
function siguienteHabil(d: Date) {
  const r = new Date(d.getTime());
  while (r.getUTCDay() === 0 || r.getUTCDay() === 6) r.setUTCDate(r.getUTCDate() + 1);
  return r;
}

// Próximo vencimiento a partir de hoy ("YYYY-MM-DD", hora de Madrid).
export function proximoVencimientoProveedor(o: ObligacionProveedor, hoy: string): { fecha: string; dias: number } {
  const [y, m, d] = hoy.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  let candidatas: Date[];
  if (o.mensual) {
    // Último día hábil del mes: si cae en fin de semana, el viernes anterior.
    candidatas = [0, 1].map((k) => {
      const f = new Date(Date.UTC(y, m + k, 0));
      while (f.getUTCDay() === 0 || f.getUTCDay() === 6) f.setUTCDate(f.getUTCDate() - 1);
      return f;
    });
  } else {
    candidatas = [y, y + 1].flatMap((anio) =>
      (o.fechas ?? []).map((f) => siguienteHabil(new Date(Date.UTC(anio, f.mes - 1, f.dia))))
    );
  }
  const fut = candidatas.filter((c) => c.getTime() >= base).sort((a, b) => a.getTime() - b.getTime())[0];
  return { fecha: aYmd(fut), dias: Math.round((fut.getTime() - base) / 86400000) };
}
