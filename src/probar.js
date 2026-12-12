// Prueba el asistente desde la terminal, sin WhatsApp: npm run probar
import "dotenv/config";
import readline from "node:readline/promises";
import { responder } from "./asistente.js";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const historial = [];
console.log("Escribe como si fueras un cliente (Ctrl+C para salir).\n");

while (true) {
  const texto = await rl.question("Cliente: ");
  if (!texto.trim()) continue;
  const respuesta = await responder(historial, texto, {
    registrarPedido: async (p) => {
      console.log("\n[PEDIDO REGISTRADO]", JSON.stringify(p, null, 2), "\n");
      return "Pedido registrado y enviado al restaurante.";
    },
    pasarAHumano: async (motivo) => {
      console.log(`\n[AVISO AL ENCARGADO] ${motivo}\n`);
      return "Encargado avisado.";
    },
  });
  console.log(`\nBot: ${respuesta}\n`);
}
