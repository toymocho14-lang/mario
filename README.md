# Asistente de WhatsApp — Anticuchería Mario 🇵🇪🇦🇷

Bot que responde a tus clientes en WhatsApp usando Claude:

- Dice si el restaurante **está abierto ahora**, el horario, dirección, carta y precios.
- **Toma pedidos**: ayuda a elegir, pide nombre y forma de pago (para retirar; el delivery va por Rappi y PedidosYa), muestra el total y pide confirmación.
- Cuando el cliente confirma, **te envía el pedido a tu WhatsApp** y lo guarda en `pedidos/pedidos.jsonl`.
- Si hay una queja, una reserva o algo que no sabe, **te avisa** y deja de responder a ese cliente durante 12 h para que lo atiendas tú.

## Lo que tienes que editar

| Archivo | Qué contiene |
|---|---|
| `restaurante.md` | Nombre, dirección, carta, precios, delivery, pagos y preguntas frecuentes. **La carta actual es de ejemplo.** |
| `horario.json` | Horario de cada día y fechas especiales en que cierras. |

Los cambios se aplican al siguiente mensaje, sin reiniciar nada. No hace falta "reentrenar".

## Puesta en marcha

### 1. Claves que necesitas
1. **Claude**: crea una API key en https://platform.claude.com (necesitas cargar saldo; se paga por uso).
2. **WhatsApp (Meta)**: en https://developers.facebook.com crea una app de tipo *Empresa*, agrega el producto **WhatsApp** y conecta tu cuenta de WhatsApp Business. Anota:
   - el **Phone number ID** (identificador del número),
   - un **token permanente** (créalo con un *usuario del sistema* en Meta Business Suite > Configuración del negocio; el token temporal dura 24 h),
   - la **clave secreta de la app** (Configuración > Básica).

> ⚠️ El número que conectes a la API **deja de funcionar en la app de WhatsApp Business del celular** (salvo que Meta te habilite la "coexistencia"). Muchos restaurantes usan un número nuevo para el bot.

### 2. Configurar
```bash
cp .env.example .env      # y rellena los valores
npm install
npm run probar            # chatea con el bot en la terminal, sin WhatsApp
```

### 3. Publicar el servidor
Meta necesita una dirección pública con HTTPS. Lo más sencillo es subir este repositorio a un servicio como Render o Railway, con el comando de inicio `npm start` y las variables de `.env` en su panel.

### 4. Conectar el webhook en Meta
En tu app de Meta > WhatsApp > Configuración > Webhook:
- **URL de devolución de llamada**: `https://TU-DOMINIO/webhook`
- **Token de verificación**: el mismo valor de `WHATSAPP_VERIFY_TOKEN`
- Suscríbete al campo **messages**.

## Cómo te llegan los pedidos

Te llegan como mensaje al número de `NUMERO_DUENO`. Por las reglas de WhatsApp, el bot solo puede escribirte si **tú le escribiste al número del bot en las últimas 24 h**. Mándale un "hola" cada día al abrir. Si no puede avisarte, el pedido queda igual en `pedidos/pedidos.jsonl` y en los registros del servidor.

Cuando el bot te pasa a un cliente, deja de responderle 12 h. Para que vuelva a atenderlo antes, escríbele al bot desde tu número:
```
bot 5491123456789
```

## Notas
- Las conversaciones se guardan en memoria: si el servidor se reinicia, el bot olvida las charlas en curso. Los pedidos ya registrados no se pierden.
- Por ahora solo lee texto. A los audios y fotos responde pidiendo que escriban.
- El modelo por defecto es `claude-opus-5-5`. Puedes cambiarlo con `CLAUDE_MODEL` en `.env`.
