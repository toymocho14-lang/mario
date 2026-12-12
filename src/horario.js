// Calcula si el restaurante está abierto ahora, según horario.json y la zona horaria.
import { readFileSync } from "node:fs";

const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const DIAS_BONITO = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function cargarHorario() {
  // Se lee cada vez, así los cambios en horario.json se aplican sin reiniciar.
  return JSON.parse(readFileSync(new URL("../horario.json", import.meta.url), "utf8"));
}

// Fecha y hora "de pared" en la zona del restaurante.
function ahoraEnZona(zona, fecha = new Date()) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zona,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(fecha)
      .map((p) => [p.type, p.value]),
  );
  const diaIdx = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(partes.weekday);
  return {
    fechaISO: `${partes.year}-${partes.month}-${partes.day}`,
    diaIdx,
    minutos: Number(partes.hour) * 60 + Number(partes.minute),
    hhmm: `${partes.hour}:${partes.minute}`,
  };
}

const aMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

// "24:00" se muestra como medianoche.
const bonita = (hhmm) => (hhmm === "24:00" ? "00:00 (medianoche)" : hhmm);

function turnosTexto(turnos) {
  if (!turnos || turnos.length === 0) return "cerrado";
  return turnos.map(([a, c]) => `${bonita(a)} a ${bonita(c)}`).join(" y ");
}

// Devuelve un texto corto para darle a Claude el contexto de "ahora".
export function estadoActual(zona = process.env.ZONA_HORARIA || "America/Argentina/Buenos_Aires", fecha = new Date()) {
  const h = cargarHorario();
  const ahora = ahoraEnZona(zona, fecha);
  const turnosHoy = h[DIAS[ahora.diaIdx]] || [];
  const feriado = (h.cerrado_fechas || []).includes(ahora.fechaISO);

  let estado;
  if (feriado) {
    estado = "CERRADO hoy (día especial sin atención)";
  } else if (turnosHoy.length === 0) {
    estado = "CERRADO hoy (este día de la semana no se atiende)";
  } else {
    const abierto = turnosHoy.find(([a, c]) => ahora.minutos >= aMin(a) && ahora.minutos < aMin(c));
    if (abierto) {
      estado = `ABIERTO ahora (cierra a las ${bonita(abierto[1])})`;
    } else {
      const proximoHoy = turnosHoy.find(([a]) => ahora.minutos < aMin(a));
      estado = proximoHoy
        ? `CERRADO en este momento (hoy abre a las ${bonita(proximoHoy[0])})`
        : "CERRADO en este momento (ya terminó la atención de hoy)";
    }
  }

  const semana = DIAS.map((d, i) => `- ${DIAS_BONITO[i]}: ${turnosTexto(h[d])}`).join("\n");
  const especiales = (h.cerrado_fechas || []).join(", ") || "ninguna";

  return [
    `Fecha y hora actual del restaurante: ${DIAS_BONITO[ahora.diaIdx]} ${ahora.fechaISO}, ${ahora.hhmm}.`,
    `Estado: ${estado}.`,
    `Horario semanal:\n${semana}`,
    `Fechas especiales cerrado: ${especiales}.`,
  ].join("\n");
}
