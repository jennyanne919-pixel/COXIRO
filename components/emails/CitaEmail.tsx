import { Html, Head, Body, Container, Heading, Text, Preview, Button } from "@react-email/components";

export type CitaVariante = "confirmada" | "recordatorio24" | "recordatorio1" | "cancelada" | "enlace" | "propuesta" | "rechazada";

const TITULOS: Record<CitaVariante, string> = {
  confirmada: "Cita confirmada",
  recordatorio24: "Recordatorio: tu sesión es en las próximas 24 horas",
  recordatorio1: "Recordatorio: tu sesión empieza en una hora",
  cancelada: "Cita cancelada",
  enlace: "Nuevo enlace para tu videollamada",
  propuesta: "Tu profesional te propone una sesión",
  rechazada: "El cliente no puede en el horario propuesto",
};

export const tituloCita = (v: CitaVariante) => TITULOS[v];

export default function CitaEmail({
  variante,
  nombre,
  servicio,
  conQuien,
  cuando,
  enlaceVideo,
  enlacePanel,
  nota,
}: {
  variante: CitaVariante;
  nombre: string;
  servicio: string;
  conQuien: string;
  cuando: string;
  enlaceVideo?: string | null;
  enlacePanel: string;
  nota?: string;
}) {
  return (
    <Html>
      <Head />
      <Preview>
        {TITULOS[variante]} — {cuando}
      </Preview>
      <Body style={{ backgroundColor: "#EAF7FF", fontFamily: "Helvetica, Arial, sans-serif" }}>
        <Container style={{ padding: "40px 24px", maxWidth: "480px" }}>
          <Text style={{ fontSize: "20px", fontWeight: 700, color: "#07142B", marginBottom: "24px" }}>coxiro</Text>
          <Heading style={{ fontSize: "22px", color: "#07142B" }}>{TITULOS[variante]}</Heading>
          <Text style={{ fontSize: "15px", color: "#07142B", lineHeight: "1.6" }}>Hola {nombre},</Text>
          <Text style={{ fontSize: "17px", fontWeight: 700, color: "#07142B", margin: "0 0 4px" }}>{servicio}</Text>
          <Text style={{ fontSize: "15px", color: "#07142B", margin: "0 0 4px" }}>Con {conQuien}</Text>
          <Text style={{ fontSize: "15px", color: "#07142B", margin: "0 0 12px" }}>{cuando} (hora de Madrid)</Text>
          {nota ? <Text style={{ fontSize: "14px", color: "#07142B", lineHeight: "1.6" }}>{nota}</Text> : null}
          {variante === "propuesta" || variante === "rechazada" ? (
            <Button
              href={enlacePanel}
              style={{
                backgroundColor: "#38C6FF",
                color: "#07142B",
                fontWeight: 600,
                fontSize: "15px",
                padding: "12px 24px",
                borderRadius: "999px",
                textDecoration: "none",
                display: "inline-block",
                marginTop: "8px",
              }}
            >
              {variante === "propuesta" ? "Aceptar o proponer otra hora" : "Proponer otra hora"}
            </Button>
          ) : variante !== "cancelada" && enlaceVideo ? (
            <Button
              href={enlaceVideo}
              style={{
                backgroundColor: "#38C6FF",
                color: "#07142B",
                fontWeight: 600,
                fontSize: "15px",
                padding: "12px 24px",
                borderRadius: "999px",
                textDecoration: "none",
                display: "inline-block",
                marginTop: "8px",
              }}
            >
              Unirme a la videollamada
            </Button>
          ) : null}
          <Text style={{ fontSize: "13px", color: "#5A6478", marginTop: "28px" }}>
            Puedes ver o gestionar tus citas en <a href={enlacePanel}>tu agenda de Coxiro</a>.
            {variante === "confirmada" ? " Adjuntamos el archivo para añadirla a tu calendario." : ""}
          </Text>
          <Text style={{ fontSize: "12px", color: "#5A6478", marginTop: "16px" }}>
            Este es un aviso del servicio que has contratado, no un mensaje publicitario.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
