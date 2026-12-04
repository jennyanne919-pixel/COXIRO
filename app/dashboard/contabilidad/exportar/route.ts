import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTrimestre, leerPeriodo } from "@/lib/admin/contabilidad";
import { cargarContabilidadProveedor } from "@/lib/proveedor/contabilidad";

export const dynamic = "force-dynamic";

// CSV para el gestor: separador ";" y coma decimal (Excel en español).
// Se neutralizan las celdas que empiezan por = + - @ (inyección de fórmulas).
const num = (n: number) => n.toFixed(2).replace(".", ",");
const txt = (v: string) => {
  let s = String(v ?? "");
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();
  const { data: prov } = user
    ? await admin.from("providers").select("user_id").eq("user_id", user.id).maybeSingle()
    : { data: null };
  if (!user || !prov) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const tipo = searchParams.get("tipo") === "gastos" ? "gastos" : "ingresos";
  const { anio, trimestre } = leerPeriodo({
    a: searchParams.get("a") ?? undefined,
    t: searchParams.get("t") ?? undefined,
  });
  const datos = await cargarContabilidadProveedor(admin, user.id, anio);

  const lineas: string[] = [];
  if (tipo === "ingresos") {
    lineas.push(["Fecha", "Servicio", "Importe neto cobrado a través de Coxiro (EUR)"].join(";"));
    datos.ingresos
      .filter((i) => enTrimestre(i.fecha, anio, trimestre))
      .forEach((i) => lineas.push([i.fecha, txt(i.servicio), num(i.neto)].join(";")));
  } else {
    lineas.push(["Fecha", "Concepto", "Categoría", "Base (EUR)", "Impuesto soportado (EUR)", "Total (EUR)", "Deducible"].join(";"));
    datos.gastos
      .filter((g) => enTrimestre(g.fecha, anio, trimestre))
      .forEach((g) =>
        lineas.push(
          [g.fecha, txt(g.concepto), txt(g.categoria), num(g.base), num(g.cuota), num(g.total), g.deducible ? "Sí" : "No"].join(";")
        )
      );
  }

  const nombre = `coxiro-${tipo}-${anio}${trimestre ? `-T${trimestre}` : ""}.csv`;
  return new NextResponse("﻿" + lineas.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombre}"`,
    },
  });
}
