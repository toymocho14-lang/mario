// Servidor del webhook: recibe los mensajes de WhatsApp y responde con Claude.
import "dotenv/config";
import express from "express";
import { appendFileSync, mkdirSync } from "node:fs";
import { responder } from "./asistente.js";
import { enviarTexto, marcarLeido, firmaValida } from "./whatsapp.js";

const HORAS_CONVERSACION = 6; // tras 6 h sin mensajes, la conversación empieza de cero
const MAX_MENSAJES = 80; // conversaciones muy largas también empiezan de cero
const HORAS_PAUSA = 12; // tras pasar a humano, el bot se calla este tiempo con ese cliente

const conversaciones = new Map(); // telefono -> { historial, ultimo, pausadoHasta }
const colas = new Map(); // telefono -> promesa (procesa los mensajes de cada cliente en orden)
const vistos = new Set(); // ids de mensajes ya procesados (Meta a veces reenvía)

function conversacionDe(tel) {
  const ahora = Date.now();
  let c = conversaciones.get(tel);
  if (!c || ahora - c.ultimo > HORAS_CONVERSACION * 3600_000 || c.historial.length > MAX_MENSAJES) {
    c = { historial: [], ultimo: ahora, pausadoHasta: c?.pausadoHasta || 0 };
    conversaciones.set(tel, c);
  }
  c.ultimo = ahora;
  return c;
}

async function avisarDueno(texto) {
  const dueno = process.env.NUMERO_DUENO;
  if (!dueno) return console.log("[aviso al dueño]\n" + texto);
  try {
    await enviarTexto(dueno, texto);
  } catch (err) {
    // Meta solo deja escribir libremente a un número que escribió en las últimas 24 h.
    console.error("No se pudo avisar al dueño por WhatsApp:", err.message);
    console.log("[aviso al dueño]\n" + texto);
  }
}

function guardarPedido(pedido) {
  mkdirSync(new URL("../pedidos/", import.meta.url), { recursive: true });
  appendFileSync(new URL("../pedidos/pedidos.jsonl", import.meta.url), JSON.stringify(pedido) + "\n");
}

function textoPedido(p) {
  const lineas = p.items.map((i) => `• ${i.cantidad} x ${i.plato} (S/ ${i.precio_unitario})`).join("\n");
  return [
    `🧾 *NUEVO PEDIDO* — ${p.nombre_cliente}`,
    `Cliente: +${p.telefono}`,
    lineas,
    `Modalidad: ${p.modalidad}${p.modalidad === "delivery" ? `\nDirección: ${p.direccion}` : ""}`,
    `Pago: ${p.forma_pago}`,
    `*Total: S/ ${p.total}*`,
    p.notas ? `Notas: ${p.notas}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// Mensajes que el dueño envía al número del bot.
async function comandoDueno(texto) {
  const m = texto.trim().match(/^bot\s+(\d{8,15})$/i);
  if (m) {
    const c = conversaciones.get(m[1]);
    if (c) c.pausadoHasta = 0;
    await avisarDueno(`✅ El asistente vuelve a responder a +${m[1]}.`);
    return true;
  }
  return false;
}

async function procesarMensaje(msg) {
  const tel = msg.from;
  const conv = conversacionDe(tel);

  if (tel === process.env.NUMERO_DUENO && msg.type === "text" && (await comandoDueno(msg.text.body))) return;
  if (conv.pausadoHasta > Date.now()) return; // una persona está atendiendo a este cliente

  await marcarLeido(msg.id);

  if (msg.type !== "text") {
    await enviarTexto(
      tel,
      "¡Hola! Por ahora solo puedo leer mensajes de texto 🙏 ¿Me escribes lo que necesitas?",
    );
    return;
  }

  const respuesta = await responder(conv.historial, msg.text.body, {
    registrarPedido: async (datos) => {
      const pedido = { ...datos, telefono: tel, fecha: new Date().toISOString() };
      guardarPedido(pedido);
      await avisarDueno(textoPedido(pedido));
      return "Pedido registrado y enviado al restaurante.";
    },
    pasarAHumano: async (motivo) => {
      conv.pausadoHasta = Date.now() + HORAS_PAUSA * 3600_000;
      await avisarDueno(
        `🙋 Un cliente necesita atención: +${tel}\nMotivo: ${motivo}\n\n` +
          `El asistente no le responderá durante ${HORAS_PAUSA} h. Para reactivarlo escribe: bot ${tel}`,
      );
      return "Encargado avisado.";
    },
  });

  if (respuesta) await enviarTexto(tel, respuesta);
}

const app = express();
app.use(express.json({ verify: (req, _res, buf) => (req.cuerpoCrudo = buf) }));

// Meta llama a esta ruta una vez para verificar el webhook.
app.get("/webhook", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

// Aquí llegan los mensajes de los clientes.
app.post("/webhook", (req, res) => {
  if (!firmaValida(req.cuerpoCrudo, req.get("x-hub-signature-256"))) return res.sendStatus(401);
  res.sendStatus(200); // responder rápido a Meta; el trabajo sigue en segundo plano

  for (const entrada of req.body?.entry || []) {
    for (const cambio of entrada.changes || []) {
      for (const msg of cambio.value?.messages || []) {
        if (vistos.has(msg.id)) continue;
        vistos.add(msg.id);
        if (vistos.size > 5000) vistos.delete(vistos.values().next().value);

        const anterior = colas.get(msg.from) || Promise.resolve();
        const siguiente = anterior
          .then(() => procesarMensaje(msg))
          .catch(async (err) => {
            console.error(`Error atendiendo a ${msg.from}:`, err);
            await enviarTexto(
              msg.from,
              "Disculpa, tuve un problema técnico 😓 Intenta de nuevo en un momento o llámanos directamente.",
            ).catch(() => {});
          });
        colas.set(msg.from, siguiente);
      }
    }
  }
});

app.get("/", (_req, res) => res.send("Bot del restaurante funcionando ✅"));

const puerto = process.env.PORT || 3000;
app.listen(puerto, () => console.log(`Bot escuchando en el puerto ${puerto}`));
