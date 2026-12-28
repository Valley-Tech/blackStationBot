import { askAi } from './crmAdapter.js';
import { historialParaIA } from './memoria.js';
import { notaFechaHora } from './horaColombia.js';
import config from '../config/env.js';

/**
 * IA del chatbot — misma lógica que Mishabella (v2.12).
 *
 * El bot ya NO llama a Gemini con su propia clave ni lleva el contexto del
 * negocio "quemado" en este archivo. Toda la inteligencia vive en el CRM
 * (Chatbots → IA y conocimiento): instrucciones, preguntas frecuentes,
 * archivos (PDF del menú, listas de precios…), sitio web rastreado, proveedor
 * (Gemini o Claude) y el historial del chat. El CRM responde solo si la IA de
 * ESTE chatbot está activa y con conocimiento cargado; si no, devuelve null y
 * el bot contesta con su menú de siempre.
 *
 * Uso (misma firma que antes, más el teléfono del cliente):
 *   const texto = await geminiService(mensaje, to);
 *   response = texto ?? FALLBACK_MENU;
 *
 * Variables del bot: CRM_BASE_URL, CRM_API_KEY (ya las usa el adaptador).
 * GEMINI_API_KEY ya no hace falta en el bot.
 */

/** Texto cuando la IA no está disponible (apagada / sin conocimiento / CRM caído). */
export const AI_UNAVAILABLE = 'Estoy teniendo problemas técnicos en este momento. Elige una opción del menú o escribe *Asesor* y una persona te atiende.';

/**
 * @param {string} message  Texto del cliente.
 * @param {string} to       Número del cliente (wa_id). Sin él el CRM no puede
 *                          ubicar la conversación ni su historial.
 * @returns {Promise<string|null>} Respuesta lista para WhatsApp, o null.
 */
/**
 * v3.10: historial para la IA + al final una nota con la FECHA y HORA de Colombia y si estamos
 * abiertos o cerrados (la IA no sabe qué hora es: a las 11:52 p. m. decía "¡Sí, hay servicio!").
 * Va de último, justo antes del mensaje del cliente, para que la IA la tenga presente.
 * HORA_EN_IA=false la quita.
 */
export function historialConHora(to, text) {
  let history = historialParaIA(to, text) ?? [];
  if (config.HORA_EN_IA) history = [...history.slice(-36), { role: 'user', text: notaFechaHora() }, { role: 'model', text: 'Entendido.' }];
  // v3.16: cómo tomar el pedido por chat (va de último, junto al mensaje del cliente).
  if (config.PEDIDO_IA) history = [...history.slice(-38), { role: 'user', text: NOTA_PEDIDO }, { role: 'model', text: 'Entendido.' }];
  return history.length ? history : null;
}

/**
 * v3.16 · La IA tomaba el pedido en la conversación ("¡Excelente elección! Una Picada para 4 personas")
 * pero el pedido nunca llegaba a la cocina: el bot no sabía qué había pedido. Ahora la IA marca cada
 * producto elegido con [[AGREGAR: cantidad x nombre]]; el bot quita la marca del mensaje, anota el producto
 * en el pedido y sigue él con domicilio/recoger, pago y el envío a Loggro.
 */
export const NOTA_PEDIDO = [
  '[Nota del sistema, no es del cliente: cómo tomar pedidos por chat.',
  '1) Cuando el cliente elija un producto concreto para pedir (ya con su tamaño, sabor o variante), escribe al final de tu respuesta, en una línea aparte, la etiqueta [[AGREGAR: cantidad x nombre del producto como aparece en la carta]]. Una etiqueta por producto. Ejemplos: [[AGREGAR: 1 x Desgranado Sencillo]] · [[AGREGAR: 1 x Picada 4 Personas]] · [[AGREGAR: 2 x Coca Cola 400 ml]]. El cliente no ve la etiqueta: el sistema la quita y anota el producto en su pedido.',
  '2) Pon etiquetas solo para lo que el cliente pide en su ÚLTIMO mensaje. No las repitas para lo que ya está en su pedido.',
  '3) Si todavía no sabes cuál variante o tamaño quiere, pregúntaselo y no pongas etiqueta.',
  '4) Después de anotar un producto no preguntes por domicilio, dirección, pago ni nombre: el sistema se los pide. Nunca pidas la dirección: la pide el domiciliario.',
  '5) Nunca digas que el pedido quedó confirmado, enviado o en preparación: eso solo lo hace el sistema cuando el cliente confirma.',
  '6) Si el cliente pide QUITAR un producto de su pedido, escribe [[QUITAR: cantidad x nombre como aparece en su pedido]]. Si pide CANCELAR todo el pedido, escribe [[CANCELAR]]. Nunca digas que cancelaste, quitaste o cambiaste algo sin poner la etiqueta: el sistema es el que lo hace.',
  '7) No armes pizzas combinadas tú ni digas que combinaste sabores: pídele al cliente que escriba los sabores y el tamaño (Ej. "hawaiana y mexicana de 8 porciones") y el sistema la arma.]',
].join('\n');

const geminiService = async (message, to) => {
  const text = String(message ?? '').trim();
  if (!text) return null;
  if (!to) {
    console.warn('[ia] geminiService(mensaje, to): falta el número del cliente; el CRM no puede responder sin él');
    return null;
  }
  try {
    // v3.9: la IA recibe la memoria del turno (lo que se habló hoy, tarjetas y botones incluidos,
    // y los datos que el cliente ya dio). Sin memoria, el CRM usa su historial de siempre.
    return await askAi(to, text, { history: historialConHora(to, text) });
  } catch (error) {
    console.error('[ia] error pidiendo la respuesta al CRM:', error.message);
    return null;
  }
};

export default geminiService;
