// Único punto de acceso a la IA. Cambiar de proveedor solo debe tocar esta carpeta.
// Proveedor actual: Anthropic (Claude) por API. Variables de entorno (solo servidor):
//   ANTHROPIC_API_KEY  clave de la cuenta de API (con saldo prepago y límite mensual)
//   AI_MODEL           identificador del modelo (se confirma en la consola de Anthropic)
//   AI_ENABLED         "false" apaga la IA sin desplegar

export type Herramienta = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

export type Bloque =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };

export type Mensaje = { role: "user" | "assistant"; content: string | Bloque[] };

export const iaDisponible = () =>
  process.env.AI_ENABLED !== "false" && !!process.env.ANTHROPIC_API_KEY && !!process.env.AI_MODEL;

export async function chat(params: {
  system: string;
  messages: Mensaje[];
  tools?: Herramienta[];
  maxTokens?: number;
}): Promise<{ content: Bloque[]; stopReason: string; tokensIn: number; tokensOut: number }> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL,
      max_tokens: params.maxTokens ?? 500,
      system: params.system,
      messages: params.messages,
      tools: params.tools,
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.error("[ia] error del proveedor", res.status, (await res.text()).slice(0, 300));
    throw new Error("ia_no_disponible");
  }
  const j: any = await res.json();
  return {
    content: j.content ?? [],
    stopReason: j.stop_reason ?? "",
    tokensIn: j.usage?.input_tokens ?? 0,
    tokensOut: j.usage?.output_tokens ?? 0,
  };
}
