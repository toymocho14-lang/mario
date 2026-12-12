// El "cerebro" del bot: arma la conversación con Claude y ejecuta las herramientas
// (registrar un pedido o pasar la conversación a una persona).
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { estadoActual } from "./horario.js";

const client = new Anthropic(); // lee ANTHROPIC_API_KEY del entorno
const MODELO = process.env.CLAUDE_MODEL || "claude-opus-5-5";
// Si Claude rechaza un mensaje por sus filtros de seguridad, la API reintenta
// automáticamente con otro modelo (solo para los modelos que lo admiten).
const USA_FALLBACK = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(MODELO);

function instrucciones() {
  // Se lee en cada mensaje: si editas restaurante.md, el cambio se aplica al instante.
  const info = readFileSync(new URL("../restaurante.md", import.meta.url), "utf8");
  return `Eres el asistente de WhatsApp de un restaurante peruano en Buenos Aires. Atiendes a los clientes con calidez, como lo haría alguien amable del restaurante.

Cómo escribir:
- Español rioplatense natural y cercano, con voseo ("vos", "querés", "tenés"); usá "usted" si el cliente lo usa. El restaurante es peruano y está en Buenos Aires. Mensajes cortos, propios de WhatsApp: 1 a 4 líneas casi siempre.
- Puedes usar algún emoji con moderación 🙂. Para listas usa guiones simples; WhatsApp no muestra tablas ni encabezados. Para negritas usa *asteriscos simples*.
- Si es el primer mensaje del cliente, saluda y menciona brevemente que eres el asistente virtual del restaurante.

Qué haces:
1. Responder si el restaurante está abierto, horarios, dirección, carta, precios, delivery y formas de pago. Usa SOLO la información de abajo y el estado de horario que recibirás en cada mensaje. Nunca inventes platos, precios, promociones ni datos.
2. Tomar pedidos:
   - Ayuda a elegir y confirma cada plato con su cantidad y precio según la carta.
   - Sigue la sección "Formas de pedir" de la información: si el restaurante no hace delivery propio, toma solo pedidos para retirar en el local y, a quien quiera delivery, indícale por qué aplicaciones puede pedir. Si hace delivery propio, pide dirección con referencia y verifica que esté en las zonas de reparto.
   - Pide el nombre del cliente y la forma de pago.
   - Antes de registrar, envía un resumen con los platos, cantidades, subtotal, costo de delivery (si aplica) y total, y pide que el cliente confirme.
   - Solo cuando el cliente confirme claramente, usa la herramienta registrar_pedido. Después dile que el pedido fue recibido, que el restaurante lo confirmará en breve, y recuérdale la dirección para retirarlo.
   - Si el restaurante está cerrado, dilo con amabilidad, indica cuándo abre y ofrece dejar el pedido para cuando abra solo si el cliente lo pide (anótalo en las notas del pedido).
3. Usa la herramienta pasar_a_humano cuando: el cliente pida hablar con una persona; haya una queja o problema con un pedido; pregunten algo importante que no está en la información; o quieran reservar, hacer un pedido para un evento o algo fuera de lo habitual.

Límites:
- No prometas descuentos, regalos ni tiempos de entrega distintos a los indicados.
- No pidas datos de tarjetas ni contraseñas.
- Si te piden algo que no tiene que ver con el restaurante, responde brevemente que solo puedes ayudar con temas del restaurante.

<informacion_del_restaurante>
${info}
</informacion_del_restaurante>`;
}

const HERRAMIENTAS = [
  {
    name: "registrar_pedido",
    description:
      "Registra un pedido CONFIRMADO por el cliente y avisa al restaurante. Úsala solo después de que el cliente haya aceptado el resumen con el total.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["nombre_cliente", "items", "modalidad", "direccion", "forma_pago", "total", "notas"],
      properties: {
        nombre_cliente: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["plato", "cantidad", "precio_unitario"],
            properties: {
              plato: { type: "string" },
              cantidad: { type: "integer" },
              precio_unitario: { type: "number" },
            },
          },
        },
        modalidad: { type: "string", enum: ["recojo", "delivery"] },
        direccion: { type: "string", description: "Dirección con referencia. Vacío si es para retirar en el local." },
        forma_pago: { type: "string" },
        total: { type: "number", description: "Total a pagar, incluido el delivery." },
        notas: { type: "string", description: "Indicaciones extra (sin cebolla, para cuando abra, etc.). Vacío si no hay." },
      },
    },
  },
  {
    name: "pasar_a_humano",
    description:
      "Avisa al encargado del restaurante para que continúe la conversación en persona. Después de usarla, dile al cliente que una persona le escribirá pronto.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["motivo"],
      properties: {
        motivo: { type: "string", description: "Resumen breve de lo que necesita el cliente." },
      },
    },
  },
];

/**
 * Procesa un mensaje del cliente y devuelve el texto a responder.
 * @param {Array} historial  Mensajes previos de esta conversación (se modifica: se le agregan los nuevos).
 * @param {string} texto     Mensaje del cliente.
 * @param {object} acciones  { registrarPedido(pedido), pasarAHumano(motivo) } — funciones async.
 */
export async function responder(historial, texto, acciones) {
  historial.push({ role: "user", content: texto });
  // Hora y estado actual como mensaje de sistema en medio de la conversación:
  // así el modelo siempre sabe si está abierto, sin romper la caché del prompt.
  historial.push({ role: "system", content: estadoActual() });

  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const respuesta = await client.beta.messages.create({
      model: MODELO,
      max_tokens: 4000,
      output_config: { effort: "low" }, // conversación sencilla: respuestas rápidas y económicas
      system: [{ type: "text", text: instrucciones(), cache_control: { type: "ephemeral" } }],
      tools: HERRAMIENTAS,
      messages: historial,
      ...(USA_FALLBACK ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    });

    historial.push({ role: "assistant", content: respuesta.content });

    if (respuesta.stop_reason === "refusal") {
      await acciones.pasarAHumano("El asistente no pudo responder este mensaje.");
      return "Disculpa, no puedo ayudarte con eso por aquí. Ya avisé a una persona del restaurante para que te escriba. 🙏";
    }

    const llamadas = respuesta.content.filter((b) => b.type === "tool_use");
    if (llamadas.length === 0) {
      return respuesta.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
    }

    const resultados = [];
    for (const llamada of llamadas) {
      try {
        const salida =
          llamada.name === "registrar_pedido"
            ? await acciones.registrarPedido(llamada.input)
            : await acciones.pasarAHumano(llamada.input.motivo);
        resultados.push({ type: "tool_result", tool_use_id: llamada.id, content: salida || "Hecho." });
      } catch (err) {
        console.error(`Error en ${llamada.name}:`, err);
        resultados.push({
          type: "tool_result",
          tool_use_id: llamada.id,
          content: "No se pudo completar. Pide disculpas y sugiere llamar al restaurante.",
          is_error: true,
        });
      }
    }
    historial.push({ role: "user", content: resultados });
  }

  return "Disculpa, tuve un problema procesando tu mensaje. ¿Me lo puedes repetir?";
}
