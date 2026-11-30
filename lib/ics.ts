// Archivo de calendario (.ics) para adjuntar a los emails de una cita.
const fmt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function crearIcs(p: {
  uid: string;
  inicio: string;
  fin: string;
  titulo: string;
  descripcion?: string;
  url?: string | null;
}): Buffer {
  const lineas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Coxiro//Agenda//ES",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${p.uid}@coxiro.es`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    `DTSTART:${fmt(p.inicio)}`,
    `DTEND:${fmt(p.fin)}`,
    `SUMMARY:${esc(p.titulo)}`,
    p.descripcion ? `DESCRIPTION:${esc(p.descripcion)}` : "",
    p.url ? `URL:${esc(p.url)}` : "",
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(p.titulo)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return Buffer.from(lineas.join("\r\n"), "utf8");
}
