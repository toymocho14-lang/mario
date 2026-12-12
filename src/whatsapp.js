// Envío de mensajes por la WhatsApp Cloud API de Meta.
import crypto from "node:crypto";

const VERSION_API = "v23.0";

export async function enviarTexto(para, texto) {
  const url = `https://graph.facebook.com/${VERSION_API}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: para,
      type: "text",
      text: { body: texto.slice(0, 4096), preview_url: false },
    }),
  });
  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`WhatsApp respondió ${res.status}: ${detalle}`);
  }
}

// Marca el mensaje como leído (los dos checks azules) y muestra "escribiendo...".
export async function marcarLeido(idMensaje) {
  const url = `https://graph.facebook.com/${VERSION_API}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      status: "read",
      message_id: idMensaje,
      typing_indicator: { type: "text" },
    }),
  }).catch(() => {});
}

// Comprueba que la petición viene realmente de Meta (cabecera X-Hub-Signature-256).
export function firmaValida(cuerpoCrudo, firma) {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) return true; // sin secreto configurado no se puede verificar
  if (!firma || !cuerpoCrudo) return false;
  const esperado = "sha256=" + crypto.createHmac("sha256", secreto).update(cuerpoCrudo).digest("hex");
  const a = Buffer.from(esperado);
  const b = Buffer.from(firma);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
