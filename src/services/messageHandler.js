import whatsappService from './whatsappService.js';
import appendToSheet from './googleSheetsService.js';
import geminiService, { AI_UNAVAILABLE } from './geminiService.js';
import { createWompiPaymentLink, getWompiTransactionStatus } from './wompiService.js';
import { enviarPedidoALoggro } from './loggroService.js';
import { saveUserDataByNumber } from './googleSheetsService.js';
import { logAxiosError } from './printDetailError.js';
import { reportarFalla } from './reportarFallas.js';
import { marcarAusencia } from './escribiendo.js';
import { esDomicilio, valorDomicilio, entregaTexto, variablesReserva, horaReserva, fechaReserva } from './datosFlow.js';
import { downloadImageFromMeta } from './httpRequest/sendToWhatsApp.js';
import { uploadToPublicStorage } from './awsS3Service.js';
import { sesion, tokenFlow, nuevoPedido, obtenerSesion } from './sesiones.js';
import { separarSaludo, esCortesia, esCancelar, esCancelarPedido, esPreguntaGeneral, turnoActual, dentroDeHorario, esPeticionDeProducto } from './conversacion.js';
import { buscarPlatos, enviarTarjetas, hablaDePlatos, textoSinFoto, pideVerFotos, quiereVerFotos, mostrarTarjetasPendientes, pideVerOpciones, soloPideVer, preguntarQueVer } from './busquedaPlatos.js';
import { leerPedidoPizza, hablaDePizza, quiereCombinar, quiereUnSolo, saboresEnTexto, armarItem, validar, textoResumen, precioCombinada, maxSabores, repartoDe, ordenarPorPorciones, recomendaciones, tarjetaPizza, pizzaSencillaItem, bordeItem, precioBorde, BORDES, esPizza, PIZZA_POR_ID, SABORES, TAMANOS, REPARTOS, cop, bordeDeId, tamanoDePizza } from './pizzasCombinadas.js';
import { product_names, CATALOGOS, areaPorId, grupoPorId, precios, nombrePorId } from '../data/catalogo.js';
import config from '../config/env.js';
import negocio from '../config/negocio.js';
import { memoria, datosDe, recordar, olvidar, usarNombres, turnoDeMemoria } from './memoria.js';
import { datosEnTexto, telefonoLocal, PAGOS, nombreLimpio, celularEnTexto } from './datosCliente.js';
import { tamanoEnTexto } from './pizzasCombinadas.js';
import { pideCarta, pideMenu, pideWeb, cartasPdfPedidas, temaDelMenu, temaPizza, temaParrilla } from './menuYCartas.js';
import { esPreguntaDeServicio, respuestaServicio } from './horaColombia.js';
import { fotoEnCatalogo, opcionesDe } from './fotosCatalogo.js';
import { observacionesEnTexto, sinObservaciones, productosEnTexto, resolverPedazo, esCompra, eleccionEnTexto, fraseEleccion, tieneConector, respuestaDuplicado, esConfirmacion, esperarConfirmacion, elegirOpcion, etiquetasPedido } from './pedidoTexto.js';

// v3.9: la memoria muestra los productos por su nombre ("[Bot mostró el producto: Pizza Hawaiana (8 porciones)]").
usarNombres((id) => nombrePorId[id] ?? id);
const TEXTO_PAGO = { Efectivo: 'en efectivo', Transferencia: 'por transferencia', 'Codigo QR': 'con código QR', PSE: 'con PSE' };

/**
 * BlackStationBot · La Estación Parrilla Bar (+ Black's Pizza y Heladería Yellow).
 *
 * Misma lógica de SamuelitoBot: bienvenida → Pedir / Reservar, catálogos
 * multiproducto, pedido desde el carrito de WhatsApp → Flow de datos de envío →
 * Efectivo / PSE (Wompi) / Transferencia (comprobante) → aviso a los números
 * oficiales, Google Sheets y comanda en Loggro; Flow de reserva; encuesta; IA del
 * CRM para preguntas; fuera de horario solo reservas y preguntas.
 *
 * Diferencias:
 *  · 3 cartas (Parrilla, Pizzería, Heladería) → "Pedir" muestra un menú de cartas
 *    y cada opción manda su catálogo multiproducto (máx. 30 productos cada uno).
 *  · Pizzas: primero se elige el tamaño (4, 6, 8 o 12 porciones) y llega el
 *    catálogo de ese tamaño con todos los sabores y los bordes.
 *  · Estado por cliente (sesiones.js) en vez de variables globales.
 */

// Plantillas (las mismas de SamuelitoBot; créalas en la WABA de La Estación).
const PLANTILLA_PEDIDO = 'nuevo_pedido';
const PLANTILLA_COMPROBANTE = 'comprobante_pago';

function isWithinBusinessHours() {
  // Hora de Colombia; soporta horarios que pasan la medianoche (16:00 → 00:00). Ver conversacion.js.
  return dentroDeHorario();
}


// Botones del paso "confirmar pedido" (máx. 20 caracteres por botón).
const BOTONES_CONFIRMAR = [
  { type: 'reply', reply: { id: 'ped_ok', title: 'Confirmar pedido ✅' } },
  { type: 'reply', reply: { id: 'ped_mas', title: 'Agregar más ➕' } },
  { type: 'reply', reply: { id: 'ped_cambiar', title: 'Cambiar pedido ✏️' } },
];

// v3.11: "¿Es para domicilio o para recoger?" y "¿Alguna observación para la cocina?" (máx. 3 botones, 20 caracteres).
const BOTONES_ENTREGA = [
  { type: 'reply', reply: { id: 'ent_dom', title: 'Domicilio 🛵' } },
  { type: 'reply', reply: { id: 'ent_rec', title: 'Recoger 🏠' } },
  // { type: 'reply', reply: { id: 'ped_mas', title: 'Agregar más ➕' } },
];
// v3.14: solo "Sin observaciones" (el "Agregar más" distraía de lo importante: las indicaciones del pedido).
const BOTONES_OBS = [
  { type: 'reply', reply: { id: 'obs_no', title: 'Sin observaciones ✅' } },
];

// v3.12: pedido sin el formulario (cliente que no abre el Flow): datos que faltan y "Enviar así".
const BOTONES_PAGO = [
  { type: 'reply', reply: { id: 'pg_ef', title: 'Efectivo 💵' } },
  { type: 'reply', reply: { id: 'pg_tr', title: 'Transferencia 🏦' } },
  { type: 'reply', reply: { id: 'pg_qr', title: 'Código QR 📱' } },
];
const PAGO_POR_BOTON = { pg_ef: 'Efectivo', pg_tr: 'Transferencia', pg_qr: 'Codigo QR' };
const BOTONES_SIN_FLOW = [
  { type: 'reply', reply: { id: 'sf_ok', title: 'Enviar así ✅' } },
  { type: 'reply', reply: { id: 'sf_form', title: 'Llenar formulario 📝' } },
];
// Envío automático programado tras el último recordatorio (uno por cliente).
const autoEnvios = new Map();

// Recordatorios del pedido pendiente (un temporizador por cliente).
const temporizadores = new Map();

/** Texto sin tildes y en minúsculas, para comparar palabras. */
const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

const transactionToPhoneMap = {}; // id del link de pago Wompi → número del cliente
const paymentRowMap = {};         // número → fecha y hora de la fila del pedido en Sheets
const userOrderDataMap = {};      // número → datos del pedido (para avisos y comprobante)

// Cartas por palabra clave ("quiero una pizza", "tienen micheladas"…).
const PALABRAS_CARTA = [
  [/\bpizzas?\b/, 'pizzas'],
  [/\b(panzerott?is?|lasan(a|as)|lasagnas?)\b/, 'pizzeria_otros'],
  [/\b(malteadas?|frapp?es?|smoothies?)\b/, 'heladeria_malteadas'],
  [/\b(jugos?|limonadas?|micheladas?)\b/, 'heladeria_jugos'],
  [/\b(helados?|heladeria|waffles?|brownie|banana split|pina loca|ensalada de frutas|postres?)\b/, 'heladeria_helados'],
  [/\b(salchipapas?|choripapa|pollipapa|salchiplatano|hamburguesas?|burgers?|perros?|hot ?dogs?|choriperro)\b/, 'parrilla_rapidas'],
  [/\b(patacon(es)?|desgranados?|sandwich(es)?|maria casquitos?|casquitos?)\b/, 'parrilla_patacones'],
  [/\b(asados?|carne asada|pechugas?|picadas?|alitas|costillas?|chicharron|chuletas?|punta gorda|lomo de cerdo|chorizos?)\b/, 'parrilla_asados'],
  [/\b(gaseosas?|cervezas?|coca ?cola|postobon|aguas?|pony|soda|bebidas?)\b/, 'bebidas'],
];

class MessageHandler {

  constructor() {
    this.appointmentState = {};
    this.assistandState = {};
  }

  async handleIncomingMessage(message, senderInfo, screen, datosReserva, datosPedido, pedidoStr) {
    try {
      const from = message.from;
      this.tocarSeguimiento(from);
      // v3.16: el nombre del perfil de WhatsApp sirve para el pedido por chat (no se le vuelve a preguntar).
      const perfil = nombreLimpio(senderInfo?.profile?.name);
      if (perfil && datosDe(from).nombrePerfil !== perfil) recordar(from, { nombrePerfil: perfil });
      // Botones del pedido (confirmar, agregar, adicional…) y respuestas de Flows: a cualquier hora,
      // para no dejar a medias un pedido que empezó antes del cierre.
      const boton = message?.interactive?.button_reply?.id ?? message?.interactive?.list_reply?.id;
      if (!isWithinBusinessHours() && message?.type === 'interactive') {
        if (message.interactive.type === 'nfm_reply') {
          await this.respFlow(from, screen, datosReserva, datosPedido, pedidoStr);
          await whatsappService.markAsRead(message.id);
          return;
        }
        if (/^(ped_|cart_|ad_|pz[a-z]?[_:]|ent_|obs_|pg_|sf_|dup_|bd_)/.test(boton ?? '')) return this.handleMenuOption(from, boton);
      }
      if (isWithinBusinessHours() || message?.from === "573161763710") {
        if (message?.type === 'text') {
          // v3.5: saludo una vez por turno, cortesías, búsqueda de platos con IA y seguimiento del pedido.
          await this.atenderTexto(from, message, senderInfo);

        } else if (message?.type === 'interactive') {
          if (message?.interactive.type === 'nfm_reply') {
            await this.respFlow(from, screen, datosReserva, datosPedido, pedidoStr);
            await whatsappService.markAsRead(message.id);
          }
          else {
            // Botones (button_reply) y listas (list_reply: menú de cartas, tamaños de pizza).
            const option = message?.interactive?.button_reply?.id ?? message?.interactive?.list_reply?.id;
            await this.handleMenuOption(from, option);
            await whatsappService.markAsRead(message.id);
          }
        } else if (message?.type === 'image' && sesion(from).esperandoComprobante) {
          await this.recibirComprobante(message);
        }
      } else {
        // v3.15: fuera del horario la respuesta es el mensaje de ausencia: "escribiendo…" máx. 3 s.
        marcarAusencia(from);
        // v3.10: fuera de horario también: "¿hay servicio?" con la hora real, y "menú" / "carta".
        if (message?.type === 'text') {
          const texto = String(message.text?.body ?? '').trim();
          const resto = separarSaludo(texto).resto || texto;
          if (esPreguntaDeServicio(resto)) {
            sesion(from).avisoCerradoAt = Date.now();
            await whatsappService.sendMessage(from, respuestaServicio(), message.id);
            await whatsappService.markAsRead(message.id);
            return;
          }
          if (await this.atenderMenuOCarta(from, resto)) { await whatsappService.markAsRead(message.id); return; }
        }
        // Pedido de las últimas 3 h ("¿se demora?" después del cierre): lo atiende la IA, no el aviso de horario.
        const pedido = obtenerSesion(from)?.pedido;
        if (message?.type === 'text' && pedido?.enviadoAt && Date.now() - pedido.enviadoAt < 3 * 3600 * 1000) {
          // v3.9: "¿y el valor?", "dame el QR" sobre ese pedido → respuesta directa; lo demás, la IA (con memoria).
          const anotados = datosEnTexto(message.text.body);
          if (Object.keys(anotados).length) recordar(from, anotados);
          if (await this.responderSobrePedido(from, message.text.body, anotados)) { await whatsappService.markAsRead(message.id); return; }
          await this.handleAssistandFlow(from, message.text.body, { botones: false });
          await whatsappService.markAsRead(message.id);
          return;
        }
        const incomingMessage = message?.type === 'text' ? message.text.body.toLowerCase().trim() : '';
        if (message?.type === 'text' && this.isQuestion(incomingMessage)) {
          this.assistandState[from] = { step: 'question' };
          await this.handleAssistand(from, incomingMessage);
        } else if (message?.type === 'text' && incomingMessage === 'ayuda') {
          await this.helpMenu(from);
        } else if (message?.type === 'text' && incomingMessage === 'carta') {
          await this.sendMedia(from);
        } else if (message?.type === 'text' && (incomingMessage.includes('menu') || incomingMessage.includes('menú'))) {
          await this.catalogo(from);
        } else if (message?.type === 'text' && (incomingMessage === 'ubicacion' || incomingMessage === 'ubicación')) {
          await this.sendLocation(from);
        } else if (message?.type === 'text' && incomingMessage === 'asesor') {
          await this.sendContact(from);
        } 
        // else if (message?.type === 'text' && this.isReservation(incomingMessage)) {
        //   await this.handleMenuOption(from, 'option_2');
        // }
        else if (message?.type === 'interactive' && message?.interactive.type === 'nfm_reply' && screen === "RESUMEN") {
          await this.respFlow(from, screen, datosReserva, datosPedido, pedidoStr);
          await whatsappService.markAsRead(message.id);
        } else if (message?.type === 'image' && sesion(from).esperandoComprobante) {
          await this.recibirComprobante(message);
        } else {
          const s = sesion(from);
          if (s.avisoCerradoAt && Date.now() - s.avisoCerradoAt < 2 * 3600 * 1000) {
            // Ya le dijimos que estamos cerrados: respuesta corta en vez de repetir todo.
            await whatsappService.sendMessage(from, `🌙 Ahora estamos cerrados. Te atendemos ${negocio.horarioTexto()} 😊`);
            return;
          }
          s.avisoCerradoAt = Date.now();
          const name = this.firstName(senderInfo);
          const msg = `¡Hola ${name}! 😊\nNuestro horario de atención es ${negocio.horarioTexto()}\nSi necesitas *Reservar* puedes hacerlo en el *botón de Reservas* o si prefieres hablar con la IA🤖 haz tu pregunta con el signo ❓\n\n ¡Gracias por escribirnos! 😊`;
          await this.menuReserva(from);
          await whatsappService.sendMessage(from, msg, message.id);
          return;
        }
      }
    } catch (error) {
      logAxiosError('Error', error);
      throw error;
    }
  }

  /**
   * Saludo por PALABRAS (no por pedazos de texto): en SamuelitoBot "hi" estaba
   * dentro de "chicharrón" y "hl" en otras palabras, y el bot saludaba en vez de
   * atender el pedido.
   */
  isGreeting(message) {
    const t = normalizar(message);
    return /^(hola|holi|ola|hello|hi|hl|buenas|buen dia|buenos dias|buenas tardes|buenas noches|saludos|que mas|como estas|gracias|muchas gracias)\b/.test(t)
      || /\b(hola|buenas tardes|buenas noches|buenos dias)\b/.test(t) && t.split(/\s+/).length <= 4;
  }

  async getDay() {
    // Día de la semana
    const now = new Date();
    const dias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    return dias[now.getDay()];
  }

  isOrder(message) {
    const lower = message.toLowerCase();
    return (
      lower.includes('pedir') ||
      lower.includes('pedido') ||
      lower.includes('orden') ||
      lower.includes('comprar') ||
      lower.includes('domicilio')
    );
  }

  isReservation(message) {
    const lower = message.toLowerCase();
    return (
      lower.includes('reservar') ||
      lower.includes('reserva') ||
      lower.includes('reservacion') ||
      lower.includes('reservación')
    );
  }

  isQuestion(message) {
    const lower = message.toLowerCase();
    return (
      lower.includes('que') ||
      lower.includes('qué') ||
      lower.includes('quien') ||
      lower.includes('quién') ||
      lower.includes('cual') ||
      lower.includes('cuál') ||
      lower.includes('cuando') ||
      lower.includes('cuándo') ||
      lower.includes('porque') ||
      lower.includes('por que') ||
      lower.includes('porqué') ||
      lower.includes('por qué') ||
      lower.includes('para que') ||
      lower.includes('para qué') ||
      lower.includes('donde') ||
      lower.includes('dónde') ||
      lower.includes('como') ||
      lower.includes('cómo') ||
      lower.includes('cuanto') ||
      lower.includes('cuánto') ||
      lower.includes('pregunta') ||
      lower.includes('¿') ||
      lower.includes('?')
    );
  }

  /** Carta que corresponde a lo que escribió el cliente (o null). */
  cartaPorTexto(message) {
    const t = normalizar(message);
    for (const [re, key] of PALABRAS_CARTA) if (re.test(t)) return key;
    return null;
  }

  getSenderName(senderInfo) {
    return senderInfo?.profile?.name || senderInfo?.profile?.username || "Cliente";
  }

  firstName(senderInfo) {
    return this.getSenderName(senderInfo).replace(/^[~@]+/, '').match(/^([\p{L}\p{N}_]+)/u)?.[1] || '';
  }

  async sendWelcomeMessage(to, messageId, senderInfo) {
    try {
      const name = this.firstName(senderInfo);
      const welcomeMessage = `¡Hola 👋 ${name}!\nSoy tu nuevo asistente virtual de ${negocio.bienvenida}\n\n¿En qué te puedo ayudar? 😊`;
      await whatsappService.sendMessage(to, welcomeMessage, messageId);
    } catch (error) {
      logAxiosError('sendWelcomeMessage', error);
    }
  }

  async sendWelcomeMenu(to) {
    const menuMessage = "Elige una Opción";
    const buttons = [
      {
        type: 'reply', reply: { id: 'option_1', title: 'Pedir 🛒' }
      },
      // {
      //   type: 'reply', reply: { id: 'option_2', title: 'Reservar 📋' }
      // },
    ];

    await whatsappService.sendInteractiveButtons(to, menuMessage, buttons);
  }

  async menuOpcionalHiring(to) {
    const menuMessage = "¿Nos ayudarías respondiendo una pequeña encuesta📝?";
    const buttons = [
      {
        type: 'reply', reply: { id: 'opt1', title: 'Si, continuar ✅' }
      },
      {
        type: 'reply', reply: { id: 'option_5', title: 'No, terminar ✖' }
      }
    ];

    await whatsappService.sendInteractiveButtons(to, menuMessage, buttons);
  }

  async botonSi(to) {
    const menuMessage = "¿Deseas bebida🍹🍺 o postre? 🍨🧇";
    const buttons = [
      {
        type: 'reply', reply: { id: 'si', title: 'Sí ✅' }
      }
    ];

    await whatsappService.sendInteractiveButtons(to, menuMessage, buttons);
  }

  async menuPedido(to, textos = {}) {
    const action = {
      name: "flow",
      parameters: {
        "flow_message_version": "3",
        "flow_id": config.FLOW_ID_PEDIDO,
        "flow_token": tokenFlow('pedido', to),
        "flow_cta": "Pedido"
      },
    }
    // v3.9: el Flow se abre con lo que el cliente ya dijo (pago, recoger/domicilio, nombre, teléfono).
    if (config.FLOW_PRECARGA) {
      action.parameters.flow_action = 'navigate';
      action.parameters.flow_action_payload = { screen: 'DETAILS', data: { init_values: this.valoresFlowPedido(to) } };
    }
    if (!config.FLOW_ID_PEDIDO) console.error('[flows] FLOW_ID_PEDIDO vacío: configura el Flow de pedido en Railway.');
    return await whatsappService.sendFlow(to, action, textos);
  }

  /**
   * v3.9: valores iniciales del Flow de pedido (las claves son los "name" de los campos del Flow).
   * Solo van los que se conocen; el cliente los puede cambiar en el formulario.
   */
  valoresFlowPedido(to) {
    const d = datosDe(to);
    const v = {};
    if (d.nombre || d.nombrePerfil) v.name = d.nombre || d.nombrePerfil;
    const tel = this.celularDe(to);
    if (/^3\d{9}$/.test(tel)) v.phone = tel;
    if (['restaurante', 'domicilio'].includes(d.entrega)) v.paradonde = d.entrega;
    if (PAGOS.includes(d.pago)) v.pago = d.pago;
    // v3.11: las observaciones para la cocina ("Sin salsa de maíz · Poca lechuga") van en Recomendaciones,
    // junto con la dirección si la escribió en el chat.
    const rec = [this.observaciones(to).join(' · '), d.direccion && d.entrega !== 'restaurante' ? `Dirección: ${d.direccion}` : ''].filter(Boolean).join(' · ');
    if (rec) v.recomendacion = rec.slice(0, 300);
    return v;
  }

  async menuReserva(to) {
    const action = {
      name: "flow",
      parameters: {
        "flow_message_version": "3",
        "flow_id": config.FLOW_ID_RESERVA,
        "flow_token": tokenFlow('reserva', to),
        "flow_cta": "Reserva"
      },
    }
    if (!config.FLOW_ID_RESERVA) console.error('[flows] FLOW_ID_RESERVA vacío: configura el Flow de reserva en Railway.');
    return await whatsappService.sendFlowReserva(to, action);
  }

  async getDia() {
    return this.getDay();
  }

  // ---------------------------------------------------------------------------
  //  Cartas y catálogos multiproducto
  // ---------------------------------------------------------------------------

  /** "Pedir": menú con las cartas de los tres negocios (lista de WhatsApp, máx. 10 filas). */
  async menuCartas(to, { soloBebidasYPostres = false } = {}) {
    const comida = [
      {
        title: 'La Estación Parrilla',
        rows: [
          { id: 'cat:parrilla_asados', title: 'Asados y Picadas 🔥'},
          { id: 'cat:parrilla_rapidas', title: 'Salchipapas y Burgers'},
          { id: 'cat:parrilla_patacones', title: 'Patacones y Sándwiches'},
        ],
      },
      {
        title: "Black's Pizza",
        rows: [
          { id: 'cat:pizzas', title: 'Pizzas 🍕'},
          { id: 'cat:pizzeria_otros', title: 'Panzerottis y Lasañas'},
        ],
      },
    ];
    const postresYBebidas = [
      {
        title: 'Heladería Yellow',
        rows: [
          { id: 'cat:heladeria_helados', title: 'Helados y Postres 🍨' },
          { id: 'cat:heladeria_malteadas', title: 'Malteadas y Frappés' },
          { id: 'cat:heladeria_jugos', title: 'Jugos y Micheladas 🍹' },
        ],
      },
      {
        title: 'Bebidas',
        rows: [
          { id: 'cat:bebidas', title: 'Gaseosas y Cervezas 🍺'},
        ],
      },
    ];
    await whatsappService.sendListMessage(to, {
      header: soloBebidasYPostres ? 'Bebidas y postres' : '¿Qué se te antoja hoy? 😋',
      body: soloBebidasYPostres
        ? 'Elige qué quieres agregar a tu pedido 👇'
        : 'Aquí👇 puedes ver nuestros menús',
      footer: negocio.marcas,
      button: 'Ver cartas',
      sections: soloBebidasYPostres ? postresYBebidas : [...comida, ...postresYBebidas],
    });
  }

  /** Pizzas: primero el tamaño (cada tamaño tiene su precio). */
  async menuPizzas(to) {
    await whatsappService.sendListMessage(to, {
      header: "Black's Pizza 🍕",
      body: '¿De qué tamaño quieres tu pizza?',
      footer: 'Todos los sabores en cada tamaño',
      button: 'Elegir tamaño',
      sections: [{
        title: 'Tamaños',
        rows: [
          { id: 'cat:pizzas_4', title: '4 porciones', description: 'Personal · desde $16.000' },
          { id: 'cat:pizzas_6', title: '6 porciones', description: 'Mediana · desde $23.000' },
          { id: 'cat:pizzas_8', title: '8 porciones', description: 'Grande · desde $36.000' },
          { id: 'cat:pizzas_12', title: '12 porciones', description: 'Familiar · desde $54.000' },
        ],
      }],
    });
  }

  /** Catálogo multiproducto (product_list) armado con los nombres de product_names. */
  async menuCarta(to, key, { header } = {}) {
    const carta = CATALOGOS[key];
    if (!carta) return false;
    if (!config.CATALOG_ID) {
      console.error('[catalogo] CATALOG_ID vacío: configura el ID del catálogo de Meta en Railway.');
      await whatsappService.sendMessage(to, 'Nuestro catálogo se está actualizando 🙈. Escribe *carta* para recibir el menú en PDF o *asesor* para pedir con una persona.');
      return false;
    }
    // Con variantes en Meta (VARIANTES_META=true) va un solo producto por grupo
    // (p. ej. una "Pizza Hawaiana"): el tamaño o el sabor se elige dentro del producto.
    // Representante de cada grupo: la variante más económica (WhatsApp muestra su precio en la lista).
    const unoPorGrupo = (nombres) => {
      if (!config.VARIANTES_META) return nombres;
      const elegido = new Map(); // grupo → nombre
      for (const n of nombres) {
        const g = grupoPorId[product_names[n]];
        if (g && (!elegido.has(g) || (precios[n] ?? 0) < (precios[elegido.get(g)] ?? 0))) elegido.set(g, n);
      }
      const usados = new Set();
      return nombres.flatMap((n) => {
        const g = grupoPorId[product_names[n]];
        if (!g) return [n];
        if (usados.has(g)) return [];
        usados.add(g);
        return [elegido.get(g)];
      });
    };
    const sections = carta.sections
      .map((s) => ({
        title: s.title,
        product_items: unoPorGrupo(s.productos)
          .map((nombre) => product_names[nombre])
          .filter(Boolean)
          .map((id) => ({ product_retailer_id: id })),
      }))
      .filter((s) => s.product_items.length);
    const tieneVariantes = sections.some((s) => s.product_items.some((p) => grupoPorId[p.product_retailer_id]));
    const template = {
      type: "product_list",
      header: {
        type: "text",
        text: header ?? carta.header
      },
      body: {
        text: config.VARIANTES_META && tieneVariantes
          ? "Agrega lo que quieras al carrito 🛒 y envía tu pedido."
          : ""
      },
      footer: {
        text: carta.marca
      },
      action: {
        catalog_id: config.CATALOG_ID,
        sections,
      }
    };
    await whatsappService.sendMenu(to, template);
    return true;
  }

  async encuesta(to) {
    const action = {
      name: "flow",
      parameters: {
        "flow_message_version": "3",
        "flow_id": config.FLOW_ID_ENCUESTA,
        "flow_token": tokenFlow('encuesta', to),
        "flow_cta": "Encuesta"
      },
    }
    if (!config.FLOW_ID_ENCUESTA) console.error('[flows] FLOW_ID_ENCUESTA vacío: configura el Flow de encuesta en Railway.');
    return await whatsappService.sendFlowEncuesta(to, action);
  }

  /** "menu": plantilla con botón de catálogo si existe; si no (o si Meta la rechaza), el menú de cartas. */
  async catalogo(to) {
    if (!config.CATALOG_TEMPLATE) return this.menuCartas(to);
    const template = {
      name: config.CATALOG_TEMPLATE,
      language: {
        code: config.CATALOG_TEMPLATE_LANG },
      components: [
        {
          type: "button",
          sub_type: "CATALOG",
          index: 0
        }
      ]
    };
    const enviado = await whatsappService.sendCatalogo(to, template);
    if (!enviado) return this.menuCartas(to); // v3.10: plantilla rechazada → lista de cartas
    return enviado;
  }

  /**
   * v3.10 · "menú" y "carta" (ver services/menuYCartas.js). Devuelve true si lo atendió.
   *   carta → PDF de la carta que nombró (o las 3); sin PDF configurado → lo de antes.
   *   menú de un tema → pizzas: carta de pizzas; un plato ("hamburguesas"): carrusel solo de ese
   *     plato (si alguno no tiene foto, la lista de productos de su carta); una carta ("bebidas").
   *   menú sin tema → catálogo de WhatsApp (CATALOG_TEMPLATE) → lista de cartas.
   *   "en la página web", "menú digital", "el link" → enlace MENU_WEB_URL.
   */
  async atenderMenuOCarta(from, t) {
    const carta = pideCarta(t);
    if (!carta && !pideMenu(t)) return false;
    const s = sesion(from);
    const tema = temaDelMenu(t);
    const dePizzas = carta ? cartasPdfPedidas(t).join() === 'pizzeria' : temaPizza(tema);
    // La pizza que estaba armando: si pide las pizzas queda en espera; si pide otra cosa, se suelta.
    if (!dePizzas) { if (s.combo?.origen !== 'carrito') s.combo = null; s.pizza1 = null; }
    const avisoCombo = async () => {
      if (dePizzas && s.combo) await whatsappService.sendMessage(from, 'Cuando elijas, escríbeme los sabores para tu pizza combinada 🍕 (o *cancelar* si la prefieres de un solo sabor).');
    };
    const cartaPizzas = async () => { await this.mostrarCartaPizzas(from, { tamano: tamanoEnTexto(t), conBebidas: !s.combo && !s.pizza1 }); await avisoCombo(); return true; };

    if (pideWeb(t) && config.MENU_WEB_URL) {
      await whatsappService.sendMessage(from, `Aquí tienes nuestro menú en la página web 👇\n${config.MENU_WEB_URL}`);
      return true;
    }
    if (carta) {
      if (await this.enviarCartasPdf(from, cartasPdfPedidas(t))) { await avisoCombo(); return true; }
      if (dePizzas) return cartaPizzas();          // sin el PDF de la pizzería: la carta de pizzas del catálogo
      await this.menuPrincipal(from); // v3.14: la lista completa una vez por turno
      return true;
    }
    // "menú …"
    if (dePizzas) return cartaPizzas();
    if (tema && hablaDePlatos(tema)) {
      const { tarjetas } = await buscarPlatos(from, tema);
      const conFoto = tarjetas.length > 0 && tarjetas.every((x) => fotoEnCatalogo(x.id));
      if (conFoto && tarjetas.length <= 10) { await enviarTarjetas(from, tarjetas, tema, { forzar: true }); return true; } // pidió el menú: se muestra
    }
    const key = tema ? this.cartaPorTexto(tema) : null;
    if (key) { await this.handleMenuOption(from, `cat:${key}`); return true; }
    if (temaParrilla(tema)) { await this.menuPrincipal(from); return true; } // v3.14: una vez por turno
    await this.catalogo(from);
    return true;
  }

  /** v3.10: cartas en PDF por id ('parrilla' | 'pizzeria' | 'heladeria'; [] = todas). false si no hay URL. */
  async enviarCartasPdf(to, ids = []) {
    const cartas = negocio.cartas.filter((c) => c.url && (!ids.length || ids.includes(c.id)));
    if (!cartas.length) return false;
    await whatsappService.sendMessage(to, cartas.length > 1 ? 'Espera que carguen las cartas... 📄' : 'Espera que cargue la carta... 📄');
    for (const c of cartas) await whatsappService.sendMediaMessage(to, 'document', c.url, c.caption, c.filename);
    return true;
  }

  async handleMenuOption(to, option) {
    let response;
    // v3.7: botones y listas de pizzas combinadas (pz_*, pzc_*).
    if (typeof option === 'string' && /^pz[a-z]?[_:]/.test(option) && await this.botonPizza(to, option)) return; // v3.18: + pzj_ (juntar), pzm (varias)
    // v3.5: confirmar / agregar / cambiar el pedido y adicionales.
    switch (option) {
      case 'ped_ok': return this.confirmarPedido(to);
      case 'ped_mas': return this.prepararCarrito(to, 'agregar');
      case 'ped_cambiar': return this.prepararCarrito(to, 'reemplazar');
      case 'ped_seguir': { // v3.14: "Seguir con mi pedido" (desde "¿Qué más quieres agregar?")
        const s = sesion(to);
        if (!this.pedidoPendiente(to)) return whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊');
        s.modoCarrito = null;
        if (s.pedido) s.pedido.ultimoRecordatorioAt = 0;
        return s.pedido?.estado === 'confirmar' ? this.pedirConfirmacion(to) : this.recordarPedido(to);
      }
      case 'cart_sumar': return this.usarCarritoNuevo(to, 'agregar');
      case 'cart_reemplazar': return this.usarCarritoNuevo(to, 'reemplazar');
      case 'ad_si': return this.procesarAdicional(to);
      case 'ad_no': return this.usarCarritoNuevo(to, 'nuevo');
      // v3.11: entrega y observaciones antes del resumen con el total.
      case 'ent_dom': case 'ent_rec':
        if (!this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
        recordar(to, { entrega: option === 'ent_dom' ? 'domicilio' : 'restaurante' });
        if (sesion(to).pedido?.estado === 'datos') return this.completarSinFlow(to); // v3.12
        return this.pedirConfirmacion(to);
      // v3.12: datos del pedido por el chat (sin el formulario).
      case 'pg_ef': case 'pg_tr': case 'pg_qr':
        if (!this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
        recordar(to, { pago: PAGO_POR_BOTON[option] });
        if (sesion(to).pedido?.estado === 'datos') return this.completarSinFlow(to);
        return this.recordarPedido(to);
      case 'sf_ok':
        if (!this.pedidoPendiente(to) || sesion(to).pedido?.estado !== 'datos') { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
        return this.completarSinFlow(to);
      case 'sf_form':
        if (!this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
        await this.menuPedido(to);
        if (autoEnvios.has(to)) this.programarEnvioAuto(to); // le damos otro rato para llenarlo
        return;
      // v3.13: "¿Es la misma o quieres otra más?" y bordes.
      case 'dup_misma': return this.resolverDuplicado(to, 'misma');
      case 'dup_otra': return this.resolverDuplicado(to, 'otra');
      case 'dup_total': return this.resolverDuplicado(to, 'total');
      case 'bd_si': return this.bordePropuestaSi(to);
      case 'bd_no': return this.bordeNo(to);
      case 'bd_ver': return this.mostrarCartaPizzas(to, { tamano: sesion(to).bordePendiente?.tamano ?? null, conBebidas: false });
      case 'obs_no':
        if (!this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
        recordar(to, { obsListas: true });
        return this.pedirConfirmacion(to);
      default: break;
    }
    if (typeof option === 'string' && option.startsWith('cat:')) {
      const key = option.slice(4);
      if (key === 'pizzas') {
        sesion(to).vioPizzasAt = Date.now(); // v3.7: contexto para "me la puedes hacer de 2 sabores"
        // Con variantes: un solo catálogo con todos los sabores (el tamaño se elige en cada pizza).
        if (!config.VARIANTES_META) return this.menuPizzas(to);
        const enviado = await this.menuCarta(to, 'pizzas_4', { header: "Pizzas Black's 🍕 · elige el tamaño en cada una" });
        if (enviado) await this.botonSi(to);
        return;
      }
      const enviado = await this.menuCarta(to, key);
      // Después de la comida, como en SamuelitoBot: "¿Deseas bebida o postre?".
      if (enviado && /^(parrilla_|pizzas_|pizzeria_)/.test(key)) await this.botonSi(to);
      return;
    }
    switch (option) {
      case 'option_1':
        // v3.14: la lista "¿Qué se te antoja hoy?" sale UNA vez por turno; después, solo lo que pida.
        await this.menuPrincipal(to);
        break;
      case 'ver_carta':
        if (!(await this.enviarCartasPdf(to, []))) await this.menuCartas(to);
        break;
      // case 'option_2':
      //   await this.sendMediaEvento(to);
      //   await this.menuReserva(to);
      //   break;
      case 'option_3':
        this.assistandState[to] = { step: 'question' };
        response = 'Realiza tu pregunta: ';
        break;
      case 'option_4':
        response = "Te esperamos en La Estación! 📍";
        await this.sendLocation(to);
        break;
      case 'option_5':
        response = "Es un placer para nosotros servirte, que disfrutes de tu pedido 😊👩‍🍳\nVuelve pronto!";
        break;
      case 'op_3':
        response = 'Escribe a nuestro Whatsapp personal🤗';
        await this.sendContact(to);
        break;
      case 'opt1':
        await this.encuesta(to);
        break;
      case 'si':
        await this.menuCartas(to, { soloBebidasYPostres: true });
        break;
      default:
        this.assistandState[to] = { step: 'question' };
    }
    if (response) {
      await whatsappService.sendMessage(to, response);
    }
  }

  async handleAppointmentFlow(to, message) {
    const state = this.appointmentState[to];
    delete this.appointmentState[to];
    let response;

    switch (state.step) {
      case 'reserva':
        await this.menuReserva(to);
        break;
      default:
        response = "Lo siento 😔 no entendí tu respuesta\nPor Favor, elige una de las opciones del menú.";
        await whatsappService.sendMessage(to, response);
    }
  }

  /** (Compatibilidad) Antes mandaba el Flow de una vez; ahora primero se confirma el pedido. */
  async handleHiringFlow(to) {
    return this.pedirConfirmacion(to);
  }

  /**
   * Cobro según el medio de pago elegido en el Flow (Efectivo, PSE o Transferencia).
   * Se usa al llenar el Flow y también para los ADICIONALES (mismos datos, sin volver a llenarlo).
   * Devuelve el texto para el cliente.
   */
  async cobrarPedido(to, datosPedido, pedidoStr, { adicional = false } = {}) {
    let response;
    // v3.11: las observaciones también van en el aviso al negocio (no solo en la comanda de Loggro).
    const rec = String(datosPedido?.datos?.recomendacion ?? '').trim();
    const porChat = datosPedido?.datos?.porChat && !adicional ? '  |  💬 Pedido por chat (sin formulario)' : ''; // v3.12
    const pedidoStrTemplate = `${String(pedidoStr ?? '').replace(/\n/g, '  |  ')}${rec && !adicional ? `  |  📝 ${rec}` : ''}${porChat}`;
    const entrega = entregaTexto(datosPedido.datos);
    if (datosPedido.datos.pago === "Efectivo") {
      const templateVars = [
        datosPedido.datos.name,
        datosPedido.datos.phone,
        entrega,
        pedidoStrTemplate,
        datosPedido.datos.pago,
        datosPedido.monto ? datosPedido.monto.toLocaleString('es-CO') : ""
      ];

      await this.avisarNumerosOficiales(PLANTILLA_PEDIDO, negocio.imagenPedido, templateVars);
      response = adicional
        ? `✅ ¡Adicional recibido! Lo sumamos a tu pedido.\n*Total del adicional:* ${cop(datosPedido.monto)} (pagas en efectivo al recibir) 🤗`
        : "✅¡Pedido recibido!\nPronto nos pondremos en contacto contigo! 🤗";
      // if (!adicional) await this.menuOpcionalHiring(to);
    } else if (datosPedido.datos.pago === "Codigo QR") {
      try {
          userOrderDataMap[to] = {
            ...datosPedido.datos,
            monto: datosPedido.monto,
            pedidoStr: pedidoStrTemplate
          };
          // Enviar imagen de codigo QR con sendmediaMessage
          await this.sendMediaQR(to);
          response = `*Resumen de tu compra*🛒:\n\n${pedidoStr}\n*Total:* $${datosPedido.monto.toLocaleString('es-CO')} COP`;
          sesion(to).esperandoComprobante = true;
        } catch (error) {
          response = "Hubo un problema al enviar el código QR. Por favor, intenta nuevamente.";
        }
    } else if (datosPedido.datos.pago === "Transferencia") {
      userOrderDataMap[to] = {
        ...datosPedido.datos,
        address: entrega,
        monto: datosPedido.monto,
        pedidoStr: pedidoStrTemplate
      };
      sesion(to).esperandoComprobante = true;
      response = `*Resumen de tu pedido*🛒:\n\n${pedidoStr}\n*Total:* $${datosPedido.monto.toLocaleString('es-CO')} COP\n\n${negocio.cuentasBancarias}\n\nLuego, envíanos el comprobante de la transferencia (captura) para confirmar tu pedido 😊`;
    }
    return response;
  }

  async respFlow(to, screen, datosReserva, datosPedido, pedidoStr) {
    let response;
    const pedidoStrTemplate = String(pedidoStr ?? '').replace(/\n/g, '  |  ');
    if (screen === "SUMMARY") {
      // v3.12: el pedido ya se había enviado con los datos del chat y luego llenó el formulario:
      // no se cobra ni se avisa otra vez (flow.js tampoco repite la comanda).
      const ped = obtenerSesion(to)?.pedido;
      if (ped?.porChat && ped.flowTardio) {
        ped.flowTardio = false;
        if (datosPedido && ped.datos) datosPedido.datos = ped.datos;
        await whatsappService.sendMessage(to, 'Tu pedido ya lo habíamos enviado a la cocina ✅ con los datos que nos diste por el chat. Si necesitas cambiar algo, escríbele a un asesor 👇');
        await this.sendContact(to);
        return;
      }
      if (!datosPedido?.datos) {
        await whatsappService.sendMessage(to, 'No encontré los datos de tu pedido 😔. Vuelve a enviarlo desde el carrito, por favor.');
        return;
      }
      // v3.9: lo que eligió en el Flow queda en la memoria del turno (para "dame el QR", adicionales, la IA).
      // (v3.11: la entrega no: el siguiente pedido la vuelve a preguntar; la de este pedido queda en s.pedido.datos.)
      recordar(to, { pago: datosPedido.datos.pago, nombre: datosPedido.datos.name });
      // Domicilio ($3.000) solo si eligió "Pedir a domicilio" (address = "domicilio"), y una sola vez
      // aunque el Flow llegue repetido. Este monto es el que va en el aviso, en Wompi y en la transferencia.
      if (esDomicilio(datosPedido.datos) && !datosPedido.domicilioIncluido) {
        datosPedido.monto = Number(datosPedido.monto || 0) + valorDomicilio(datosPedido.datos);
        datosPedido.domicilioIncluido = true;
      }
      response = await this.cobrarPedido(to, datosPedido, pedidoStr);
    } else if (screen === "RESUMEN") {
      if (!datosReserva) {
        await whatsappService.sendMessage(to, 'No encontré los datos de tu reserva 😔. Vuelve a llenarla, por favor.');
        await this.menuReserva(to);
        return;
      }
      // Variables de confirmacion_reserva: exactamente las 6 de la plantilla aprobada
      // (antes iban 7 con "donde" y Meta la rechazaba con el error 132000).
      const templateVars = variablesReserva(datosReserva);

      for (const numero of [to, ...negocio.numerosOficiales]) {
        await whatsappService.sendTemplateReserva(numero, negocio.imagenReserva, templateVars);
      }
      await this.sendLocation(to);

    } else if (screen === "RATE") {
      response = "¡Recibido!\nMuchas gracias por tu opinión! 🤗";
    }
    if (response) {
      await whatsappService.sendMessage(to, response);
    }
  }

  /** Comprobante de transferencia (imagen) → S3 → aviso a los números oficiales. */
  async recibirComprobante(message) {
    const from = message.from;
    sesion(from).esperandoComprobante = false;
    const datosUsuario = userOrderDataMap[from] || {};
    let publicUrl = negocio.imagenPedido;
    try {
      const imageBuffer = await downloadImageFromMeta(message.image.url);
      publicUrl = await uploadToPublicStorage(imageBuffer, message.image.mime_type);
    } catch (error) {
      logAxiosError('comprobante', error);
      // v3.4: el aviso sale con la imagen genérica en vez de la foto del comprobante.
      reportarFalla(error, { to: from, level: 'warning', step: 'descargar el comprobante de Meta y subirlo a S3' });
    }
    const templateVars = [
      datosUsuario.name || "",
      datosUsuario.phone || "",
      datosUsuario.address || "",
      datosUsuario.pedidoStr || "",
      datosUsuario.pago || "",
      datosUsuario.monto ? datosUsuario.monto.toLocaleString('es-CO') : "",
    ];
    await this.avisarNumerosOficiales(PLANTILLA_COMPROBANTE, publicUrl, templateVars);

    const msg = "Gracias por compartirnos el comprobante de tu pago ✅\n\nPronto nos pondremos en contacto contigo para confirmar tu pedido 😊";
    await whatsappService.sendMessage(from, msg);
    // await this.menuOpcionalHiring(from);
  }

  async avisarNumerosOficiales(plantilla, imagen, templateVars) {
    if (!negocio.numerosOficiales.length) {
      console.warn('[avisos] NOTIFY_NUMBERS vacío: nadie recibe el aviso del pedido. Configura los números en Railway.');
      reportarFalla(new Error('NOTIFY_NUMBERS vacío: nadie del negocio recibió el aviso del pedido'), { step: `avisar al negocio (plantilla ${plantilla})`, pendingMessage: { type: 'template', template: { name: plantilla }, variables: templateVars } });
      return;
    }
    for (const numero of negocio.numerosOficiales) {
      await whatsappService.sendTemplateComprobantePago(numero, plantilla, imagen, templateVars);
    }
  }

  async handleWompiEvent(transaction) {
    try {
      const transactionId = transaction.id;
      const paymentLinkId = transaction.payment_link_id;
      const phone = transactionToPhoneMap[paymentLinkId];
      const spreadsheetId = process.env.SPREADSHEETID_PEDIDO;

      if (!phone) {
        console.error("No se encontró el número de WhatsApp para la transacción:", paymentLinkId);
        // v3.4: Wompi avisó un pago, pero el bot no sabe de qué cliente es (p. ej. se reinició después de crear el link).
        reportarFalla(new Error(`Pago de Wompi sin cliente asociado (link ${paymentLinkId}): el cliente no recibió la confirmación`), { step: 'evento de pago de Wompi', transaccion: transaction.id, estado: transaction.status, monto: transaction.amount_in_cents ? transaction.amount_in_cents / 100 : undefined });
        return;
      }
      let status;
      try {
        status = await getWompiTransactionStatus(transactionId);
      } catch (error) {
        console.error("Error consultando el estado de la transacción:", error);
        reportarFalla(error, { to: phone, step: 'consultar el estado del pago en Wompi', transaccion: transactionId });
        return;
      }
      console.log(`Estado de la transacción ${transactionId}: ${status}`);
      let estadoPago;
      if (status === "APPROVED") {
        estadoPago = "Pagado";
      } else if (status === "DECLINED" || status === "VOIDED" || status === "ERROR") {
        estadoPago = "Rechazado";
      } else if (status === "PENDING") {
        estadoPago = "Pendiente";
      } else {
        estadoPago = status;
      }
      const fechayhora = paymentRowMap[phone];
      await saveUserDataByNumber({ numero: phone, fechayhora, estado: estadoPago }, spreadsheetId);

      let statusMsg = "";
      if (status === "APPROVED") {
        // En SamuelitoBot se buscaba con el número del último que escribió; aquí, con el de la transacción.
        const datosUsuario = userOrderDataMap[phone] || {};
        const templateVars = [
          datosUsuario.name || "",
          datosUsuario.phone || "",
          datosUsuario.address || "",
          datosUsuario.pedidoStr || "",
          datosUsuario.pago || "",
          datosUsuario.monto ? datosUsuario.monto.toLocaleString('es-CO') : "",
        ];
        await this.avisarNumerosOficiales(PLANTILLA_PEDIDO, negocio.imagenPedido, templateVars);

        statusMsg = "✅ ¡Pago aprobado!\nTu pedido está confirmado.\nPronto nos pondremos en contacto contigo.";
        // await this.menuOpcionalHiring(phone);
      } else if (status === "DECLINED" || status === "VOIDED" || status === "ERROR") {
        statusMsg = "❌ El pago fue rechazado\nPor favor, revisa tu medio de pago. Si deseas reintentar, utiliza el mismo link de pago que te enviamos anteriormente.";
      } else if (status === "PENDING") {
        statusMsg = "⏳ Tu pago está pendiente de confirmación.\nTe avisaremos cuando se apruebe.";
      } else {
        statusMsg = `El estado de tu transacción es: ${status}`;
      }

      await whatsappService.sendMessage(phone, statusMsg);

    } catch (error) {
      console.error("Error en handleWompiEvent:", error);
      reportarFalla(error, { step: 'procesar el pago de Wompi (handleWompiEvent)' });
    }
  }

  async helpMenu(to) {
    const response = `Bienvenido al menú de ayuda de *${negocio.nombre}*\n\nPara hacer una pregunta escríbela finalizando con el signo *?*\n\nSi tienes alguna consulta o requerimiento hazla con palabras interrogantes (Qué, Cómo, Por qué, etc.)\n\nPara pedir escribe *Pedir*\nPara reservar escribe *Reservar*\nPara solicitar la carta escribe *Carta*\nPara hablar con un asesor escribe *Asesor*\nPara solicitar la ubicación escribe *Ubicacion*\n\nEspero te sirva! 😊`;

    await whatsappService.sendMessage(to, response);
  }

  /** Cartas en PDF (las que tengan URL configurada); si no hay ninguna, el menú de cartas. */
  async sendMedia(to) {
    if (!(await this.enviarCartasPdf(to, []))) return this.menuCartas(to);
  }

  async sendMediaQR(to) {
    const mediaUrl = 'https://micarta.s3.us-east-1.amazonaws.com/LaEstacion/QR-La+Estacion.jpeg';
    const caption = '¡Envíanos el comprobante de la transferencia (captura) para confirmar tu pedido 😊!';
    const type = 'image';

    await whatsappService.sendMediaMessage(to, type, mediaUrl, caption);
  }

  async sendMediaEvento(to) {
    if (!negocio.imagenEvento) return;
    await whatsappService.sendMediaMessage(to, 'image', negocio.imagenEvento);
  }

  completeHiring(productos, data, numero) {
    const fechayhora = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    const spreadsheetId = process.env.SPREADSHEETID_PEDIDO;
    const userData = [
      numero,
      data.name,
      productos,
      entregaTexto(data), // "Domicilio" o "Recoger en el restaurante"
      data.phone,
      data.pago,
      data.recomendacion,
      fechayhora,
    ];
    paymentRowMap[numero] = fechayhora;
    if (spreadsheetId) appendToSheet(userData, spreadsheetId);
  }

  /** Comanda en Loggro POS: cada producto con su área (parrilla, cocina, bar, heladería). */
  completeOrder(productos, data, { adicional = false } = {}) {
    const orders = (productos ?? []).map(item => ({
      product: item.product_retailer_id,
      locationStock: config.LOGGRO_LOCATION_STOCK,
      waiterOrderArea: areaPorId[item.product_retailer_id] ?? null,
      quantity: item.quantity,
      unit_price: item.item_price,
      notes: [item.nota, data.recomendacion].filter(Boolean).join(' · ') // v3.7: "COMBINADA 8 porciones: 4 Hawaiana + 2 Mexicana + 2 Ranchera"
    }));

    // Si hay domicilio y existe el producto "Domicilio" en Loggro, va como un producto más.
    if (!adicional && esDomicilio(data) && config.LOGGRO_DOMICILIO_PRODUCT_ID && negocio.domicilio) {
      orders.push({
        product: config.LOGGRO_DOMICILIO_PRODUCT_ID,
        locationStock: config.LOGGRO_LOCATION_STOCK,
        quantity: 1,
        unit_price: negocio.domicilio,
        notes: "Domicilio"
      });
    }

    const pedidoLoggro = {
      table: config.LOGGRO_TABLE_ID,
      groupName: `${adicional ? '➕ ADICIONAL\n' : ''}${data.porChat && !adicional ? '💬 PEDIDO POR CHAT (sin formulario)\n' : ''}Nombre: ${data.name}\nTeléfono: ${data.phone}\nEntrega: ${entregaTexto(data)}`,
      orders
    };

    enviarPedidoALoggro(pedidoLoggro); // no lanza errores (ver loggroService.js)
  }

  completeSurvey(data, numero) {
    const fechayhora = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    const spreadsheetId = process.env.SPREADSHEETID_SURVEY;
    const userData = [
      numero || "No disponible",
      data.experiencia_cliente,
      data.servicio_cliente,
      data.calidad_comida,
      data.recomendacion,
      data.comentarios,
      fechayhora,
    ];
    if (spreadsheetId) appendToSheet(userData, spreadsheetId);
  }

  completeAppointment(data, numero) {
    const fechayhora = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    const spreadsheetId = process.env.SPREADSHEETID_RESERVA;
    // Se guarda por NOMBRE de columna (fila 1 de la hoja): "Whatsapp o Usuario", "Nombre Completo",
    // "Celular de Contacto", "Motivo de reserva", "Fecha de Reserva", "Hora de Reserva",
    // "Cuántas personas", "Fecha y hora de registro". Las columnas que no reconoce (p. ej.
    // "Estado de Reserva") quedan vacías para que las llenes tú.
    const userData = {
      whatsapp: numero || "No disponible",
      nombre: data.nombre,
      celular: data.celular,
      motivo: data.evento,
      fecha: fechaReserva(data),
      hora: horaReserva(data),
      personas: data.cuantos,
      registro: fechayhora,
    };
    if (spreadsheetId) appendToSheet(userData, spreadsheetId);
  }

  /**
   * Respuesta de la IA del CRM. Si el cliente tiene un pedido sin terminar, después
   * de responder se le recuerda (sin perder el pedido); si no, "¿Resolví tu pregunta?"
   * solo cuando fue una pregunta.
   */
  async handleAssistandFlow(to, message, { botones = true } = {}) {
    delete this.assistandState[to];
    const { texto, items, quitar = [], cancelar = false } = await this.respuestaIA(to, message);
    // v3.18: la IA marcó [[CANCELAR]] o [[QUITAR: …]] → lo hace el bot (antes la IA decía "cancelé" y no pasaba nada).
    if (cancelar && this.pedidoPendiente(to)) return this.cancelarPedido(to);
    if (quitar.length && this.pedidoPendiente(to) && await this.quitarPorTexto(to, `quitar ${quitar[0]}`, { forzar: true })) return;
    if (texto || !items.length) await whatsappService.sendMessage(to, texto || AI_UNAVAILABLE);
    // v3.16: la IA anotó productos ([[AGREGAR: …]]) → entran al pedido y el bot sigue con entrega y pago.
    if (items.length) { await this.agregarAlPedido(to, items, message); return; }
    if (this.pedidoPendiente(to)) {
      await this.recordarPedido(to);
    } 
    // else if (botones) {
    //   await whatsappService.sendInteractiveButtons(to, "¿Resolví tu pregunta?", [
    //     { type: 'reply', reply: { id: 'option_4', title: "Si, Gracias 😊" } },
    //     { type: 'reply', reply: { id: 'option_3', title: 'Hacer otra pregunta' } },
    //   ]);
    // }
  }

  async handleAssistand(to, message) {
    const state = this.assistandState[to];
    let response;

    switch (state?.step) {
      case 'question': {
        const { texto } = await this.respuestaIA(to, message);
        response = texto || AI_UNAVAILABLE;
        break;
      }
      default:
        response = "Lo siento 😔 no entendí tu respuesta\nPor Favor, elige una de las opciones del menú.";
    }

    delete this.assistandState[to];
    await whatsappService.sendMessage(to, response);
  }

  async sendContact(to) {
    await whatsappService.sendContactMessage(to, negocio.contacto);
  }

  async sendLocation(to) {
    const { latitude, longitude, name, address } = negocio.ubicacion;
    if (latitude == null || longitude == null) {
      console.warn('[ubicacion] faltan UBICACION_LAT y UBICACION_LNG en Railway: se envía la dirección con el enlace de Google Maps');
      const mapa = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${address}`)}`;
      await whatsappService.sendMessage(to, `📍 *${name}*\n${address}\n\nCómo llegar: ${mapa}`);
      return;
    }
    await whatsappService.sendLocationMessage(to, latitude, longitude, name, address);
  }

  // ===========================================================================
  //  v3.5 · Conversación
  // ===========================================================================

  /**
   * Texto del cliente dentro del horario.
   *  1. Saludo: la bienvenida sale UNA vez por turno; "hola, ¿se demora?" atiende la pregunta.
   *  2. "gracias", "ok" → respuesta corta (nunca la bienvenida otra vez).
   *  3. Palabras clave de siempre (ayuda, carta, menú, ubicación, asesor, reservar).
   *  4. Preguntas generales (tiempos, pagos, domicilio, estado del pedido) → IA del CRM.
   *  5. Platos ("me regalas 3 salchipapas") → búsqueda con IA → tarjetas / carrusel.
   *  6. Todo lo demás → IA del CRM (antes quedaba sin respuesta).
   * Si hay un pedido sin terminar, se le recuerda después de responder.
   */
  async atenderTexto(from, message, senderInfo) {
    try {
      return await this.responderTexto(from, message, senderInfo);
    } finally {
      await whatsappService.markAsRead(message.id);
    }
  }

  async responderTexto(from, message, senderInfo) {
    const texto = String(message.text?.body ?? '').trim();
    const s = sesion(from);

    const { saludo, resto } = separarSaludo(texto);
    if (saludo) {
      const turno = turnoActual() ?? 'fuera';
      const primeraVez = s.bienvenidaTurno !== turno;
      if (primeraVez) {
        s.bienvenidaTurno = turno;
        await this.sendWelcomeMessage(from, message.id, senderInfo);
      }
      if (!resto) {
        if (!primeraVez) {
          const nombre = this.firstName(senderInfo);
          await whatsappService.sendMessage(from, `¡Hola de nuevo${nombre ? `, ${nombre}` : ''}! 😊 ¿En qué te puedo ayudar?`);
        }
        if (this.pedidoPendiente(from)) await this.recordarPedido(from);
        else if (primeraVez) await this.sendWelcomeMenu(from);
        return;
      }
    }

    // v3.11: paso del pedido ("¿domicilio o recoger?", "¿alguna observación?") y observaciones para la
    // cocina ("No quiero que le echen salsa de maíz"): se anotan antes de buscar platos.
    const previo = await this.atenderPasoYObservaciones(from, saludo ? resto : texto);
    if (previo.atendido) return;
    const t = previo.texto;
    const lower = t.toLowerCase().trim();
    const pregunta = this.isQuestion(lower);

    // v3.9: pago, recoger/domicilio y dirección que el cliente escriba en cualquier momento.
    const anotados = datosEnTexto(t);
    if (Object.keys(anotados).length) recordar(from, anotados);
    // v3.16: "12 mil por nequi y el resto en efectivo" → la cajera lo ve en la comanda (el pago queda en uno solo).
    const nPago = normalizar(t);
    if (anotados.pago && /\b(efectivo|cash|billete)\b/.test(nPago) && /\b(nequi|daviplata|transferencia|transfiero|transferir|qr|bre-?b|llave|bancolombia)\b/.test(nPago)) {
      this.anotarObservaciones(from, [`Pago: ${t.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim()}`]);
    }
    // v3.9: "¿y el valor?", "dame el QR", "pago por transferencia" con un pedido en curso → respuesta directa.
    if (await this.responderSobrePedido(from, t, anotados)) return;
    // v3.18: respuesta escrita a "¿Es una sola pizza combinada?" / "¿Alguna la quieres combinada?".
    if ((s.comboJuntar || s.comboPregunta) && !s.combo && await this.atenderPreguntaPizzasTexto(from, t)) return;
    // v3.16: eligió una de las opciones que acaba de ver ("Sencillo", "la de 4", "una de 55", "sí por favor").
    if (await this.elegirDeOpciones(from, t)) return;
    // v3.17: "muéstrame", "quiero verlas", "mándame las fotos" → las tarjetas de las opciones que vio en texto.
    if (pideVerOpciones(t) && await mostrarTarjetasPendientes(from)) return;
    if (soloPideVer(t)) return preguntarQueVer(from); // "muéstrame" solo → "¿Qué quieres ver?"

    // v3.8: "sí", "ok", "listo" en el resumen de la pizza combinada = agregarla (no es una cortesía).
    if (s.combo?.paso === 'resumen' && /^(si|sí|ok|okay|listo|dale|de una|perfecto|esta bien|asi esta bien)[\s!.]*$/.test(normalizar(t))) return this.comboConfirmar(from);
    if (esCortesia(t)) {
      await whatsappService.sendMessage(from, this.pedidoPendiente(from) ? '¡Con gusto! 😊' : '¡Con gusto! 😊 Aquí estamos si necesitas algo más.');
      if (this.pedidoPendiente(from)) await this.recordarPedido(from);
      return;
    }
    // v3.8: una pizza a medio armar se olvida a los 20 min sin actividad.
    if (s.combo && Date.now() - (s.combo.at ?? 0) > 20 * 60000 && s.combo.origen !== 'carrito') s.combo = null;
    if (s.pizza1 && Date.now() - (s.pizza1.at ?? 0) > 20 * 60000) s.pizza1 = null;
    // v3.18: "ya no quiero nada", "me arrepentí", "cancela el pedido" cancelan TODO aunque esté armando una pizza;
    // "cancelar" / "ya no" a secas, mientras arma una pizza, solo cancelan esa combinación.
    const cancelaTodo = esCancelarPedido(t) && !/^(cancelar|cancela|ya no)$/.test(normalizar(t).replace(/[!.¡]+/g, '').trim());
    if (esCancelar(t) && s.combo && !cancelaTodo) return this.comboCancelar(from);
    if (esCancelar(t) && s.pizza1 && !cancelaTodo) { s.pizza1 = null; await whatsappService.sendMessage(from, 'Listo 👌'); return; }
    if (esCancelar(t) && this.pedidoPendiente(from)) return this.cancelarPedido(from);

    // JERARQUÍA 1 · Palabras clave: mandan siempre, aunque esté armando una pizza.
    if (lower === 'ayuda') return this.helpMenu(from);
    // v3.10: "carta" → la carta en PDF que nombró; "menú" → catálogo, carta del tema o la página web.
    // (Antes "menú" con tilde no se reconocía —/\bmen[uú]\b/ no ve el final de la palabra después de la "ú"—
    // y "Regálame el menú xf completo" terminaba en la IA, que mandaba el enlace de la página.)
    if (await this.atenderMenuOCarta(from, t)) return;
    // v3.10: "¿hay servicio?", "¿están abiertos?", "¿a qué hora cierran?" → con la hora real de Colombia.
    if (esPreguntaDeServicio(t)) {
      await whatsappService.sendMessage(from, respuestaServicio());
      if (this.pedidoPendiente(from)) await this.recordarPedido(from);
      return;
    }
    if (lower === 'ubicacion' || lower === 'ubicación') return this.sendLocation(from);
    if (lower === 'asesor') return this.sendContact(from);
    // if (this.isReservation(lower)) return this.handleMenuOption(from, 'option_2');
    if (this.appointmentState[from]) return this.handleAppointmentFlow(from, lower);

    // JERARQUÍA 2 · Está armando una pizza: se toma lo que sea de la pizza; lo demás sigue abajo.
    if (s.combo && await this.atenderComboTexto(from, t)) return;
    if (s.pizza1 && await this.atenderPizza1Texto(from, t)) return;

    // "Hacer otra pregunta" o preguntas de tiempos, pagos, domicilio, estado del pedido → IA.
    // v3.9: un pedido con datos de pago ("pizza de 8 mitad hawaiana…, pago por transferencia") no es una pregunta general.
    const esPedido = this.esPedidoDePizza(lower) || (hablaDePlatos(t) && (!pregunta || esPeticionDeProducto(t)));
    if (this.assistandState[from] || (esPreguntaGeneral(t) && !esPedido)) return this.handleAssistandFlow(from, t, { botones: pregunta });

    // Platos: la IA completa el nombre y se muestran las tarjetas del catálogo.
    // v3.6: "¿qué hamburguesas tienes?", "¿tienen malteadas?" piden un producto: solo tarjetas, sin texto de la IA.
    const pideProducto = !pregunta || esPeticionDeProducto(t);
    // JERARQUÍA 3 · Pizzas por texto (antes de la búsqueda normal).
    // Sin decir "pizza" también cuenta si acaba de ver las pizzas: "hawaiana", "la mexicana de 8",
    // "me la puedes hacer de 2 sabores", "un solo sabor"… (y no nombra otro plato).
    const otroPlato = /\b(salchipapa|choripapa|pollipapa|salchiplatano|hamburgues|burger|perro|hot ?dog|choriperro|patacon|sandwich|panzerot|lasa[nñ]|picada|asado|malteada|helado|jugo|michelada|gaseosa|cerveza|alitas|costilla|desgranado)/.test(normalizar(t));
    const vioPizzas = this.yaVioPizzas(s) || (s.productos ?? []).some((p) => esPizza(p.product_retailer_id));
    const conSabor = Boolean(this.borradorPizza(s)?.sabor);
    const contextoPizza = vioPizzas && !otroPlato && (quiereCombinar(t) || quiereUnSolo(t) || saboresEnTexto(t).sabores.length >= 1 || (conSabor && tamanoEnTexto(t)));
    if ((this.esPedidoDePizza(lower) || contextoPizza) && !/\b(panzerott?is?|lasan)/.test(lower) && await this.atenderPizzaTexto(from, t, { pregunta, pideProducto })) return;
    // v3.11: pedido escrito sin carrito ("Veci para pedirte una picada para 4 personas") → al pedido.
    if (await this.pedidoPorTexto(from, t, { pregunta })) return;
    if (hablaDePlatos(t)) {
      const { tarjetas, sinFoto } = await buscarPlatos(from, t);
      // v3.11: si después dice "me puedes vender una", es este producto (si se sabe cuál es exactamente).
      const exacto = tarjetas.length === 1 ? resolverPedazo(t) : null;
      s.ultimaTarjeta = exacto?.estado === 'ok' ? { id: exacto.id, at: Date.now() } : null;
      const carta = this.cartaPorTexto(lower);
      // v3.17: la carta completa (con fotos) solo si pide verla; si no, las opciones en texto.
      if (tarjetas.length > 10 && carta && pideProducto && quiereVerFotos(from, t)) return this.handleMenuOption(from, `cat:${carta}`); // "muéstrame las pizzas" → la carta completa
      if (tarjetas.length) {
        let respondio = false;
        if (!pideProducto) {
          // "¿la hawaiana tiene piña?": responde la IA (las tarjetas solo si pidió verlas).
          const { texto: respuesta, items } = await this.respuestaIA(from, t);
          if (respuesta) { await whatsappService.sendMessage(from, respuesta); respondio = true; }
          if (items.length) { await this.agregarAlPedido(from, items, t); return; } // v3.16
        }
        // v3.17: tarjetas/carrusel solo si pidió verlos ("muéstrame…"); si no, opciones en texto con precio.
        const modo = await enviarTarjetas(from, tarjetas, t, { guardar: respondio });
        if (modo === true) this.guardarOpciones(from, t, tarjetas); // v3.16: "Sencillo", "la de 4", "sí por favor"
        return;
      }
      if (sinFoto?.length && pideProducto) {
        // Lo pidió, pero todavía no tiene foto en Meta (no sale en el catálogo de WhatsApp).
        await whatsappService.sendMessage(from, textoSinFoto(sinFoto));
        return;
      }
    }
    const carta = this.cartaPorTexto(lower);
    if (carta && !pregunta) return this.handleMenuOption(from, `cat:${carta}`);
    if (!pregunta && this.isOrder(lower)) {
      if (this.pedidoPendiente(from)) return this.recordarPedido(from);
      return this.handleMenuOption(from, 'option_1');
    }
    return this.handleAssistandFlow(from, t, { botones: pregunta });
  }

  // ===========================================================================
  //  v3.5 · Pedido: confirmar, agregar, cambiar, recordatorios y adicionales
  // ===========================================================================

  // ===========================================================================
  //  v3.16 · Pedido conversacional: lo que se pide hablando (con la IA o eligiendo opciones) llega a la cocina
  // ===========================================================================

  /**
   * Respuesta de la IA sin las etiquetas [[AGREGAR: …]] y los productos que marcó, ya con su id y precio.
   * @returns {Promise<{ texto: string|null, items: { id, nombre, cantidad, precio }[] }>}
   */
  async respuestaIA(to, t) {
    const r = await geminiService(t, to);
    if (!r) return { texto: null, items: [] };
    const { limpio, pedidos, quitar, cancelar } = etiquetasPedido(r);
    if (!config.PEDIDO_IA) return { texto: limpio, items: [] };
    if (cancelar || quitar.length) console.log(`[pedido-ia] ${to}: la IA pidió ${cancelar ? 'cancelar el pedido' : `quitar ${quitar.join(', ')}`}`);
    if (!pedidos.length) return { texto: limpio, items: [], quitar, cancelar };
    const s = sesion(to);
    const items = [];
    for (const pedido of pedidos) {
      let elegido = null;
      const res = resolverPedazo(pedido.nombre);
      if (res.estado === 'ok') elegido = res;
      else {
        // "Picada para 4 personas" o un nombre con otras palabras: se elige entre las opciones posibles.
        const ids = res.estado === 'dudoso' ? res.opciones : (s.opciones?.ids ?? []);
        elegido = elegirOpcion(pedido.nombre, this.opcionesConNombre(ids));
      }
      if (!elegido) { console.warn(`[pedido-ia] ${to}: no reconocí "${pedido.nombre}" en la carta`); continue; }
      const ya = items.find((i) => i.id === elegido.id);
      if (ya) ya.cantidad += pedido.cantidad;
      else items.push({ id: elegido.id, nombre: elegido.nombre, cantidad: pedido.cantidad, precio: precios[elegido.nombre] ?? elegido.precio ?? 0 });
    }
    if (items.length) console.log(`[pedido-ia] ${to}: la IA anotó ${items.map((i) => `${i.cantidad} x ${i.nombre}`).join(', ')}`);
    return { texto: limpio, items, quitar, cancelar };
  }

  /** ids → [{ id, nombre, precio }] (para elegirOpcion). */
  opcionesConNombre(ids = []) {
    return [...new Set(ids)].map((id) => ({ id, nombre: nombrePorId[id], precio: precios[nombrePorId[id]] ?? 0 })).filter((o) => o.nombre);
  }

  /**
   * Lo que el cliente acaba de ver (tarjeta, carrusel o "¿cuál quieres?"): si después escribe "Sencillo",
   * "la de 4", "una de 55" o "sí por favor" (con una sola opción), es una de estas.
   */
  guardarOpciones(to, t, tarjetas = []) {
    const s = sesion(to);
    const r = resolverPedazo(t);
    let ids = r.estado === 'dudoso' ? r.opciones : r.estado === 'ok' ? [r.id] : [];
    if (!ids.length) {
      // Tarjetas con variantes (un grupo de Meta): todas las variantes del grupo.
      for (const tj of tarjetas) {
        const g = grupoPorId[tj.id];
        ids.push(...(g ? Object.keys(grupoPorId).filter((id) => grupoPorId[id] === g) : [tj.id]));
      }
    }
    ids = [...new Set(ids)].filter((id) => nombrePorId[id]).slice(0, 12);
    s.opciones = ids.length ? { ids, at: Date.now(), cantidad: s.opciones?.cantidad ?? null } : null;
  }

  /** "Sencillo", "la de 4", "una de 55", "sí por favor" → la opción entra al pedido. Devuelve true si la tomó. */
  async elegirDeOpciones(from, t) {
    const s = sesion(from);
    const o = s.opciones;
    if (!o?.ids?.length || Date.now() - o.at > 30 * 60000) return false;
    if (s.combo || s.pizza1 || s.bordePendiente || s.dupPendiente) return false;
    const n = normalizar(t);
    if (!n || n.split(' ').length > 14) return false;
    if (/[¿?]/.test(t) && !esCompra(t)) return false;
    if (pideVerFotos(t)) return false; // v3.17: "muéstrame la especial" → quiere verla, no pedirla todavía
    const opciones = this.opcionesConNombre(o.ids);
    // "sí por favor" solo vale si acaba de ver esa opción (10 min); lo demás, 30 min.
    const elegido = elegirOpcion(t, opciones.length === 1 && Date.now() - o.at > 10 * 60000 ? [] : opciones);
    if (!elegido) return false;
    // Si nombra otro plato ("una de 4 quesos" → pizza) y no la familia de las opciones, no es una elección.
    const familia = new Set(opciones.flatMap((x) => normalizar(x.nombre).split(/\s+/).filter((w) => w.length >= 4)).filter((w) => opciones.every((x) => normalizar(x.nombre).includes(w))));
    const nombraFamilia = [...familia].some((w) => n.includes(w.replace(/(es|s)$/, '')));
    if (!nombraFamilia && (hablaDePlatos(t) || this.esPedidoDePizza(n)) && productosEnTexto(t).items.some((i) => !o.ids.includes(i.id))) return false;
    s.opciones = null;
    s.ultimaTarjeta = null;
    // v3.17: "Me regalas 3 salchipapas" → opciones en texto → "la especial" = 3 especiales.
    const cantidad = elegido.cantidad > 1 ? elegido.cantidad : (o.cantidad || 1);
    console.log(`[pedido] ${from}: eligió ${cantidad} x ${elegido.nombre} ("${t}")`);
    await this.agregarAlPedido(from, [{ id: elegido.id, nombre: elegido.nombre, cantidad, precio: precios[elegido.nombre] ?? elegido.precio ?? 0 }], t);
    return true;
  }

  /**
   * Productos que el cliente pidió escribiendo (o que la IA anotó) → al pedido, como si hubiera enviado el
   * carrito: "¿es la misma o quieres otra?" si ya estaba, elecciones como observación, y luego entrega,
   * observaciones, resumen y confirmación.
   */
  async agregarAlPedido(from, items, t = '') {
    const s = sesion(from);
    s.ultimaTarjeta = null;
    s.opciones = null;
    // v3.13: ¿ya está en el pedido? → "¿Es la misma o quieres otra más?" (antes se sumaba sin preguntar).
    if (this.pedidoPendiente(from)) {
      const repetidos = items.filter((i) => !bordeDeId(i.id) && (s.productos ?? []).some((p) => String(p.product_retailer_id) === String(i.id) && !p.nota && !p.combinada));
      if (repetidos.length) { await this.preguntarDuplicado(from, t, items, repetidos); return; }
    }
    // v3.13: "una pechuga asada con patacón" → la elección va como observación para la cocina.
    const elecciones = t ? this.eleccionesDe(t, items) : [];
    if (elecciones.length) this.anotarObservaciones(from, elecciones);
    const product_items = items.map((i) => ({ product_retailer_id: i.id, quantity: i.cantidad, item_price: i.precio, currency: 'COP' }));
    if (this.pedidoPendiente(from)) s.modoCarrito = 'agregar';
    await this.recibirCarrito(from, { product_items });
  }

  /** Pedido del carrito que todavía no tiene los datos del Flow. */
  pedidoPendiente(to) {
    const s = obtenerSesion(to);
    return Boolean(s?.pedido && ['confirmar', 'datos'].includes(s.pedido.estado) && s.productos?.length);
  }

  /** Nombres y total de un carrito (los nombres salen de data/catalogo.js). */
  resumenCarrito(items) {
    const lineas = items.map((item) => {
      const nombre = item.nombre || nombrePorId[item.product_retailer_id] || item.product_retailer_id; // v3.7: pizzas combinadas traen su nombre
      if (!item.nombre && !nombrePorId[item.product_retailer_id]) console.warn('[pedido] producto sin nombre en data/catalogo.js:', item.product_retailer_id);
      return `${nombre} x${item.quantity}`;
    });
    const monto = items.reduce((t, i) => t + (Number(i.item_price) || 0) * (Number(i.quantity) || 1), 0);
    return { pedidoStr: lineas.join('\n'), monto };
  }

  /** Carrito que llega del catálogo de WhatsApp ("Pedido del catálogo"). */
  async recibirCarrito(to, order) {
    const items = (order?.product_items ?? []).map((i) => ({
      product_retailer_id: String(i.product_retailer_id),
      quantity: Number(i.quantity) || 1,
      item_price: Number(i.item_price) || 0,
      currency: i.currency,
    }));
    if (!items.length) return;
    const s = sesion(to);
    // v3.8: carrito mientras elige los sabores de una combinada → si son pizzas, esos son los sabores.
    if (s.combo && s.combo.origen !== 'carrito' && await this.comboSaboresDesdeCarrito(to, items)) return;
    if (s.combo?.origen !== 'carrito') s.combo = null; // cualquier otro carrito: pedido normal
    s.pizza1 = null;

    if (!isWithinBusinessHours() && to !== '573161763710') {
      await whatsappService.sendMessage(to, `🌙 En este momento estamos cerrados. Recibimos pedidos ${negocio.horarioTexto()}.\nTu carrito queda guardado en WhatsApp 🛒: envíalo de nuevo cuando abramos 😊`);
      return;
    }

    // ¿Ya llenó el Flow hace poco? Puede ser un ADICIONAL a ese pedido.
    const p = s.pedido;
    if (p?.estado === 'enviado' && p.datos && Date.now() - (p.ultimoAt ?? p.enviadoAt ?? 0) < config.ADICIONAL_MINUTOS * 60000) {
      s.carritoNuevo = items;
      const { pedidoStr, monto } = this.resumenCarrito(items);
      await whatsappService.sendInteractiveButtons(to, `Recibí estos productos 🛒\n\n${pedidoStr}\n*Total:* ${cop(monto)}\n\n¿Son un *adicional* para el pedido que ya enviaste? (mismos datos de entrega y pago, sin volver a llenar el formulario)`.slice(0, 1024), [
        { type: 'reply', reply: { id: 'ad_si', title: 'Sí, es adicional' } },
        { type: 'reply', reply: { id: 'ad_no', title: 'Es un pedido nuevo' } },
      ]);
      return;
    }

    // ¿Tiene un pedido sin terminar? Se suma o se reemplaza (lo que haya elegido, o se le pregunta).
    if (this.pedidoPendiente(to)) {
      if (s.modoCarrito) {
        const modo = s.modoCarrito;
        s.modoCarrito = null;
        return this.aplicarCarrito(to, items, modo);
      }
      s.carritoNuevo = items;
      const nuevo = this.resumenCarrito(items);
      await whatsappService.sendInteractiveButtons(to, `Ya tienes un pedido sin terminar:\n\n${s.pedidoStr}\n\nY acabas de enviar:\n\n${nuevo.pedidoStr}\n\n¿Qué hago con estos productos?`.slice(0, 1024), [
        { type: 'reply', reply: { id: 'cart_sumar', title: 'Agregar al pedido' } },
        { type: 'reply', reply: { id: 'cart_reemplazar', title: 'Reemplazar pedido' } },
      ]);
      return;
    }
    return this.aplicarCarrito(to, items, 'nuevo');
  }

  /** Arma el pedido con el carrito (nuevo, sumado al anterior o reemplazándolo) y pide confirmarlo. */
  async aplicarCarrito(to, items, modo = 'nuevo') {
    const s = sesion(to);
    // v3.13: borde que pidió antes sin pizza → se le pone a la pizza que llega ahora.
    items = this.ponerBordePendiente(to, items);
    let lista = items;
    if (modo === 'agregar' && s.productos?.length) {
      // v3.7: una pizza combinada no se mezcla con la misma pizza de un solo sabor (clave = id + nota).
      const clave = (i) => `${i.product_retailer_id}|${i.nota ?? ''}`;
      const porId = new Map(s.productos.map((i) => [clave(i), { ...i }]));
      for (const i of items) {
        const actual = porId.get(clave(i));
        if (actual) actual.quantity = (Number(actual.quantity) || 0) + (Number(i.quantity) || 0);
        else porId.set(clave(i), { ...i });
      }
      lista = [...porId.values()];
    }
    // v3.13: cada borde va con una pizza del MISMO tamaño (nunca solo, nunca de otro tamaño).
    const revision = this.revisarBordes(lista);
    lista = revision.lista;
    if (!lista.length) { s.carritoNuevo = null; s.modoCarrito = null; await this.problemaBorde(to, revision.sobran, revision.libres); return; }
    const { pedidoStr, monto } = this.resumenCarrito(lista);
    nuevoPedido(to, { productos: lista, pedidoStr, monto });
    const recordatorios = modo === 'nuevo' ? 0 : s.pedido?.recordatorios ?? 0;
    s.pedido = { estado: 'confirmar', creadoAt: Date.now(), recordatorios };
    s.carritoNuevo = null;
    s.modoCarrito = null;
    if (revision.sobran.length) { await this.problemaBorde(to, revision.sobran, revision.libres); this.programarRecordatorio(to); return; }
    if (s.preguntarTipoBorde) { s.preguntarTipoBorde = false; await this.preguntarBorde(to, s.bordeParaPedido?.tamano); this.programarRecordatorio(to); return; }
    // v3.7: si vienen pizzas de un solo sabor, primero "¿Deseas combinar las porciones?".
    s.comboModo = modo;
    if (await this.comboPreguntarCarrito(to)) { this.programarRecordatorio(to); return; }
    s.comboModo = null;
    await this.pedirConfirmacion(to, { modo });
    this.programarRecordatorio(to);
  }

  /**
   * v3.11 · Siguiente paso del pedido (carrito, texto o pizza), en este orden:
   *   1. "¿Es para domicilio o para recoger?" (sin mostrar el subtotal todavía);
   *   2. "¿Alguna observación para la cocina?" (salvo que ya la haya dicho en el chat);
   *   3. resumen con el TOTAL (con el domicilio si es a domicilio) → Confirmar / Agregar más / Cambiar.
   */
  async pedirConfirmacion(to, { modo = 'nuevo', intro: antes = '' } = {}) {
    const s = sesion(to);
    if (!s.pedido) s.pedido = { estado: 'confirmar', creadoAt: Date.now(), recordatorios: 0 };
    const p = s.pedido;
    const d = datosDe(to);
    // v3.13: pidió un borde y aún falta la pizza: se insiste antes de seguir.
    if (this.bordePendienteVigente(to)) { await this.insistirBorde(to); return; }
    const intro = `${antes}${modo === 'agregar' ? '✅ Listo, lo agregué.\n\n' : modo === 'reemplazar' ? '✅ Listo, cambié tu pedido.\n\n' : ''}`;
    if (!['domicilio', 'restaurante'].includes(d.entrega)) {
      p.paso = 'entrega';
      await whatsappService.sendInteractiveButtons(to, `${intro}*Tu pedido* 🛒\n\n${s.pedidoStr}\n\n¿Es para *domicilio* o para *recoger* en el restaurante?`.slice(0, 1024), BOTONES_ENTREGA);
      return;
    }
    if (!d.obsListas && !this.observaciones(to).length) {
      p.paso = 'obs';
      const entrega = `${d.entrega === 'domicilio' ? `🛵 Para domicilio${d.direccion ? ` (${d.direccion})` : ''}` : '🏠 Para recoger en el restaurante'}${d.pago ? ` · pagas ${TEXTO_PAGO[d.pago] ?? d.pago}` : ''} 👌`;
      // v3.13: si acaba de agregar o cambiar algo, se le muestra cómo quedó el pedido (antes no lo veía).
      const lista = modo !== 'nuevo' ? `*Tu pedido* 🛒\n\n${s.pedidoStr}\n\n` : '';
      await whatsappService.sendInteractiveButtons(to, `${intro}${lista}${entrega}\n\n¿Tienes alguna *observación* para la cocina? ✍️\nEscríbela aquí (Ej. _sin salsa de piña_, _poca lechuga_, etc.)`.slice(0, 1024), BOTONES_OBS);
      return;
    }
    p.paso = 'confirmar';
    await whatsappService.sendInteractiveButtons(to, `${intro}${this.textoResumenPedido(to)}\n\n¿Está todo bien?`.slice(0, 1024), BOTONES_CONFIRMAR);
  }

  /** v3.11: resumen con el total: "Subtotal / Domicilio / *Total*" o solo "*Total*" si recoge. */
  textoResumenPedido(to) {
    const s = sesion(to);
    const d = datosDe(to);
    const subtotal = Number(s.datosPedido?.monto || 0);
    const conDomicilio = d.entrega === 'domicilio' && Number(negocio.domicilio) > 0;
    const lineas = [`*Tu pedido* 🛒`, '', s.pedidoStr, ''];
    if (conDomicilio) lineas.push(`Subtotal: ${cop(subtotal)}`, `Domicilio: ${cop(negocio.domicilio)}`, `*Total: ${cop(subtotal + Number(negocio.domicilio))}*`);
    else lineas.push(`*Total: ${cop(subtotal)}*`);
    if (d.entrega === 'domicilio') lineas.push(`🛵 A domicilio${d.direccion ? ` (${d.direccion})` : ''}`);
    else if (d.entrega === 'restaurante') lineas.push('🏠 Recoges en el restaurante');
    if (d.pago) lineas.push(`💳 Pagas ${TEXTO_PAGO[d.pago] ?? d.pago}`);
    const obs = this.observaciones(to);
    if (obs.length) lineas.push(`📝 Observaciones: ${obs.join(' · ')}`);
    return lineas.join('\n');
  }

  // ---------------------------------------------------------------------------
  //  v3.11 · Observaciones para la cocina y pasos del pedido
  // ---------------------------------------------------------------------------

  /** Observaciones del pedido en curso (memoria del turno). */
  observaciones(to) {
    const o = datosDe(to).observaciones;
    return Array.isArray(o) ? o : [];
  }

  anotarObservaciones(to, nuevas) {
    const actuales = this.observaciones(to);
    const norm = (x) => normalizar(x);
    const lista = [...actuales];
    for (const o of nuevas) if (o && !lista.some((x) => norm(x) === norm(o))) lista.push(o);
    recordar(to, { observaciones: lista.slice(-8), obsListas: true });
    return lista;
  }

  /**
   * Datos del Flow con las observaciones del chat: si el cliente las borró u olvidó en el Flow, se
   * agregan igual a "recomendacion" (así llegan a la comanda de Loggro, a Sheets y al aviso).
   */
  conObservaciones(numero, data) {
    const obs = this.observaciones(numero);
    if (!obs.length || !data) return data;
    const rec = String(data.recomendacion ?? '').trim();
    const faltan = obs.filter((o) => !normalizar(rec).includes(normalizar(o)));
    if (!faltan.length) return data;
    return { ...data, recomendacion: [rec, ...faltan].filter(Boolean).join(' · ') };
  }

  /**
   * Antes del resto de la conversación:
   *   · en el paso "¿domicilio o recoger?", la palabra suelta ("domicilio", "recoger", "para llevar");
   *   · observaciones en cualquier mensaje ("sin cebolla", "No quiero que le echen salsa de maíz");
   *   · en el paso "¿alguna observación?", el texto libre ES la observación ("bien tostado", "la salsa
   *     aparte") y "no" / "ninguna" / "así está bien" = sin observaciones.
   * Devuelve { atendido, texto } — texto: lo que queda del mensaje para seguir (sin las observaciones).
   */
  async atenderPasoYObservaciones(from, texto) {
    const s = sesion(from);
    const p = s.pedido;
    const pendiente = this.pedidoPendiente(from);
    const t = String(texto ?? '').trim();
    const n = normalizar(t).replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
    // v3.13: respuesta a "¿Es la misma o quieres otra más?" ("es una sola", "la misma", "otra").
    if (s.dupPendiente) {
      const r = Date.now() - s.dupPendiente.at < 30 * 60000 ? respuestaDuplicado(t) : null;
      if (r) { await this.resolverDuplicado(from, r); return { atendido: true }; }
      s.dupPendiente = null;
    }
    // v3.18: "quita la napolitana", "cancelar este", "ya no quiero el perro" → se saca del pedido.
    if (await this.quitarPorTexto(from, t)) return { atendido: true };
    // v3.14: "confirmo", "así está bien", "envíalo" → el pedido se envía con los datos que ya dio (o se le
    // piden por el chat los que falten). "sí", "ok", "listo" valen justo después del resumen. Mientras arma
    // una pizza (combinada, de un sabor o el borde) manda esa conversación: "confirmo" es para la pizza.
    const armandoPizza = Boolean(s.combo || s.pizza1 || s.bordePendiente || s.comboPregunta || s.comboJuntar); // v3.18: + preguntas de pizzas del carrito
    if (!armandoPizza && esConfirmacion(t, { debil: pendiente && p?.estado === 'confirmar' && p?.paso === 'confirmar' })) {
      await this.confirmarPorTexto(from, t);
      return { atendido: true };
    }
    // "no lo confirmes todavía", "espera", "ya te confirmo" → queda pendiente (no es una observación).
    if (pendiente && !armandoPizza && esperarConfirmacion(t)) {
      await whatsappService.sendMessage(from, 'Listo 👌 Tu pedido queda pendiente. Cuando quieras, escríbeme *confirmo* y lo envío a la cocina 😊');
      return { atendido: true };
    }
    // v3.13: elección del plato que ya está en el pedido ("Con patacón", "la pechuga que sea con patacón").
    if (pendiente && await this.atenderEleccion(from, t)) return { atendido: true };
    // v3.12: "¿A nombre de quién va el pedido?" (pedido sin el formulario).
    if (pendiente && p?.estado === 'datos' && p.pidiendo === 'nombre') {
      const nombre = this.nombreEnTexto(t);
      if (nombre) { recordar(from, { nombre }); await this.completarSinFlow(from); return { atendido: true }; }
    }
    // v3.16: "¿A qué número de celular te podemos llamar?" (cliente con @usuario, sin número visible).
    if (pendiente && p?.estado === 'datos' && p.pidiendo === 'celular') {
      const cel = celularEnTexto(t);
      if (cel) { recordar(from, { celular: cel }); await this.completarSinFlow(from); return { atendido: true }; }
    }
    if (pendiente && (p?.paso === 'entrega' || (p?.estado === 'datos' && p.pidiendo === 'entrega'))) {
      const e = /^(a |para |por )?(domicilio|domi|que me lo traigan|traerlo|envio)( por favor| porfa)?$/.test(n) ? 'domicilio'
        : /^(para |a )?(recoger|recogerlo|recogerla|llevar|para llevar|restaurante|en el restaurante|alla|alli|en el local|comer alla|comer en el restaurante|paso yo|yo paso|lo recojo|la recojo|paso a recogerlo|paso a recogerla)( por favor| porfa)?$/.test(n) ? 'restaurante' : null;
      if (e) { recordar(from, { entrega: e }); await (p.estado === 'datos' ? this.completarSinFlow(from) : this.pedirConfirmacion(from)); return { atendido: true }; }
    }
    let { observaciones, resto } = observacionesEnTexto(t);
    if (observaciones.length) {
      const queda = resto && resto.split(' ').length > 1 && (hablaDePlatos(resto) || this.esPedidoDePizza(resto) || Object.keys(datosEnTexto(resto)).length);
      if (!queda) {
        // "que la papa venga bien dorada": lo que sobra no es relleno ("la quiero", "por favor") → se anota
        // la frase completa, para que la cocina no reciba solo "Bien dorada".
        const relleno = /^(?:(?:y|e|pero|que|la|lo|las|los|el|me|nos|le|quiero|quisiera|queremos|por favor|porfa|porfavor|gracias|ah|ahh|ok|bueno|veci|vecino|vecina|amigo|amiga|senor|senora|señor|señora|eso si|eso|todo|toda|todos|si|sí|para|mi|pedido|orden|ojo|recuerda|recuerden|porfis|please|pls|una|un|observacion|recomendacion|:)\s*)*$/;
        if (resto && !relleno.test(normalizar(resto).replace(/[.,!¡¿?]/g, ' ').replace(/\s+/g, ' ').trim()) && t.split(/\s+/).length <= 25) {
          const frase = t.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
          observaciones = [frase.charAt(0).toUpperCase() + frase.slice(1)];
        }
        this.anotarObservaciones(from, observaciones);
        await this.responderObservacion(from, observaciones);
        return { atendido: true };
      }
      this.anotarObservaciones(from, observaciones);
      return { atendido: false, texto: resto };
    }
    if (pendiente && p?.paso === 'obs') {
      if (sinObservaciones(t)) { recordar(from, { obsListas: true }); await this.pedirConfirmacion(from); return { atendido: true }; }
      if (/^(si|sii+|claro|si señor|si senor|si tengo|si,? tengo una|tengo una|una cosa|si,? una)$/.test(n)) {
        await whatsappService.sendInteractiveButtons(from, 'Claro 😊 Escríbeme tu observación para la cocina ✍️', BOTONES_OBS);
        return { atendido: true };
      }
      const palabras = n.split(' ').filter(Boolean).length;
      // Preguntas ("y el valor", "cuánto se demora") no son observaciones (no se usa isQuestion: "que la papa venga dorada" sí es).
      const pregunta = /^(y\s+)?(que|cual|cuales|cuanto|cuanta|cuando|donde|como|por que|porque|a que hora|hay|tienen|tiene|el valor|valor|total|precio|me (dices|das) el (valor|total))\b/.test(n)
        || /\b(valor|total|precio|cuanto|demora|demoran|tarda|tardan|horario|ubicacion|nequi|daviplata|transferencia|efectivo|qr)\b/.test(n);
      const esOtraCosa = pregunta || /^(con (mucho )?gusto|muchas gracias|mil gracias|gracias|vale|bueno|dale|listo|ok|okey|perfecto|super|genial)\b/.test(n) || hablaDePlatos(t) || this.esPedidoDePizza(n) || esCancelar(t) || esCortesia(t) || /[¿?]/.test(t)
        || Object.keys(datosEnTexto(t)).length || pideCarta(t) || pideMenu(t) || palabras > 25 || /^(asesor|ayuda|ubicacion|cancelar)$/.test(n);
      if (!esOtraCosa && palabras >= 1) {
        const obs = t.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
        this.anotarObservaciones(from, [obs.charAt(0).toUpperCase() + obs.slice(1)]);
        await this.responderObservacion(from, [obs]);
        return { atendido: true };
      }
    }
    return { atendido: false, texto: t };
  }

  /** "📝 Anoté para la cocina: …" y sigue el pedido donde iba. */
  async responderObservacion(to, obs) {
    const s = sesion(to);
    const p = s.pedido;
    const anote = `📝 Anoté para la cocina: *${obs.join(' · ')}*`;
    const enviado = p?.estado === 'enviado' && Date.now() - (p.ultimoAt ?? p.enviadoAt ?? 0) < 3 * 3600 * 1000;
    if (this.pedidoPendiente(to)) {
      if (p.estado === 'datos') {
        // Ya tiene el formulario: se le manda otra vez, con la observación precargada.
        await whatsappService.sendMessage(to, `${anote} 👌`);
        await this.menuPedido(to, { header: 'Tu formulario actualizado 📝', body: 'Ya incluye tu observación. Toca *Pedido* para terminar 👇' });
        return;
      }
      return this.pedirConfirmacion(to, { intro: `${anote} 👌\n\n` });
    }
    if (enviado) {
      // El pedido ya está en cocina: no hay cómo cambiar la comanda desde aquí.
      await whatsappService.sendMessage(to, `${anote}\n\nComo tu pedido ya fue enviado a la cocina, escríbele ya mismo a un asesor para que la tengan en cuenta 👇`);
      await this.sendContact(to);
      return;
    }
    await whatsappService.sendMessage(to, `${anote} 👌\nLa tendremos en cuenta en tu pedido. ¿Qué te gustaría pedir? 😊`);
  }

  /**
   * v3.11 · Pedido escrito, sin carrito: "me regalas 2 perros rancheros y una coca cola 1.5",
   * "Veci para pedirte una picada para 4 personas", "me puedes vender una" (después de una tarjeta).
   * Los productos exactos entran al pedido como si hubiera enviado el carrito; lo que no se sabe cuál
   * es ("una salchipapa") se muestra en tarjetas. Devuelve true si lo atendió.
   */
  async pedidoPorTexto(from, t, { pregunta }) {
    const s = sesion(from);
    if (pideVerFotos(t)) return false; // v3.17: "quiero ver la hamburguesa especial" → tarjeta, no al pedido
    const compra = esCompra(t);
    const preguntaReal = /[¿?]/.test(t) && !compra;
    if (preguntaReal || (pregunta && !compra)) return false;
    // "¿cuánto vale…?", "¿qué trae…?": preguntas sobre el plato, no pedidos.
    if (/\b(cuanto|precio|valor|que trae|que lleva|ingredientes|recomiendas|recomienda)\b/.test(normalizar(t))) return false;
    let { items, dudosos } = productosEnTexto(t);
    if (!items.length && !dudosos.length && compra) {
      const u = s.ultimaTarjeta;
      if (u && Date.now() - u.at < 30 * 60000 && /\b(una|uno|esa|ese|esta|este|la|lo|vender|vendes|venden|damela|mandamela|pidemela)\b/.test(normalizar(t)) && nombrePorId[u.id]) {
        const n = /\b(dos|2)\b/.test(normalizar(t)) ? 2 : /\b(tres|3)\b/.test(normalizar(t)) ? 3 : 1;
        items = [{ id: u.id, nombre: nombrePorId[u.id], cantidad: n, precio: precios[nombrePorId[u.id]] ?? 0 }];
      }
    }
    // Solo con intención de compra ("quiero…", "me regalas…", "una picada…"); el nombre suelto
    // ("perro ranchero") sigue mostrando la tarjeta.
    if (!items.length || !compra) return false;
    // v3.13: los bordes no se piden solos por aquí (van con su pizza: ver aplicarCarrito).
    // v3.16: lo mismo que hace la IA cuando anota un producto (agregarAlPedido).
    await this.agregarAlPedido(from, items, t);
    if (dudosos.length && !s.dupPendiente) {
      const { tarjetas } = await buscarPlatos(from, dudosos[0]);
      if (tarjetas.length) {
        if (this.pedidoPendiente(from)) s.modoCarrito = 'agregar';
        const modo = await enviarTarjetas(from, tarjetas, dudosos[0], { cuerpo: `¿Cuál quieres de estas? 👇 Agrégala al carrito 🛒 y la sumo a tu pedido` });
        if (modo === true) this.guardarOpciones(from, dudosos[0], tarjetas); // v3.16: "la de 4", "sencillo"
      }
    }
    return true;
  }

  /**
   * v3.9: respuestas directas sobre el pedido en curso, sin pasar por la IA:
   *   · "¿y el valor?", "¿cuánto es?" → el total de su pedido (y el QR o las cuentas si ya lo envió);
   *   · "dame el QR" / "pago por transferencia" / "paso a recoger" (sin pedir un plato) → se anota y:
   *     pedido sin terminar → se le recuerda; pedido ya enviado → QR o cuentas con el total.
   * Devuelve true si respondió.
   */
  async responderSobrePedido(to, t, anotados) {
    const s = sesion(to);
    const n = normalizar(t).replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
    const palabras = n.split(' ').filter(Boolean).length;
    const nombraPlato = this.esPedidoDePizza(n) || hablaDePlatos(t);
    const pendiente = this.pedidoPendiente(to);
    const p = s.pedido;
    const enviado = p?.estado === 'enviado' && Date.now() - (p.ultimoAt ?? p.enviadoAt ?? 0) < 3 * 3600 * 1000;
    const preguntaTotal = palabras <= 8 && !nombraPlato && /\b(valor|total|cuanto (es|seria|serian|queda|quedaria|me sale|sale|debo|le debo|te debo|pago|toca|hay que pagar)|cuanto (vale|cuesta) (todo|el pedido|en total|mi pedido))\b/.test(n);
    const d = datosDe(to);

    if (preguntaTotal && (pendiente || enviado)) {
      if (enviado) {
        const monto = s.datosPedido?.monto ?? 0;
        await whatsappService.sendMessage(to, `El total de tu pedido es *${cop(monto)}* 🧾\n\n${s.pedidoStr}`);
        const pago = p.datos?.pago ?? d.pago;
        if (pago === 'Codigo QR') await this.sendMediaQR(to);
        else if (pago === 'Transferencia') await whatsappService.sendMessage(to, `${negocio.cuentasBancarias}\n\nCuando transfieras, envíanos la captura del comprobante 😊`);
        return true;
      }
      // v3.11: el total depende de domicilio / recoger: si aún no lo sabemos, se pregunta primero.
      if (p.estado === 'confirmar') {
        if (!['domicilio', 'restaurante'].includes(d.entrega)) return this.pedirConfirmacion(to, { intro: 'Te digo el total apenas me digas cómo lo recibes 😊\n\n' }).then(() => true);
        if (p.paso !== 'confirmar') {
          const sub = Number(s.datosPedido?.monto || 0);
          const total = d.entrega === 'domicilio' ? sub + Number(negocio.domicilio || 0) : sub;
          await this.pedirConfirmacion(to, { intro: `El total de tu pedido es *${cop(total)}*${d.entrega === 'domicilio' ? ' (con domicilio)' : ''} 🧾\n\n` });
          return true;
        }
        await whatsappService.sendInteractiveButtons(to, `${this.textoResumenPedido(to)}\n\n¿Lo confirmamos?`.slice(0, 1024), BOTONES_CONFIRMAR);
      } else {
        const resumen = `Tu pedido va así 🧾\n\n${this.textoResumenPedido(to)}`;
        await whatsappService.sendMessage(to, resumen);
        await this.menuPedido(to, { header: '¿Seguimos con tu pedido? 😊', body: 'Solo falta que llenes tus datos de entrega y pago. Toca *Pedido* 👇' });
      }
      return true;
    }

    // Solo datos del pedido (sin pedir un plato): "dame el QR", "pago por transferencia", "paso a recoger".
    if (!Object.keys(anotados).length || nombraPlato || palabras > 18) return false;
    const partes = [];
    if (anotados.entrega === 'restaurante') partes.push('recoges en el restaurante');
    if (anotados.entrega === 'domicilio') partes.push(`es a domicilio${anotados.direccion ? ` (${anotados.direccion})` : ''}`);
    if (anotados.pago) partes.push(`pagas ${TEXTO_PAGO[anotados.pago] ?? anotados.pago}`);
    const anote = `Listo, anoté que ${partes.join(' y ')} 👌`;
    if (enviado) {
      const monto = s.datosPedido?.monto ?? 0;
      if (anotados.pago === 'Codigo QR') { await whatsappService.sendMessage(to, `${anote}\nEl total es *${cop(monto)}*. Aquí tienes el código QR 👇`); await this.sendMediaQR(to); return true; }
      if (anotados.pago === 'Transferencia') { await whatsappService.sendMessage(to, `${anote}\nEl total es *${cop(monto)}*.\n\n${negocio.cuentasBancarias}\n\nCuando transfieras, envíanos la captura del comprobante 😊`); return true; }
      await whatsappService.sendMessage(to, `${anote}. Ya se lo aviso al restaurante 😊`);
      return true;
    }
    if (pendiente) {
      // v3.12: le estábamos pidiendo los datos por el chat → seguimos (o se envía el pedido).
      if (config.PEDIDO_SIN_FLOW && p.estado === 'datos' && p.pidiendo) {
        await whatsappService.sendMessage(to, anote);
        await this.completarSinFlow(to);
        return true;
      }
      await whatsappService.sendMessage(to, `${anote}${anotados.pago === 'Codigo QR' ? '. Te envío el QR apenas confirmes el pedido' : ''}`);
      await this.recordarPedido(to);
      return true;
    }
    await whatsappService.sendMessage(to, `${anote}\n¿Qué te gustaría pedir? Escribe el plato o toca *Pedir* 😊`);
    return true;
  }

  /** v3.9: "📝 Anoté: recoges en el restaurante · pagas por transferencia" (lo que el cliente ya dijo). */
  textoAnotado(to) {
    const d = datosDe(to);
    const partes = [];
    if (d.entrega === 'restaurante') partes.push('recoges en el restaurante');
    if (d.entrega === 'domicilio') partes.push(`a domicilio${d.direccion ? ` (${d.direccion})` : ''}`);
    if (d.pago) partes.push(`pagas ${TEXTO_PAGO[d.pago] ?? d.pago}`);
    return partes.length ? `\n📝 Anoté: ${partes.join(' · ')}` : '';
  }

  /** Confirmó: se manda el Flow de datos (entrega y pago). */
  async confirmarPedido(to) {
    const s = sesion(to);
    if (!this.pedidoPendiente(to)) {
      await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Arma tu carrito 🛒 y envíalo, por favor.');
      return;
    }
    s.pedido.estado = 'datos';
    await this.menuPedido(to);
    this.programarRecordatorio(to);
  }

  /** "Agregar más" / "Cambiar pedido": el próximo carrito se suma o reemplaza sin preguntar. */
  async prepararCarrito(to, modo) {
    const s = sesion(to);
    if (!this.pedidoPendiente(to)) {
      await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Arma tu carrito 🛒 y envíalo, por favor.');
      return;
    }
    s.modoCarrito = modo;
    // v3.14: "Agregar más" ya no repite la lista de cartas: se le pregunta qué quiere y se le muestra solo
    // eso (carrusel o la carta de esa categoría). La lista completa solo sale si aún no la vio en este turno.
    if (modo === 'agregar') {
      await this.ofrecerMas(to);
    } else {
      await whatsappService.sendMessage(to, 'Claro 👌 Arma tu carrito 🛒 con el pedido como lo quieres y envíalo: reemplazo el anterior.\n\n💡 En el carrito puedes cambiar cantidades o quitar productos antes de enviarlo. También puedes escribirme cómo lo quieres.');
      if (!this.menuYaVisto(to)) await this.menuCartas(to);
    }
    this.programarRecordatorio(to);
  }

  /** Respuesta a "¿Agregar o reemplazar?" / "¿Es adicional?" sobre el último carrito. */
  async usarCarritoNuevo(to, modo) {
    const s = sesion(to);
    if (!s.carritoNuevo?.length) {
      await whatsappService.sendMessage(to, 'No encontré los productos 🤔. Envía el carrito de nuevo, por favor.');
      return;
    }
    if (modo === 'nuevo') s.pedido = null; // pedido nuevo (el anterior ya se envió)
    return this.aplicarCarrito(to, s.carritoNuevo, modo);
  }

  /** ADICIONAL a un pedido ya enviado: mismos datos del Flow, sin domicilio otra vez. */
  async procesarAdicional(to) {
    const s = sesion(to);
    const prev = s.pedido?.datos;
    let items = s.carritoNuevo;
    if (!prev || !items?.length) {
      await whatsappService.sendMessage(to, 'No encontré tu pedido anterior 🤔. Envía el carrito de nuevo y lo tomamos como un pedido nuevo.');
      return;
    }
    // v3.13: un borde adicional solo si el pedido (o el adicional) tiene una pizza de ese tamaño sin borde.
    const previos = (s.productos ?? []).map((i) => ({ ...i, previo: true }));
    const rev = this.revisarBordes([...previos, ...items.map((i) => ({ ...i }))]);
    if (rev.sobran.length) {
      items = rev.lista.filter((i) => !i.previo);
      const b = rev.sobran[0];
      await whatsappService.sendMessage(to, `⚠️ No agregué el *Borde ${b.tipo} (${b.tamano} porciones)*: los bordes van con una pizza del *mismo tamaño* 🍕 y tu pedido no tiene una pizza de ${b.tamano} porciones sin borde.${items.length ? '' : '\nSi quieres, envía la pizza junto con su borde 😊'}`);
      if (!items.length) { s.carritoNuevo = null; return; }
    }
    const { pedidoStr, monto } = this.resumenCarrito(items);
    const datos = { ...prev, recomendacion: [prev.recomendacion, 'ADICIONAL al pedido anterior'].filter(Boolean).join(' · ') };
    this.completeHiring(`➕ ADICIONAL\n${pedidoStr}`, datos, to);   // Google Sheets
    this.completeOrder(items, datos, { adicional: true });          // Loggro (sin domicilio)
    const response = await this.cobrarPedido(to, { monto, datos: prev, domicilioIncluido: true }, `➕ *Adicional:*\n${pedidoStr}`, { adicional: true });
    if (response) await whatsappService.sendMessage(to, response);
    s.pedido.ultimoAt = Date.now();
    s.carritoNuevo = null;
  }

  /** El cliente llenó el Flow (pantalla SUMMARY): el pedido quedó enviado. Lo llama flow.js. */
  pedidoEnviado(numero, data) {
    const s = sesion(numero);
    s.pedido = { ...(s.pedido ?? {}), estado: 'enviado', enviadoAt: Date.now(), ultimoAt: Date.now(), datos: { ...data } };
    s.modoCarrito = null;
    s.ultimaTarjeta = null;
    // v3.11: el próximo pedido vuelve a preguntar entrega y observaciones (las de este ya van en los datos).
    olvidar(numero, 'observaciones', 'obsListas', 'entrega', 'direccion');
    s.dupPendiente = null; s.bordePendiente = null; s.bordePropuesta = null; s.bordeParaPedido = null; // v3.13
    this.cancelarEnvioAuto(numero);
    clearTimeout(temporizadores.get(numero));
    temporizadores.delete(numero);
  }

  async cancelarPedido(to) {
    const s = sesion(to);
    s.pedido = null;
    s.productos = [];
    s.pedidoStr = '';
    s.modoCarrito = null;
    s.carritoNuevo = null;
    olvidar(to, 'observaciones', 'obsListas', 'entrega', 'direccion'); // v3.11
    s.dupPendiente = null; s.bordePendiente = null; s.bordePropuesta = null; s.bordeParaPedido = null; // v3.13
    s.combo = null; s.pizza1 = null; s.pizzaBorrador = null; s.comboLinea = null; s.comboCantidad = null; // v3.18
    s.comboPregunta = null; s.comboJuntar = null; s.opciones = null; s.tarjetasPendientes = null; s.ultimaTarjeta = null;
    this.cancelarEnvioAuto(to); // v3.12
    clearTimeout(temporizadores.get(to));
    temporizadores.delete(to);
    await whatsappService.sendMessage(to, 'Listo, cancelé tu pedido 👍. Cuando quieras, escribe *pedir* y te muestro las cartas.');
  }

  /**
   * Recordatorio del pedido sin terminar: automático (cada RECORDATORIO_PEDIDO_MIN,
   * máx. RECORDATORIO_PEDIDO_MAX veces) o justo después de responderle una pregunta.
   */
  async recordarPedido(to, { automatico = false } = {}) {
    const s = obtenerSesion(to);
    if (!s || !this.pedidoPendiente(to)) return false;
    const p = s.pedido;
    if (!automatico && p.ultimoRecordatorioAt && Date.now() - p.ultimoRecordatorioAt < 60 * 1000) return false; // no repetir en ráfaga
    p.ultimoRecordatorioAt = Date.now();
    if (automatico) p.recordatorios = (p.recordatorios ?? 0) + 1;
    const ultimo = automatico && p.recordatorios >= config.RECORDATORIO_PEDIDO_MAX;
    const cierre = ultimo ? '\n\nSi ya no lo quieres, escribe *cancelar*.' : '';
    if (p.estado === 'confirmar' && p.paso && p.paso !== 'confirmar') {
      // v3.11: seguía en "¿domicilio o recoger?" / "¿alguna observación?": se le vuelve a preguntar.
      await this.pedirConfirmacion(to, { intro: `${automatico ? '⏰ ' : ''}Tu pedido sigue esperando 🛒${cierre ? ` (${cierre.trim()})` : ''}\n\n` });
    } else if (p.estado === 'confirmar') {
      const texto = `${automatico ? '⏰ ' : ''}Tu pedido sigue esperando 🛒\n\n${this.textoResumenPedido(to)}\n\n¿Lo confirmamos?${cierre}`;
      await whatsappService.sendInteractiveButtons(to, texto.slice(0, 1024), BOTONES_CONFIRMAR);
    } else if (config.PEDIDO_SIN_FLOW && (ultimo || p.pidiendo)) {
      // v3.12: último recordatorio (o ya le estábamos pidiendo un dato): sin el formulario.
      await this.recordarSinFlow(to, { automatico, cierre });
    } else {
      await this.menuPedido(to, {
        header: automatico ? '⏰ ¿Seguimos con tu pedido?' : '¿Seguimos con tu pedido? 😊',
        body: `Solo falta que llenes tus datos de entrega y pago. Toca *Pedido* 👇${cierre}`,
      });
      // v3.12: si nos falta algún dato para poder enviarlo sin el formulario, se pregunta aquí mismo.
      if (config.PEDIDO_SIN_FLOW && automatico) {
        const falta = this.faltanSinFlow(to)[0];
        if (falta) await this.pedirDatoSinFlow(to, falta, { intro: 'O si prefieres, respóndeme aquí 👇\n\n' });
      }
    }
    if (automatico) this.programarRecordatorio(to);
    return true;
  }

  // ---------------------------------------------------------------------------
  //  v3.13 · Mismo plato escrito otra vez y elección del plato ("con patacón")
  // ---------------------------------------------------------------------------

  /** Observaciones de elección para estos productos: ["Pechuga Asada con patacón"]. */
  eleccionesDe(t, items) {
    if (!tieneConector(t)) return [];
    const out = [];
    for (const i of items) {
      const alt = eleccionEnTexto(t, opcionesDe(i.id));
      if (alt) out.push(`${i.nombre} ${fraseEleccion(t, alt)}`);
    }
    return out;
  }

  /**
   * "Con patacón", "la pechuga que sea con patacón", "pechuga asada con patacón" (sin pedir otra):
   * la elección de un plato que YA está en el pedido → observación para la cocina. true si la atendió.
   */
  async atenderEleccion(to, t) {
    const s = sesion(to);
    if (!tieneConector(t) || /[¿?]/.test(t) || t.split(/\s+/).length > 14 || this.esPedidoDePizza(normalizar(t))) return false;
    const { items, dudosos } = productosEnTexto(t);
    // "Una pechuga asada con patacón" (con cantidad o verbo de compra) → lo decide pedidoPorTexto
    // ("¿es la misma o quieres otra más?").
    if (items.length && esCompra(t)) return false;
    // "que sea con papas": "Perro Sencillo + Papas" sale por la palabra "papas", que es la elección misma.
    const opcionesPedido = (s.productos ?? []).flatMap((p) => opcionesDe(p.product_retailer_id));
    const nombrados = new Set(items.filter((i) => !eleccionEnTexto(i.nombre, opcionesPedido)).map((i) => String(i.id)));
    // "la pechuga con patacón": "pechuga" es dudoso (Asada o Gratinada) → vale si una de las dos está en el pedido.
    // "una salchipapa con papas": nombra otro plato → no es una elección de la pechuga.
    const enPedido = new Set((s.productos ?? []).map((p) => String(p.product_retailer_id)));
    for (const d of dudosos) {
      if (/^(con|sin|solo con|que sea|que venga|en vez|en lugar)\b/.test(normalizar(d))) continue; // "con patacón"
      const r = resolverPedazo(d);
      const ids = (r.opciones ?? []).map(String).filter((id) => enPedido.has(id));
      if (!ids.length) return false;
      ids.forEach((id) => nombrados.add(id));
    }
    let hits = (s.productos ?? []).filter((p) => !p.nota && eleccionEnTexto(t, opcionesDe(p.product_retailer_id)));
    if (nombrados.size && hits.some((p) => nombrados.has(String(p.product_retailer_id)))) hits = hits.filter((p) => nombrados.has(String(p.product_retailer_id)));
    // Si nombra otro plato que no está en el pedido, no es una elección (es otro pedido).
    if (!hits.length || (nombrados.size && !hits.some((p) => nombrados.has(String(p.product_retailer_id))))) return false;
    const alt = eleccionEnTexto(t, opcionesDe(hits[0].product_retailer_id));
    const frase = fraseEleccion(t, alt);
    const nombres = [...new Set(hits.map((p) => nombrePorId[p.product_retailer_id] ?? p.product_retailer_id))];
    const obs = nombres.length === 1 ? `${nombres[0]} ${frase}` : `${frase.charAt(0).toUpperCase()}${frase.slice(1)} (${nombres.join(', ')})`;
    this.anotarObservaciones(to, [obs]);
    await this.responderObservacion(to, [obs]);
    return true;
  }

  /** "Ya tienes *Pechuga Asada x1* en tu pedido. ¿Es la misma o quieres otra más?" */
  async preguntarDuplicado(to, t, items, repetidos) {
    const s = sesion(to);
    const actual = (id) => (s.productos ?? []).filter((p) => String(p.product_retailer_id) === String(id) && !p.nota).reduce((a, p) => a + (Number(p.quantity) || 0), 0);
    const obs = {};
    for (const i of items) { const alt = tieneConector(t) ? eleccionEnTexto(t, opcionesDe(i.id)) : null; if (alt) obs[i.id] = fraseEleccion(t, alt); }
    const dup = repetidos.map((i) => ({ id: i.id, nombre: i.nombre, cantidad: i.cantidad, actual: actual(i.id) }));
    s.dupPendiente = { items, dup, obs, at: Date.now() };
    const d0 = dup[0];
    const lista = dup.map((d) => `*${d.nombre} x${d.actual}*`).join(', ');
    const mas = d0.cantidad > 1 ? `*${d0.cantidad} más*` : `*otra más*`;
    const nota = dup.filter((d) => obs[d.id]).map((d) => `\n\n📝 Si es la misma, le anoto a la cocina: *${d.nombre} ${obs[d.id]}*.`).join('');
    const botones = [
      { type: 'reply', reply: { id: 'dup_misma', title: 'Es la misma ✅' } },
      { type: 'reply', reply: { id: 'dup_otra', title: (d0.cantidad > 1 ? `Agregar ${d0.cantidad} más ➕` : 'Quiero otra más ➕').slice(0, 20) } },
    ];
    if (dup.length === 1 && d0.cantidad > d0.actual) botones.push({ type: 'reply', reply: { id: 'dup_total', title: `Que sean ${d0.cantidad} en total`.slice(0, 20) } });
    await whatsappService.sendInteractiveButtons(to, `Ya tienes ${lista} en tu pedido 🛒\n¿Es *la misma* o quieres ${mas}?${nota}`.slice(0, 1024), botones);
  }

  /** Respuesta a la pregunta del plato repetido: 'misma' | 'otra' | 'total'. */
  async resolverDuplicado(to, resp) {
    const s = sesion(to);
    const dp = s.dupPendiente;
    s.dupPendiente = null;
    if (!dp || !this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'No encontré un pedido pendiente 🤔. Escríbeme qué quieres pedir o toca *Pedir* 😊'); return; }
    const esDup = (id) => dp.dup.some((d) => String(d.id) === String(id));
    const obs = [];
    const agregar = [];
    for (const i of dp.items) {
      const frase = dp.obs[i.id];
      if (!esDup(i.id)) { agregar.push(i); if (frase) obs.push(`${i.nombre} ${frase}`); continue; }
      if (resp === 'otra') { agregar.push(i); if (frase) obs.push(`${i.cantidad > 1 ? `Las ${i.cantidad}` : 'La'} ${i.nombre} adicional ${frase}`); }
      else if (frase) obs.push(`${i.nombre} ${frase}`);
    }
    if (obs.length) this.anotarObservaciones(to, obs);
    const aItem = (i) => ({ product_retailer_id: i.id, quantity: i.cantidad, item_price: i.precio, currency: 'COP' });
    if (resp === 'total') {
      const lista = (s.productos ?? []).map((p) => {
        const d = dp.dup.find((x) => String(x.id) === String(p.product_retailer_id));
        return d && !p.nota ? { ...p, quantity: d.cantidad } : { ...p };
      });
      return this.aplicarCarrito(to, [...lista, ...agregar.map(aItem)], 'reemplazar');
    }
    if (agregar.length) { s.modoCarrito = 'agregar'; return this.recibirCarrito(to, { product_items: agregar.map(aItem) }); }
    if (obs.length) return this.responderObservacion(to, obs);
    if (s.pedido?.estado === 'datos') {
      await whatsappService.sendMessage(to, '👌 Listo, tu pedido sigue igual.');
      return this.menuPedido(to, { header: '¿Seguimos con tu pedido? 😊', body: 'Solo falta que llenes tus datos de entrega y pago. Toca *Pedido* 👇' });
    }
    return this.pedirConfirmacion(to, { intro: '👌 Listo, tu pedido sigue igual.\n\n' });
  }

  // ---------------------------------------------------------------------------
  //  v3.13 · Bordes: siempre con una pizza del mismo tamaño
  // ---------------------------------------------------------------------------
  //
  //  · Carrito o texto con borde y sin pizza → no entra el borde: "¿De qué sabor quieres tu pizza de
  //    6 porciones con borde de queso?" + carta de ese tamaño (s.bordePendiente). Cuando llega la
  //    pizza de ese tamaño (carrito o texto) se le pone el borde; mientras tanto se insiste.
  //  · Borde de otro tamaño que la pizza (pizza de 8 + borde de 4) → no entra; se ofrece el borde
  //    del tamaño de la pizza (s.bordePropuesta → "Sí, ponerlo" / "Sin borde").
  //  · Más bordes que pizzas de ese tamaño → sobran y se trata igual.

  bordePendienteVigente(to) {
    const s = sesion(to);
    const b = s.bordePendiente;
    if (b && Date.now() - b.at < 30 * 60000) return b;
    s.bordePendiente = null;
    return null;
  }

  /** Separa los bordes que no tienen pizza del mismo tamaño. → { lista, sobran: [{tipo,tamano,cantidad}], libres: {tamaño: n} } */
  revisarBordes(lista) {
    const pizzas = {};
    const bordes = {};
    for (const i of lista) {
      const t = tamanoDePizza(i);
      if (t) pizzas[t] = (pizzas[t] ?? 0) + (Number(i.quantity) || 1);
      const b = bordeDeId(i.product_retailer_id);
      if (b) bordes[b.tamano] = (bordes[b.tamano] ?? 0) + (Number(i.quantity) || 1);
    }
    const limpia = lista.map((i) => ({ ...i }));
    const sobran = [];
    for (const [tam, n] of Object.entries(bordes)) {
      let exceso = n - (pizzas[tam] ?? 0);
      for (let k = limpia.length - 1; k >= 0 && exceso > 0; k -= 1) { // se quitan primero los últimos que llegaron
        const b = bordeDeId(limpia[k].product_retailer_id);
        if (!b || String(b.tamano) !== String(tam)) continue;
        const quita = Math.min(exceso, Number(limpia[k].quantity) || 1);
        limpia[k].quantity = (Number(limpia[k].quantity) || 1) - quita;
        exceso -= quita;
        sobran.push({ tipo: b.tipo, tamano: b.tamano, cantidad: quita });
      }
    }
    const final = limpia.filter((i) => Number(i.quantity) > 0);
    const libres = {};
    for (const [tam, n] of Object.entries(pizzas)) {
      const usados = final.filter((i) => String(bordeDeId(i.product_retailer_id)?.tamano) === String(tam)).reduce((a, i) => a + (Number(i.quantity) || 1), 0);
      if (n - usados > 0) libres[tam] = n - usados;
    }
    return { lista: final, sobran, libres };
  }

  /** Pizza que llega (carrito o texto) y había un borde esperando: se le pone (o se ofrece si es de otro tamaño). */
  ponerBordePendiente(to, items) {
    const s = sesion(to);
    const bp = this.bordePendienteVigente(to);
    if (!bp) return items;
    const pizzas = items.filter((i) => tamanoDePizza(i));
    if (!pizzas.length) return items;
    s.bordePendiente = null;
    if (items.some((i) => bordeDeId(i.product_retailer_id))) return items; // ya trae su borde
    const tam = pizzas.some((i) => tamanoDePizza(i) === bp.tamano) ? bp.tamano : (bp.tamano ?? tamanoDePizza(pizzas[0]));
    const cuantas = pizzas.filter((i) => tamanoDePizza(i) === tam).reduce((a, i) => a + (Number(i.quantity) || 1), 0) || 1;
    if (!bp.tipo) { s.bordeParaPedido = { tamano: tamanoDePizza(pizzas[0]), cantidad: 1 }; s.preguntarTipoBorde = true; return items; }
    const item = bordeItem(bp.tipo, tam, Math.min(bp.cantidad || 1, cuantas));
    return item ? [...items, item] : items; // si es de otro tamaño, revisarBordes lo cambia por una propuesta
  }

  /** Bordes que no pudieron entrar: propuesta del tamaño correcto o pedir la pizza. */
  async problemaBorde(to, sobran, libres) {
    const s = sesion(to);
    const b = sobran[0];
    const tamLibre = Object.keys(libres).map(Number).find((t) => libres[t] > 0);
    if (tamLibre) {
      const cantidad = Math.min(b.cantidad, libres[tamLibre]);
      const precio = precioBorde(b.tipo, tamLibre);
      s.bordePropuesta = { tipo: b.tipo, tamano: tamLibre, cantidad, at: Date.now() };
      await whatsappService.sendInteractiveButtons(to, `⚠️ El borde debe ser del *mismo tamaño* de la pizza 🍕\nTu pizza es de *${tamLibre} porciones* y el borde es de *${b.tamano} porciones*, así que no lo agregué.\n\n¿Le pongo el *Borde ${b.tipo} (${tamLibre} porciones)*${precio ? ` (${cop(precio)})` : ''}?`.slice(0, 1024), [
        { type: 'reply', reply: { id: 'bd_si', title: 'Sí, ponerlo ✅' } },
        { type: 'reply', reply: { id: 'bd_no', title: 'Sin borde ✖️' } },
      ]);
      return;
    }
    s.bordePendiente = { tipo: b.tipo, tamano: b.tamano, cantidad: b.cantidad, at: Date.now() };
    s.pizzaBorrador = { sabor: null, tamano: b.tamano, borde: { pide: true, tipo: b.tipo }, cantidad: 1, at: Date.now() };
    this.notarPizza(to, { tamano: b.tamano });
    if (this.pedidoPendiente(to)) s.modoCarrito = 'agregar';
    await this.insistirBorde(to, { carta: true });
  }

  /** "Los bordes van con una pizza del mismo tamaño. ¿De qué sabor quieres tu pizza de 6 porciones con borde de queso?" */
  async insistirBorde(to, { carta = false } = {}) {
    const b = this.bordePendienteVigente(to);
    if (!b) return;
    const borde = b.tipo ? `*borde de ${b.tipo.toLowerCase()}*` : '*borde*';
    const tam = b.tamano ? ` de *${b.tamano} porciones*` : '';
    const texto = `🍕 Los bordes no se venden solos: van con una pizza del mismo tamaño.\n¿De qué *sabor* quieres tu pizza${tam} con ${borde}?${b.tamano ? '' : ' ¿Y de cuántas porciones?'}\n\nElígela en la carta 👇 o escríbeme el sabor (Ej. _hawaiana_).`;
    await whatsappService.sendInteractiveButtons(to, texto.slice(0, 1024), [
      { type: 'reply', reply: { id: 'bd_ver', title: `Ver pizzas${b.tamano ? ` de ${b.tamano}` : ''} 🍕`.slice(0, 20) } },
      { type: 'reply', reply: { id: 'bd_no', title: 'Sin borde ✖️' } },
    ]);
    if (carta) await this.mostrarCartaPizzas(to, { tamano: b.tamano ?? null, conBebidas: false });
  }

  /** "con borde de queso" escrito sin sabor: a la pizza del pedido o se pide la pizza. */
  async bordePorTexto(to, { tipo = null, tamano = null, cantidad = 1 } = {}) {
    const s = sesion(to);
    const { libres } = this.pedidoPendiente(to) ? this.revisarBordes(s.productos ?? []) : { libres: {} };
    const tamLibres = Object.keys(libres).map(Number);
    if (tamLibres.length) {
      // Hay pizzas sin borde en el pedido: se le pone (si dijo otro tamaño, revisarBordes lo propone bien).
      const tam = tamano ?? tamLibres[0];
      if (!tipo) { s.bordeParaPedido = { tamano: tamLibres.includes(tam) ? tam : tamLibres[0], cantidad: 1 }; return this.preguntarBorde(to, s.bordeParaPedido.tamano); }
      const item = bordeItem(tipo, tam, Math.min(cantidad || 1, libres[tam] ?? 1));
      if (item) return this.aplicarCarrito(to, [item], 'agregar');
    }
    s.bordePendiente = { tipo, tamano, cantidad: cantidad || 1, at: Date.now() };
    s.pizzaBorrador = { sabor: null, tamano, borde: { pide: true, tipo }, cantidad: 1, at: Date.now() };
    if (tamano) this.notarPizza(to, { tamano });
    if (this.pedidoPendiente(to)) s.modoCarrito = 'agregar';
    return this.insistirBorde(to, { carta: true });
  }

  async bordePropuestaSi(to) {
    const s = sesion(to);
    const bp = s.bordePropuesta;
    s.bordePropuesta = null;
    const item = bp ? bordeItem(bp.tipo, bp.tamano, bp.cantidad) : null;
    if (!item) return this.bordeNo(to);
    return this.aplicarCarrito(to, [item], this.pedidoPendiente(to) ? 'agregar' : 'nuevo');
  }

  /** "Sin borde": se olvida el borde y sigue el pedido. */
  async bordeNo(to) {
    const s = sesion(to);
    s.bordePropuesta = null;
    s.bordePendiente = null;
    s.bordeParaPedido = null;
    if (s.pizzaBorrador?.borde) s.pizzaBorrador.borde = { pide: false, tipo: null };
    if (!this.pedidoPendiente(to)) { await whatsappService.sendMessage(to, 'Listo 👌 ¿Qué pizza te gustaría? Escríbeme el sabor y el tamaño, o toca *Pedir* 😊'); return; }
    if (await this.comboPreguntarCarrito(to)) return;
    return this.pedirConfirmacion(to);
  }

  // ---------------------------------------------------------------------------
  //  v3.12 · Pedido sin el formulario (clientes que no abren el Flow)
  // ---------------------------------------------------------------------------
  //
  //  Confirmó el pedido → Flow → 1er recordatorio (Flow + "o respóndeme aquí" con lo que falte) →
  //  último recordatorio:
  //    · con nombre, entrega y pago → resumen con los datos + "Enviar así ✅ / Llenar formulario 📝" y
  //      "si en N min no lo llenas, lo enviamos así" → a los N min se envía solo;
  //    · si falta algo → se pide por el chat (botones de pago, "¿a nombre de quién?") y, apenas
  //      responde lo último, el pedido se envía.
  //  El celular sale del número de WhatsApp. Si después llena el formulario, no se repite la comanda.

  /** Datos del pedido como los manda el Flow, armados con lo que el cliente dijo en el chat. */
  datosSinFlow(to) {
    const s = sesion(to);
    const d = datosDe(to);
    const parcial = s.pedido?.flowParcial ?? {}; // si alcanzó a llenar la 1ª pantalla del formulario
    const entrega = esDomicilio(parcial) ? 'domicilio' : (parcial.address || parcial.paradonde) ? 'restaurante' : d.entrega;
    const data = {
      name: String(parcial.name || d.nombre || d.nombrePerfil || '').trim(), // v3.16: o el del perfil de WhatsApp
      phone: String(parcial.phone || this.celularDe(to)).trim(), // v3.16: nunca el BSUID de un @usuario
      address: ['domicilio', 'restaurante'].includes(entrega) ? entrega : '',
      paradonde: ['domicilio', 'restaurante'].includes(entrega) ? entrega : '',
      pago: PAGOS.includes(parcial.pago) ? parcial.pago : PAGOS.includes(d.pago) ? d.pago : '',
      recomendacion: String(parcial.recomendacion || '').trim(),
      porChat: true,
    };
    if (entrega === 'domicilio' && d.direccion) data.direccion = d.direccion;
    return this.conObservaciones(to, data);
  }

  /**
   * Lo que falta para enviar el pedido sin el formulario: 'entrega' | 'pago' | 'nombre' | 'celular'.
   * La dirección no se pide: la pide el domiciliario. v3.16: el nombre sale del perfil de WhatsApp y el
   * celular de su número; solo se pregunta si no hay (perfil sin nombre o cliente con @usuario).
   */
  faltanSinFlow(to) {
    const d = this.datosSinFlow(to);
    return [!d.address && 'entrega', !d.pago && 'pago', !d.name && 'nombre', !d.phone && 'celular'].filter(Boolean);
  }

  /** v3.16: celular del cliente: el que escribió en el chat o su número de WhatsApp ('' si escribe con @usuario / BSUID). */
  celularDe(to) {
    const d = datosDe(to);
    if (d.celular) return d.celular;
    const raw = String(to ?? '');
    const tel = telefonoLocal(raw);
    if (/[a-z.]/i.test(raw) || tel.length < 10 || tel.length > 15) return '';
    return tel;
  }

  /** Pregunta un dato por el chat (botones de entrega o pago; el nombre se escribe). */
  async pedirDatoSinFlow(to, dato, { intro = '' } = {}) {
    const p = sesion(to).pedido;
    if (p) p.pidiendo = dato;
    if (dato === 'entrega') return whatsappService.sendInteractiveButtons(to, `${intro}¿Tu pedido es para *domicilio* o para *recoger* en el restaurante?`.slice(0, 1024), BOTONES_ENTREGA.slice(0, 2));
    if (dato === 'pago') return whatsappService.sendInteractiveButtons(to, `${intro}¿Cómo vas a pagar? 💳`.slice(0, 1024), BOTONES_PAGO);
    if (dato === 'celular') return whatsappService.sendMessage(to, `${intro}¿A qué *número de celular* te podemos llamar para la entrega? 📱`);
    return whatsappService.sendMessage(to, `${intro}¿A nombre de quién va el pedido? ✍️`);
  }

  /** Último recordatorio (o pregunta repetida) sin el formulario. */
  async recordarSinFlow(to, { automatico = false, cierre = '' } = {}) {
    const p = sesion(to).pedido;
    const falta = this.faltanSinFlow(to)[0];
    const ante = `${automatico ? '⏰ ' : ''}Tu pedido sigue esperando 🛒\n\n`;
    if (falta) {
      await this.pedirDatoSinFlow(to, falta, { intro: `${ante}Si prefieres no llenar el formulario, respóndeme aquí y envío tu pedido 😊\n\n` });
      return;
    }
    if (!automatico && !p?.pidiendo) return;
    const min = config.RECORDATORIO_PEDIDO_MIN;
    await whatsappService.sendInteractiveButtons(to, `${automatico ? '⏰ ' : ''}Aún no has llenado el formulario 📝. Tenemos estos datos:\n\n${this.textoDatosSinFlow(to)}\n\nSi en *${min} minutos* no llenas el formulario, enviamos tu pedido así a la cocina 👨‍🍳 (o toca *Enviar así* ahora).${cierre}`.slice(0, 1024), BOTONES_SIN_FLOW);
    if (automatico) this.programarEnvioAuto(to);
  }

  /** Resumen con los datos que se van a enviar. */
  textoDatosSinFlow(to) {
    const s = sesion(to);
    const d = this.datosSinFlow(to);
    const sub = Number(s.datosPedido?.monto || 0);
    const total = sub + valorDomicilio(d);
    return [
      `*Tu pedido* 🛒`, '', s.pedidoStr, '',
      `*Total: ${cop(total)}*${valorDomicilio(d) ? ` (con domicilio)` : ''}`,
      `👤 ${d.name}`,
      `📱 ${d.phone}`,
      esDomicilio(d) ? `🛵 A domicilio${d.direccion ? ` (${d.direccion})` : ''}` : '🏠 Recoges en el restaurante',
      `💳 ${TEXTO_PAGO[d.pago] ? `Pagas ${TEXTO_PAGO[d.pago]}` : d.pago}`,
      ...(d.recomendacion ? [`📝 ${d.recomendacion}`] : []),
    ].join('\n');
  }

  /** Respondió un dato por el chat: pregunta el siguiente o envía el pedido. */
  async completarSinFlow(to) {
    const p = sesion(to).pedido;
    if (!this.pedidoPendiente(to) || p?.estado !== 'datos') return this.recordarPedido(to);
    const falta = this.faltanSinFlow(to)[0];
    if (falta) return this.pedirDatoSinFlow(to, falta);
    return this.enviarPedidoSinFlow(to);
  }

  /** Envía el pedido con los datos del chat: Sheets, comanda en Loggro, aviso a NOTIFY_NUMBERS y cobro. */
  async enviarPedidoSinFlow(to, { automatico = false } = {}) {
    const s = sesion(to);
    const p = s.pedido;
    this.cancelarEnvioAuto(to);
    if (!this.pedidoPendiente(to) || p?.estado !== 'datos') return false;
    if (this.faltanSinFlow(to).length) { await this.completarSinFlow(to); return false; }
    if (!isWithinBusinessHours() && to !== '573161763710') {
      await whatsappService.sendMessage(to, `🌙 Ya cerramos y tu pedido no alcanzó a enviarse a la cocina 😔. Recibimos pedidos ${negocio.horarioTexto()}.`);
      return false;
    }
    const data = this.datosSinFlow(to);
    const resumen = this.textoDatosSinFlow(to);
    s.datosPedido = { ...(s.datosPedido ?? {}), datos: data };
    this.completeHiring(s.pedidoStr, data, to);  // Google Sheets
    this.completeOrder(s.productos, data);        // comanda en Loggro
    this.pedidoEnviado(to, data);
    s.pedido.porChat = true;
    console.log(`[pedido] ${to}: enviado sin formulario (${automatico ? 'automático' : 'respondió por el chat'})`);
    await whatsappService.sendMessage(to, `✅ ${automatico ? 'Como no llenaste el formulario, enviamos' : 'Listo, enviamos'} tu pedido a la cocina con estos datos:\n\n${resumen}`.slice(0, 4096));
    await this.respFlow(to, 'SUMMARY', null, s.datosPedido, s.pedidoStr); // domicilio, aviso al negocio, QR o cuentas
    return true;
  }

  /** "Si en N minutos no lo llenas, lo enviamos así". */
  programarEnvioAuto(to) {
    this.cancelarEnvioAuto(to);
    const p = obtenerSesion(to)?.pedido;
    if (!p) return;
    const t = setTimeout(() => {
      autoEnvios.delete(to);
      if (obtenerSesion(to)?.pedido !== p) return; // cambió el pedido
      this.enviarPedidoSinFlow(to, { automatico: true }).catch((error) => {
        console.error('[pedido] no se pudo enviar el pedido sin formulario:', error.message);
        reportarFalla(error, { to, step: 'enviar el pedido sin formulario' });
      });
    }, config.RECORDATORIO_PEDIDO_MIN * 60 * 1000);
    t.unref?.();
    autoEnvios.set(to, t);
  }

  cancelarEnvioAuto(to) {
    clearTimeout(autoEnvios.get(to));
    autoEnvios.delete(to);
  }

  // ===========================================================================
  //  v3.14 · Confirmación por texto y lista de cartas una sola vez por turno
  // ===========================================================================

  /**
   * "confirmo", "así está bien", "envíalo", "hagan el pedido"… (pedidoTexto.esConfirmacion).
   * Con el pedido pendiente se envía YA sin el formulario (Sheets, Loggro, aviso a NOTIFY_NUMBERS y
   * cobro) con lo que el cliente dio en el chat: domicilio o recoger, pago y nombre (del perfil de
   * WhatsApp o escrito); el celular sale de su número. Si falta algo, se le pide aquí mismo y el pedido
   * sale apenas lo responda. Nunca pasa por la IA (que podía contestar "¡Pedido confirmado!" sin que el
   * pedido llegara a la cocina).
   */
  async confirmarPorTexto(to, t) {
    const s = sesion(to);
    const p = s.pedido;
    if (!this.pedidoPendiente(to)) {
      const enviado = p?.estado === 'enviado' && Date.now() - (p.ultimoAt ?? p.enviadoAt ?? 0) < 3 * 3600 * 1000;
      await whatsappService.sendMessage(to, enviado
        ? `Tu pedido ya está en la cocina 👨‍🍳✅\n\n${s.pedidoStr}`
        : 'Aún no tengo un pedido tuyo para confirmar 🤔. Escríbeme qué quieres pedir (Ej. _una salchipapa especial y una coca cola_) o envía tu carrito 🛒 😊');
      return true;
    }
    // Lo que venga en el mismo mensaje: "confirmo, pago en efectivo", "confirmo, sin cebolla".
    const anotados = datosEnTexto(t);
    if (Object.keys(anotados).length) recordar(to, anotados);
    const { observaciones } = observacionesEnTexto(t);
    if (observaciones.length) this.anotarObservaciones(to, observaciones);
    recordar(to, { obsListas: true }); // confirmar = no hay más observaciones
    this.cancelarEnvioAuto(to);
    if (!config.PEDIDO_SIN_FLOW) {
      // Sin el envío por chat: como el botón "Confirmar pedido" (se abre el formulario).
      if (p.estado === 'confirmar' && p.paso !== 'confirmar') return this.pedirConfirmacion(to);
      return p.estado === 'confirmar' ? this.confirmarPedido(to) : this.menuPedido(to);
    }
    p.estado = 'datos';
    p.porTexto = true;
    const faltan = this.faltanSinFlow(to);
    if (faltan.length) {
      const NOMBRES = { entrega: 'si es a domicilio o para recoger', pago: 'cómo vas a pagar', nombre: 'tu nombre', celular: 'tu número de celular' };
      const lista = faltan.map((f) => NOMBRES[f]);
      const texto = lista.length > 1 ? `${lista.slice(0, -1).join(', ')} y ${lista.at(-1)}` : lista[0];
      await this.pedirDatoSinFlow(to, faltan[0], { intro: `¡Perfecto! 👌 Para enviar tu pedido a la cocina solo me falta saber ${texto}.\n\n` });
      this.programarRecordatorio(to);
      return true;
    }
    await this.enviarPedidoSinFlow(to);
    return true;
  }

  /** v3.14: ¿ya vio la lista de cartas en este turno? (la primera vez la marca como vista y responde false). */
  menuYaVisto(to) {
    const s = sesion(to);
    const turno = turnoActual() ?? 'fuera';
    if (s.menuTurno === turno) return true;
    s.menuTurno = turno;
    return false;
  }

  /**
   * v3.14: "Pedir" (botón o texto) y "carta" sin PDF. La lista "¿Qué se te antoja hoy?" sale una sola vez
   * por turno, como la bienvenida; las siguientes veces no se repite (el cliente se perdía de su pedido):
   * se le pregunta qué más quiere.
   */
  async menuPrincipal(to) {
    if (!this.menuYaVisto(to)) return this.menuCartas(to);
    return this.ofrecerMas(to);
  }

  /**
   * v3.14: "¿Qué más quieres agregar?" sin repetir la lista. El cliente escribe lo que quiere ("una
   * gaseosa", "una malteada") y ve solo esas opciones (carrusel o la carta de esa categoría).
   */
  async ofrecerMas(to) {
    const s = sesion(to);
    const pendiente = this.pedidoPendiente(to);
    if (pendiente) s.modoCarrito = 'agregar'; // el próximo carrito se suma
    const texto = pendiente
      ? `¿Dime qué más quieres agregar? ✍️ Escríbemelo (Ej. _una gaseosa_, _una michelada_, etc.) y te muestro las opciones 😊`
      : '¿Qué se te antoja? 😋 Escríbeme el plato o lo que buscas (Ej. _salchipapa_, _pizza de 8_, _una malteada_) y te muestro las opciones.';
    const botones = [{ type: 'reply', reply: { id: 'si', title: 'Bebidas y postres' } }];
    botones.push(pendiente
      ? { type: 'reply', reply: { id: 'ped_seguir', title: 'Seguir con mi pedido' } }
      : { type: 'reply', reply: { id: 'ver_carta', title: 'Ver las cartas 📄' } });
    await whatsappService.sendInteractiveButtons(to, texto.slice(0, 1024), botones);
  }

  /** flow.js (pantalla DETAILS): lo que alcanzó a llenar, por si no confirma el resumen. */
  flowParcial(numero, data) {
    const p = obtenerSesion(numero)?.pedido;
    if (p && p.estado === 'datos' && data) p.flowParcial = { ...data };
  }

  /** flow.js (pantalla SUMMARY): ¿el pedido ya se envió por el chat? Entonces no se repite la comanda. */
  flowTardio(numero) {
    const p = obtenerSesion(numero)?.pedido;
    if (!p?.porChat || p.estado !== 'enviado') return false;
    p.flowTardio = true;
    return true;
  }

  /** "Me llamo Ana María", "a nombre de Brayan", "Ana" → "Ana María" / "Brayan" (o '' si no parece un nombre). */
  nombreEnTexto(texto) {
    let t = nombreLimpio(String(texto ?? '').replace(/^(hola|buenas)[,!.\s]*/i, ''));
    t = t.replace(/^(me llamo|mi nombre es|soy|a nombre de|al nombre de|nombre|es para|para)\s+/i, '').trim();
    const n = normalizar(t);
    const palabras = n.split(/\s+/).filter(Boolean);
    if (!palabras.length || palabras.length > 5 || n.length > 40) return '';
    // (Sin hablaDePlatos: "María" o "Mariana" se parecen a nombres de platos; sí se descarta un pedido: "una salchipapa".)
    if (/[¿?]/.test(String(texto)) || /^(cuanto|cuanta|que|como|donde|cuando|cual|por que|porque|a que|hay|tienen|y el)\b/.test(n)) return '';
    if (/\d/.test(t) || esConfirmacion(t, { debil: true }) || sinObservaciones(t) || esCancelar(t) || esCortesia(t) || esCompra(t) || this.esPedidoDePizza(n) || Object.keys(datosEnTexto(t)).length) return '';
    if (/^(si|no|ok|listo|gracias|hola|buenas|buenos dias|buenas tardes|buenas noches|domicilio|recoger|efectivo|transferencia|nequi|qr|cancelar|asesor|menu|carta|pedido)$/.test(n)) return '';
    return t.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  }

  /** Programa el próximo recordatorio (o lo cancela si ya no hace falta). */
  programarRecordatorio(to) {
    clearTimeout(temporizadores.get(to));
    temporizadores.delete(to);
    const s = obtenerSesion(to);
    if (!this.pedidoPendiente(to) || (s.pedido.recordatorios ?? 0) >= config.RECORDATORIO_PEDIDO_MAX) return;
    const t = setTimeout(() => {
      temporizadores.delete(to);
      this.recordarPedido(to, { automatico: true }).catch((error) => {
        console.error('[pedido] no se pudo enviar el recordatorio:', error.message);
        reportarFalla(error, { to, step: 'recordatorio del pedido pendiente' });
      });
    }, config.RECORDATORIO_PEDIDO_MIN * 60 * 1000);
    t.unref?.();
    temporizadores.set(to, t);
  }

  /** El cliente escribió: el recordatorio se cuenta desde ahora (no se le interrumpe mientras habla). */
  tocarSeguimiento(to) {
    if (temporizadores.has(to)) this.programarRecordatorio(to);
  }

  // ===========================================================================
  //  v3.7 / v3.8 · Pizzas: de un sabor por texto y combinadas (2 o 3 sabores)
  // ===========================================================================
  //
  //  JERARQUÍA de lo que escribe el cliente (de mayor a menor prioridad):
  //    1. Palabras clave de siempre: carta, menú, asesor, ubicación, ayuda, reservar, cancelar.
  //       "carta" en cualquier momento muestra la carta (y suelta la pizza que estaba armando);
  //       "carta de pizzas" / "qué sabores hay" muestra las pizzas y deja la combinación en espera.
  //    2. Si está armando una pizza (s.combo / s.pizza1): SOLO se toma lo que se entiende
  //       (sabores, tamaño, porciones por sabor, borde, "un solo sabor", sí / no). Lo demás
  //       sigue al flujo normal (otros platos, preguntas a la IA…): nunca "no encontré ese sabor".
  //    3. Pizzas por texto:
  //       · pide combinar ("mitad…", "2 sabores", dos sabores) → se arma la combinada;
  //       · primera vez que habla de pizzas → SOLO se muestran las coincidencias (carta de pizzas,
  //         carta del tamaño o la tarjeta del sabor), sin preguntar nada;
  //       · ya vio las pizzas y escribe su preferencia ("deseo una hawaiana") → "¿un solo sabor
  //         o combinada?"; un solo sabor → el bot la agrega al pedido (pregunta el tamaño si falta).
  //    4. Carrito con pizzas → "¿Deseas combinar las porciones?" antes de "¿Está todo bien?".
  //
  //  Estado: s.combo  = { paso, tamano, sabores, porciones, nSabores, borde, cantidad, origen, linea, at }
  //          s.pizza1 = { paso, sabor, tamano, borde, cantidad, at }   (pizza de un solo sabor por texto)
  //          s.pizzaBorrador = { sabor, tamano, borde, cantidad, at }   (lo último que dijo de su pizza)

  /** ¿El texto habla de pizzas (aunque no diga "pizza")? */
  esPedidoDePizza(lower) {
    return hablaDePizza(lower);
  }

  /** Borrador reciente (30 min) de lo que el cliente dijo de su pizza. */
  borradorPizza(s) {
    const b = s.pizzaBorrador;
    if (b && Date.now() - (b.at ?? 0) < 30 * 60000) return b;
    // v3.9: si pasaron más de 30 min, la memoria del turno todavía recuerda su pizza (si no se agregó).
    const m = s.memoria?.turno === turnoDeMemoria() ? s.memoria.datos?.pizza : null;
    return m && !m.agregada ? m : null;
  }

  /**
   * v3.9: anota en la memoria del turno lo que el cliente dijo de su pizza
   * ({ sabor, tamano, borde, cantidad, decision: 'uno' | 'combinar', agregada }).
   * Así no se le vuelve a preguntar lo que ya respondió (p. ej. "un solo sabor").
   */
  notarPizza(to, patch) {
    const previo = datosDe(to).pizza ?? {};
    // Si cambió de sabor, la decisión anterior no aplica (salvo que la diga de nuevo).
    const cambia = patch.sabor && previo.sabor && patch.sabor !== previo.sabor;
    const limpio = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null));
    const nueva = { ...(cambia ? { decision: previo.decision === 'uno' && !previo.sabor ? 'uno' : undefined } : previo), ...limpio, at: Date.now() };
    recordar(to, { pizza: nueva });
    return nueva;
  }

  /** ¿Ya dijo hoy que esta pizza (sabor/id) la quiere de un solo sabor? */
  yaDecidioUnSolo(to, id) {
    const d = datosDe(to);
    if ((d.pizzasOk ?? []).includes(String(id))) return true;
    const info = PIZZA_POR_ID.get(String(id));
    return d.pizza?.decision === 'uno' && (!d.pizza.sabor || d.pizza.sabor === info?.sabor);
  }

  /** ¿Ya le mostramos pizzas en esta conversación (últimas 2 h)? */
  yaVioPizzas(s) {
    return Boolean(s.vioPizzasAt && Date.now() - s.vioPizzasAt < 2 * 3600 * 1000);
  }

  /** Carta de pizzas (todas, o las de un tamaño). */
  async mostrarCartaPizzas(to, { tamano = null, conBebidas = true } = {}) {
    const s = sesion(to);
    s.vioPizzasAt = Date.now();
    if (!tamano || !CATALOGOS[`pizzas_${tamano}`]) {
      if (conBebidas) return this.handleMenuOption(to, 'cat:pizzas');
      if (!config.VARIANTES_META) return this.menuPizzas(to);
      return this.menuCarta(to, 'pizzas_4', { header: "Pizzas Black's 🍕 · elige el tamaño en cada una" });
    }
    const enviado = await this.menuCarta(to, `pizzas_${tamano}`, { header: `Pizzas de ${tamano} porciones 🍕` });
    if (enviado && conBebidas) await this.botonSi(to);
  }

  /** Entrada desde el texto del cliente (lo llama responderTexto). Devuelve true si lo atendió. */
  async atenderPizzaTexto(from, t, { pregunta, pideProducto }) {
    const s = sesion(from);
    const lower = normalizar(t);
    const leido = leerPedidoPizza(t);
    const b = this.borradorPizza(s);
    // Pregunta de detalle ("¿la hawaiana trae piña?", "¿cuánto vale la mexicana?") → IA + tarjetas, como siempre.
    // (isQuestion marca "queso" como pregunta porque contiene "que": aquí se mira si de verdad pregunta.)
    const detalle = /\b(trae|traen|lleva|llevan|ingredientes?|contiene|demora|tarda|cuanto|precio|vale|recomiend)/.test(lower);
    const preguntaReal = /[¿?]/.test(t) || /^(que|cual|cuales|como|cuanto|cuanta|cuando|donde|por que|tiene|tienen|trae|lleva)\b/.test(lower);
    if (detalle && !esPeticionDeProducto(t)) return false;
    if (preguntaReal && !esPeticionDeProducto(t) && !leido.combinar && !leido.unSolo) return false;

    const tamano = leido.tamano ?? b?.tamano ?? null;
    const borde = leido.borde.pide ? leido.borde : (b?.borde ?? { pide: false, tipo: null });
    const sabores = leido.sabores.length ? leido.sabores : (b?.sabor ? [b.sabor] : []);

    // 1. Pidió combinar (o nombró 2+ sabores): se arma de una vez.
    if (leido.combinar || leido.nSabores) {
      await this.iniciarCombo(from, { tamano, sabores, ambiguos: leido.ambiguos, porciones: leido.porciones, nSabores: leido.nSabores, borde, cantidad: leido.cantidad, origen: 'texto' });
      return true;
    }
    // 2. "un solo sabor hawaiana": directo al pedido (pregunta el tamaño si falta).
    if (leido.unSolo && sabores.length) {
      await this.iniciarPizza1(from, { sabor: sabores[0], tamano, borde, cantidad: leido.cantidad });
      return true;
    }
    // 3. Nombró UN sabor (o, v3.9, solo el tamaño de la pizza que ya había dicho: "de cuatro porciones").
    const soloTamano = !leido.sabores.length && !leido.ambiguos.length && leido.tamano && b?.sabor;
    if ((leido.sabores.length === 1 && !leido.ambiguos.length) || soloTamano) {
      const sabor = soloTamano ? b.sabor : leido.sabores[0];
      // v3.9: ya dijo hoy "un solo sabor" (para esta pizza o sin decir cuál) y sabemos el tamaño → directo al pedido.
      const d = datosDe(from).pizza;
      if (d?.decision === 'uno' && (!d.sabor || d.sabor === sabor) && tamano) {
        await this.iniciarPizza1(from, { sabor, tamano, borde, cantidad: leido.cantidad });
        return true;
      }
      s.pizzaBorrador = { sabor, tamano, borde, cantidad: leido.cantidad, at: Date.now() };
      this.notarPizza(from, { sabor, tamano, borde, cantidad: leido.cantidad });
      if (!this.yaVioPizzas(s) && !soloTamano) {
        // Primera vez: solo la tarjeta del sabor (en el tamaño que dijo). Sin preguntas.
        s.vioPizzasAt = Date.now();
        const tarjeta = tarjetaPizza(sabor, tamano);
        // v3.17: la tarjeta solo si pidió verla ("muéstrame la hawaiana"); si no, directo a "¿un solo sabor o combinada?".
        if (tarjeta && !quiereVerFotos(from, t)) { await this.preguntarSencillaOCombinada(from); return true; }
        // (No se pasa el texto: "de 8" son porciones, no la cantidad que lee enviarTarjetas.)
        if (tarjeta && await enviarTarjetas(from, [tarjeta], leido.cantidad > 1 ? `${leido.cantidad} pizzas` : '', { forzar: true })) return true;
        return this.mostrarCartaPizzas(from, { tamano }), true;
      }
      // Ya vio las pizzas y ahora dice cuál quiere: ¿un solo sabor o combinada?
      await this.preguntarSencillaOCombinada(from);
      return true;
    }
    // v3.13: borde sin sabor ("6 porciones con bordes de queso", "agrégale borde de queso"): a la pizza del
    // pedido (mismo tamaño) o, si no hay pizza, se pregunta el sabor (no se vende el borde solo).
    if (leido.borde.pide && !leido.sabores.length && !leido.ambiguos.length) {
      await this.bordePorTexto(from, { tipo: leido.borde.tipo, tamano: leido.tamano ?? b?.tamano ?? null, cantidad: leido.cantidad });
      return true;
    }
    // 4. No dijo sabor ("quiero una pizza", "pizza de 12 porciones", "no sale la pizza que deseo"): la carta de pizzas.
    s.pizzaBorrador = { sabor: null, tamano, borde, cantidad: leido.cantidad, at: Date.now() };
    if (leido.unSolo) this.notarPizza(from, { tamano, decision: 'uno' }); // "una pizza de un solo sabor" (aún sin sabor)
    else if (tamano) this.notarPizza(from, { tamano });
    await this.mostrarCartaPizzas(from, { tamano: leido.tamano });
    return true;
  }

  async preguntarSencillaOCombinada(to) {
    const b = this.borradorPizza(sesion(to));
    if (!b?.sabor) return;
    await whatsappService.sendInteractiveButtons(to, `🍕 *Pizza ${b.sabor}*${b.tamano ? ` de ${b.tamano} porciones` : ''}\n¿La quieres de un solo sabor o combinada con otro?`, [
      { type: 'reply', reply: { id: 'pz_uno', title: 'Un solo sabor ✅' } },
      { type: 'reply', reply: { id: 'pz_si', title: 'Combinar sabores 🍕' } },
    ]);
  }

  /** Botones y listas pz_* / pzc_*. Devuelve true si el id era de pizzas. */
  async botonPizza(to, id) {
    const s = sesion(to);
    const b = this.borradorPizza(s) ?? {};
    if (id === 'pz_si') {
      s.pizza1 = null;
      return this.iniciarCombo(to, { tamano: b.tamano ?? null, sabores: b.sabor ? [b.sabor] : [], borde: b.borde, cantidad: b.cantidad ?? 1, origen: 'texto' }), true;
    }
    if (id === 'pz_uno' || id === 'pz_no') {
      // "Un solo sabor" (o el "No" de mensajes anteriores): con sabor → al pedido; sin sabor → la carta.
      s.combo = null;
      if (b.sabor) return this.iniciarPizza1(to, { sabor: b.sabor, tamano: b.tamano ?? null, borde: b.borde, cantidad: b.cantidad ?? 1 }), true;
      return this.mostrarCartaPizzas(to, { tamano: b.tamano ?? null }), true;
    }
    if (id.startsWith('pz_t1:')) return this.pizza1Tamano(to, Number(id.slice(6))), true;
    if (id.startsWith('pz_t:')) return this.comboTamano(to, Number(id.slice(5))), true;
    if (id === 'pz_n2' || id === 'pz_n3') return this.comboNumeroSabores(to, Number(id.slice(4))), true;
    if (id.startsWith('pz_s:')) return this.comboSaborElegido(to, id.slice(5)), true;
    if (id.startsWith('pz_b:')) return this.bordeElegido(to, id.slice(5)), true;
    if (id === 'pz_ok') return this.comboConfirmar(to), true;
    if (id === 'pz_cambiar') return this.comboReiniciarSabores(to), true;
    if (id === 'pz_cancel') return this.comboCancelar(to), true;
    if (id === 'pzc_si' || id === 'pzc_no') return this.comboRespuestaCarrito(to, id === 'pzc_si'), true;
    if (id === 'pz_todas' || id === 'pz_una') return this.comboCantidadCarrito(to, id === 'pz_todas'), true;
    // v3.18: "¿Es una sola pizza combinada?" y "¿Alguna la quieres combinada?" (carrito con varias pizzas).
    if (id === 'pzj_si' || id === 'pzj_no') return this.juntarRespuesta(to, id === 'pzj_si'), true;
    if (id === 'pzm_no') return this.variasSinCombinar(to), true;
    if (id.startsWith('pzm:')) return this.variasElegir(to, Number(id.slice(4))), true;
    return false;
  }

  /** "¿Con qué borde?" (solo si dijo "con borde" sin decir cuál). Sirve para la combinada y la de un sabor. */
  async preguntarBorde(to, tamano) {
    await whatsappService.sendInteractiveButtons(to, `¿De qué quieres el *borde*? 🍕`, BORDES.slice(0, 3).map((tipo) => {
      const precio = tamano ? precioBorde(tipo, tamano) : null;
      return { type: 'reply', reply: { id: `pz_b:${tipo}`, title: `${tipo}${precio ? ` ${cop(precio)}` : ''}`.slice(0, 20) } };
    }));
  }

  async bordeElegido(to, tipo) {
    const s = sesion(to);
    if (!BORDES.includes(tipo)) return;
    if (s.pizza1) { s.pizza1.borde = { pide: true, tipo }; return this.pizza1Siguiente(to); }
    if (s.combo) { s.combo.borde = { pide: true, tipo }; return this.comboSiguientePaso(to); }
    // v3.13: borde para una pizza que ya está en el pedido.
    if (s.bordeParaPedido) {
      const { tamano, cantidad } = s.bordeParaPedido;
      s.bordeParaPedido = null;
      const item = bordeItem(tipo, tamano, cantidad || 1);
      if (item) return this.aplicarCarrito(to, [item], this.pedidoPendiente(to) ? 'agregar' : 'nuevo');
    }
  }

  // ---- Pizza de UN sabor pedida por texto ----------------------------------------------------

  async iniciarPizza1(to, { sabor, tamano = null, borde = null, cantidad = 1 }) {
    const s = sesion(to);
    s.combo = null;
    this.notarPizza(to, { sabor, tamano, decision: 'uno' });
    s.pizza1 = { paso: null, sabor, tamano, borde: borde ?? { pide: false, tipo: null }, cantidad: cantidad || 1, at: Date.now() };
    return this.pizza1Siguiente(to);
  }

  async pizza1Siguiente(to) {
    const s = sesion(to);
    const p = s.pizza1;
    if (!p) return;
    p.at = Date.now();
    const e = SABORES.get(p.sabor);
    if (!p.tamano || !e?.tamanos[p.tamano]) {
      p.paso = 'tamano';
      const rows = TAMANOS.filter((t) => e?.tamanos[t]?.precio != null).map((t) => ({ id: `pz_t1:${t}`, title: `${t} porciones`, description: cop(e.tamanos[t].precio) }));
      await whatsappService.sendListMessage(to, {
        header: `🍕 Pizza ${p.sabor}`.slice(0, 60),
        body: '¿De cuántas porciones la quieres? 👇',
        footer: "Black's Pizza",
        button: 'Elegir tamaño',
        sections: [{ title: 'Tamaños', rows }],
      });
      return;
    }
    if (p.borde?.pide && !p.borde.tipo) { p.paso = 'borde'; return this.preguntarBorde(to, p.tamano); }
    // Todo listo: entra al pedido y sigue "¿Está todo bien?".
    const items = [pizzaSencillaItem({ sabor: p.sabor, tamano: p.tamano, cantidad: p.cantidad })];
    if (p.borde?.tipo) items.push(bordeItem(p.borde.tipo, p.tamano, p.cantidad));
    s.pizza1 = null;
    s.pizzaBorrador = null;
    this.notarPizza(to, { sabor: p.sabor, tamano: p.tamano, decision: 'uno', agregada: true });
    if (!items[0]) {
      await whatsappService.sendMessage(to, `No tengo la pizza *${p.sabor}* de ${p.tamano} porciones 😔. Escribe *asesor* y una persona te ayuda.`);
      return;
    }
    return this.aplicarCarrito(to, items.filter(Boolean), this.pedidoPendiente(to) ? 'agregar' : 'nuevo');
  }

  async pizza1Tamano(to, tamano) {
    const p = sesion(to).pizza1;
    if (!p || !TAMANOS.includes(tamano)) return;
    p.tamano = tamano;
    return this.pizza1Siguiente(to);
  }

  /** Texto mientras se completa la pizza de un sabor (tamaño, borde, otro sabor). true si lo atendió. */
  async atenderPizza1Texto(to, t) {
    const s = sesion(to);
    const p = s.pizza1;
    const leido = leerPedidoPizza(t, { tamano: p.tamano });
    if (leido.combinar || leido.nSabores) { // cambió de idea: la quiere combinada
      s.pizza1 = null;
      const sabores = leido.sabores.includes(p.sabor) || leido.sabores.length >= 2 ? leido.sabores : [p.sabor, ...leido.sabores];
      await this.iniciarCombo(to, { tamano: leido.tamano ?? p.tamano, sabores, ambiguos: leido.ambiguos, porciones: leido.porciones, nSabores: leido.nSabores, borde: leido.borde.pide ? leido.borde : p.borde, cantidad: p.cantidad, origen: 'texto' });
      return true;
    }
    let algo = false;
    if (leido.tamano) { p.tamano = leido.tamano; algo = true; }
    if (leido.sabores.length === 1) { p.sabor = leido.sabores[0]; algo = true; }
    if (leido.borde.pide) { p.borde = leido.borde; algo = true; }
    else if (p.paso === 'borde' && /\b(sin|no|ninguno|nada)\b/.test(normalizar(t))) { p.borde = { pide: false, tipo: null }; algo = true; }
    if (!algo) return false;
    await this.pizza1Siguiente(to);
    return true;
  }

  // ---- Pizza combinada ---------------------------------------------------------------------------

  /** Arranca (o continúa) la combinación con lo que ya se sabe y pregunta lo que falte. */
  async iniciarCombo(to, { tamano = null, sabores = [], ambiguos = [], porciones = {}, nSabores = null, borde = null, cantidad = 1, origen = 'texto', linea = null } = {}) {
    const s = sesion(to);
    s.pizza1 = null;
    if (origen === 'texto') this.notarPizza(to, { sabor: sabores[0], tamano, decision: 'combinar' });
    s.combo = { paso: null, tamano, sabores: [...sabores], ambiguos: [...ambiguos], porciones: { ...porciones }, nSabores, borde: borde ?? { pide: false, tipo: null }, cantidad: cantidad || 1, origen, linea, at: Date.now() };
    return this.comboSiguientePaso(to);
  }

  /** Decide qué falta y lo pregunta. */
  async comboSiguientePaso(to) {
    const s = sesion(to);
    const c = s.combo;
    if (!c) return;
    c.at = Date.now();
    if (c.ambiguos.length) return this.comboPreguntarAmbiguo(to);
    if (!c.tamano) return this.comboPreguntarTamano(to);
    const max = maxSabores(c.tamano);
    if (c.nSabores && c.nSabores > max) c.nSabores = max;
    // Porciones por sabor que dijo el cliente ("4 de jamón y queso"): ordenan los sabores y pueden fijar 2 o 3.
    if (Object.keys(c.porciones ?? {}).length) {
      const r = ordenarPorPorciones(c.tamano, c.sabores, c.porciones, c.nSabores);
      if (r.error) { c.porciones = {}; await whatsappService.sendMessage(to, r.error); }
      else { c.sabores = r.sabores; if (r.nSabores) c.nSabores = r.nSabores; }
    }
    const tope = c.nSabores ?? max;
    if (c.sabores.length > tope) {
      const fuera = c.sabores.slice(tope);
      c.sabores = c.sabores.slice(0, tope);
      await whatsappService.sendMessage(to, `La de *${c.tamano} porciones* lleva máximo *${tope} sabores* (${repartoDe(c.tamano, tope).join('+')}) 🙂\nTomo *${c.sabores.join('* y *')}* y dejo por fuera ${fuera.join(', ')}. Si prefieres otros, toca *Cambiar sabores*.`);
    }
    // ¿Faltan sabores? (en 8 y 12 no se pregunta "¿2 o 3?": se deduce de los que escriba)
    if (c.sabores.length < 2 || (c.nSabores && c.sabores.length < c.nSabores)) return this.comboPedirSabores(to);
    const problema = validar({ tamano: c.tamano, sabores: c.sabores });
    if (problema) {
      await whatsappService.sendMessage(to, problema);
      c.sabores = []; c.porciones = {};
      return this.comboPedirSabores(to);
    }
    if (c.borde?.pide && !c.borde.tipo) { c.paso = 'borde'; return this.preguntarBorde(to, c.tamano); }
    return this.comboResumen(to);
  }

  async comboPreguntarTamano(to) {
    const c = sesion(to).combo;
    c.paso = 'tamano';
    const conSabores = c.sabores.length >= 2 ? c.sabores : null;
    const rows = TAMANOS.map((t) => {
      const base = conSabores ? precioCombinada(t, conSabores) : null;
      const desde = base ? cop(base.precio) : `desde ${cop(Math.min(...[...SABORES.values()].map((e) => e.tamanos[t]?.precio ?? Infinity)))}`;
      const max = maxSabores(t);
      return { id: `pz_t:${t}`, title: `${t} porciones`, description: `${max === 2 ? 'mitad y mitad' : `2 o 3 sabores`} · ${desde}`.slice(0, 72) };
    });
    await whatsappService.sendListMessage(to, {
      header: '🍕 ¿De cuántas porciones?',
      body: c.sabores.length ? `Tu pizza ${c.sabores.join(' + ')}: elige el tamaño 👇` : 'Elige el tamaño de tu pizza combinada 👇',
      footer: "Black's Pizza",
      button: 'Elegir tamaño',
      sections: [{ title: 'Tamaños', rows }],
    });
  }

  async comboTamano(to, tamano) {
    const c = sesion(to).combo;
    if (!c) return this.iniciarCombo(to, { tamano });
    if (!TAMANOS.includes(tamano)) return;
    c.tamano = tamano;
    if (c.nSabores && c.nSabores > maxSabores(tamano)) c.nSabores = null;
    return this.comboSiguientePaso(to);
  }

  /** (Botones "2 sabores / 3 sabores" de mensajes anteriores a v3.8.) */
  async comboNumeroSabores(to, n) {
    const c = sesion(to).combo;
    if (!c) return;
    c.nSabores = n;
    if (c.sabores.length > n) c.sabores = c.sabores.slice(0, n);
    return this.comboSiguientePaso(to);
  }

  /**
   * v3.8: pide los sabores que faltan con un texto CORTO y un carrusel de recomendaciones
   * (antes era la lista completa de sabores con precios). El cliente escribe el sabor, o lo
   * agrega al carrito desde el carrusel y lo envía: las dos formas sirven.
   */
  async comboPedirSabores(to) {
    const c = sesion(to).combo;
    c.paso = 'sabores';
    const max = maxSabores(c.tamano);
    const n = c.nSabores ?? (max === 2 ? 2 : null);
    const reparto = n ? repartoDe(c.tamano, n) : null;
    const formas = n ? reparto.join(' + ') : Object.values(REPARTOS[c.tamano]).map((r) => r.join(' + ')).join('  o  ');
    const ya = c.sabores.map((sab, i) => `✅ ${reparto ? `${reparto[i]} porciones: ` : c.porciones?.[sab] ? `${c.porciones[sab]} porciones: ` : ''}${sab}`).join('\n');
    const tengo = c.sabores.length;
    let pide;
    if (n) {
      const faltan = n - tengo;
      pide = faltan === 1 ? `Me falta *1 sabor*${reparto ? ` (${reparto[tengo]} porciones)` : ''}. ¿Cuál quieres?` : `Escríbeme los *${faltan} sabores*${tengo ? ' que faltan' : ''} (Ej. "hawaiana y mexicana").`;
    } else {
      pide = tengo === 0 ? 'Escríbeme los *2 o 3 sabores* que quieres (Ej. "hawaiana y mexicana").' : 'Escríbeme *1 sabor más* (mitad y mitad) o *2 más* (3 sabores).';
    }
    // v3.18: solo el mensaje corto ("Me falta 1 sabor (2 porciones). ¿Cuál quieres?"), sin la lista de recomendaciones.
    await whatsappService.sendMessage(to, `🍕 *Pizza de ${c.tamano} porciones combinada* (${formas})\n${ya ? `${ya}\n` : ''}${pide}`);
  }

  async comboPreguntarAmbiguo(to) {
    const c = sesion(to).combo;
    c.paso = 'ambiguo';
    const candidatos = c.ambiguos[0];
    await whatsappService.sendListMessage(to, {
      header: '🍕 ¿Cuál de estas?',
      body: `Tenemos varias pizzas con eso. ¿Cuál quieres? 👇`,
      footer: "Black's Pizza",
      button: 'Elegir sabor',
      sections: [{ title: 'Sabores', rows: candidatos.slice(0, 10).map((sab) => ({ id: `pz_s:${sab}`, title: sab.slice(0, 24), description: c.tamano && SABORES.get(sab)?.tamanos[c.tamano] ? cop(SABORES.get(sab).tamanos[c.tamano].precio) : undefined })) }],
    });
  }

  async comboSaborElegido(to, sabor) {
    const c = sesion(to).combo;
    if (!c || !SABORES.has(sabor)) return;
    c.ambiguos.shift();
    if (!c.sabores.includes(sabor)) c.sabores.push(sabor);
    return this.comboSiguientePaso(to);
  }

  /**
   * Texto del cliente mientras arma la combinada. Devuelve true SOLO si entendió algo de la pizza;
   * si no, responderTexto sigue con el flujo normal (otros platos, IA…).
   */
  async atenderComboTexto(to, t) {
    const s = sesion(to);
    const c = s.combo;
    const lower = normalizar(t);
    if (/^(cancelar|cancela|cancelala|no quiero|ya no|olvidalo|dejalo asi|dejala asi)\b/.test(lower)) { await this.comboCancelar(to); return true; }
    const leido = leerPedidoPizza(t, { tamano: c.tamano });

    // "1 solo sabor hawaiana con borde de queso": se equivocó al tocar "combinar" → pizza de un sabor.
    if (leido.unSolo) {
      const sabor = leido.sabores[0] ?? c.sabores[0] ?? null;
      const tamano = leido.tamano ?? c.tamano;
      const borde = leido.borde.pide ? leido.borde : c.borde;
      s.combo = null;
      if (c.origen === 'carrito') { if (Number.isInteger(c.linea) && s.productos?.[c.linea]) s.productos[c.linea].comboPreguntado = true; await this.comboSeguirCarrito(to); return true; }
      if (sabor) { await this.iniciarPizza1(to, { sabor, tamano, borde, cantidad: c.cantidad }); return true; }
      s.pizzaBorrador = { sabor: null, tamano, borde, cantidad: c.cantidad, unSolo: true, at: Date.now() };
      this.notarPizza(to, { tamano, decision: 'uno' });
      await this.mostrarCartaPizzas(to, { tamano, conBebidas: false });
      await whatsappService.sendMessage(to, 'Dime el sabor y te la agrego al pedido 🍕');
      return true;
    }
    // "¿qué sabores hay?", "cuáles tienen": la carta de pizzas, y la combinación queda en espera.
    if (!leido.sabores.length && !leido.ambiguos.length && /\b(sabores|cuales|que (pizzas|opciones)|opciones|variedad)\b/.test(lower) && !leido.nSabores) {
      await this.mostrarCartaPizzas(to, { tamano: c.tamano, conBebidas: false });
      await whatsappService.sendMessage(to, 'Cuando elijas, escríbeme los sabores para tu pizza combinada 🍕 (o *cancelar* si la prefieres de un solo sabor).');
      return true;
    }
    if (c.paso === 'resumen') {
      if (/^(si|sí|ok|okay|listo|dale|de una|confirmo|confirmar|agrega|agregar|agregala|esta bien|asi esta bien|correcto|perfecto)\b/.test(lower)) { await this.comboConfirmar(to); return true; }
      if (/^(no|cambiar|cambia|cambiala|otro|otros)\b/.test(lower) && !leido.sabores.length) { await this.comboReiniciarSabores(to); return true; }
    }
    if (c.paso === 'borde' && !leido.borde.pide && /\b(sin|no|ninguno|nada)\b/.test(lower)) { c.borde = { pide: false, tipo: null }; await this.comboSiguientePaso(to); return true; }

    let algo = false;
    if (leido.tamano && leido.tamano !== c.tamano) {
      c.tamano = leido.tamano; c.porciones = {};
      if (c.nSabores && c.nSabores > maxSabores(c.tamano)) c.nSabores = null;
      algo = true;
    }
    if (leido.nSabores && leido.nSabores !== c.nSabores) { c.nSabores = leido.nSabores; algo = true; }
    if (leido.borde.pide) { c.borde = leido.borde; algo = true; }
    // En el resumen, dos o más sabores nuevos reemplazan la combinación ("no, mexicana y ranchera").
    const nuevos = leido.sabores.filter((sab) => !c.sabores.includes(sab));
    if (c.paso === 'resumen' && leido.sabores.length >= 2) { c.sabores = []; c.porciones = {}; c.nSabores = null; }
    for (const sab of leido.sabores) if (!c.sabores.includes(sab)) { c.sabores.push(sab); algo = true; }
    // En el resumen de una de 8 o 12 con 2 sabores, un sabor nuevo es el tercero.
    if (c.paso === 'resumen' && nuevos.length === 1 && leido.sabores.length === 1 && c.nSabores && c.nSabores < maxSabores(c.tamano)) c.nSabores = null;
    if (Object.keys(leido.porciones).length) { c.porciones = { ...(c.porciones ?? {}), ...leido.porciones }; algo = true; }
    for (const amb of leido.ambiguos) { c.ambiguos.push(amb); algo = true; }

    if (!algo) {
      // Insiste en el único sabor que ya tengo ("Hawaiana"… "Hawaiana"): quizá no quería combinar. Se le pregunta.
      if (c.origen === 'texto' && c.sabores.length === 1 && leido.sabores.length === 1 && leido.sabores[0] === c.sabores[0] && c.repitio !== c.sabores[0]) {
        c.repitio = c.sabores[0];
        s.pizzaBorrador = { sabor: c.sabores[0], tamano: c.tamano, borde: c.borde, cantidad: c.cantidad, at: Date.now() };
        await this.preguntarSencillaOCombinada(to);
        return true;
      }
      // Repitió algo que ya tengo ("de 8 porciones"): le recuerdo qué falta.
      if (leido.sabores.length || (leido.tamano && leido.tamano === c.tamano)) {
        await this.comboSiguientePaso(to);
        return true;
      }
      return false; // no es de la pizza: sigue el flujo normal
    }
    await this.comboSiguientePaso(to);
    return true;
  }

  async comboResumen(to) {
    const c = sesion(to).combo;
    c.paso = 'resumen';
    const item = armarItem({ tamano: c.tamano, sabores: c.sabores, cantidad: c.cantidad });
    if (!item) { await whatsappService.sendMessage(to, 'No pude armar esa combinación 😔. Escribe *asesor* y una persona te ayuda.'); return this.comboCancelar(to, { silencio: true }); }
    c.item = item;
    c.itemBorde = c.borde?.tipo ? bordeItem(c.borde.tipo, c.tamano, c.cantidad) : null;
    const borde = c.itemBorde ? `\n➕ Borde de ${c.borde.tipo}: ${cop(c.itemBorde.item_price)}\n*Total:* ${cop((item.item_price + c.itemBorde.item_price) * c.cantidad)}` : '';
    const tercero = c.sabores.length === 2 && maxSabores(c.tamano) === 3 ? '\n_(Si quieres un tercer sabor, escríbelo.)_' : '';
    await whatsappService.sendInteractiveButtons(to, `${textoResumen(item)}${borde}${tercero}\n\n¿Así está bien?`.slice(0, 1024), [
      { type: 'reply', reply: { id: 'pz_ok', title: c.origen === 'carrito' ? 'Sí, así ✅' : 'Agregar al pedido ✅' } },
      { type: 'reply', reply: { id: 'pz_cambiar', title: 'Cambiar sabores ✏️' } },
      { type: 'reply', reply: { id: 'pz_cancel', title: 'Cancelar ✖' } },
    ]);
  }

  async comboReiniciarSabores(to) {
    const c = sesion(to).combo;
    if (!c) return;
    c.sabores = []; c.ambiguos = []; c.porciones = {}; c.nSabores = null; c.item = null;
    return this.comboSiguientePaso(to);
  }

  async comboCancelar(to, { silencio = false } = {}) {
    const s = sesion(to);
    const c = s.combo;
    s.combo = null;
    if (c?.origen === 'carrito') {
      if (Number.isInteger(c.linea) && s.productos?.[c.linea]) s.productos[c.linea].comboPreguntado = true; // v3.18: no se vuelve a preguntar
      if (!silencio) await whatsappService.sendMessage(to, 'Listo, la dejo de un solo sabor 👌');
      return this.comboSeguirCarrito(to);
    }
    if (!silencio) await whatsappService.sendMessage(to, 'Listo, no combinamos 👌. Si quieres, escribe *pizzas* para ver la carta.');
  }

  /** "Agregar al pedido" / "Sí, así": la pizza combinada (y su borde) entra al pedido. */
  async comboConfirmar(to) {
    const s = sesion(to);
    const c = s.combo;
    if (!c?.item) return;
    s.combo = null;
    s.pizzaBorrador = null;
    this.notarPizza(to, { sabor: c.sabores[0], tamano: c.tamano, decision: 'combinar', agregada: true });
    const extra = c.itemBorde ? [c.itemBorde] : [];
    if (c.origen === 'carrito' && Number.isInteger(c.linea) && s.productos?.[c.linea]) {
      // Reemplaza la línea del carrito (o la parte que se combina) y sigue con las demás pizzas.
      const original = s.productos[c.linea];
      const restantes = (Number(original.quantity) || 1) - c.item.quantity;
      const lista = [...s.productos];
      lista[c.linea] = { ...c.item, comboPreguntado: true };
      if (restantes > 0) lista.splice(c.linea + 1, 0, { ...original, quantity: restantes, comboPreguntado: true });
      lista.push(...extra);
      const { pedidoStr, monto } = this.resumenCarrito(lista);
      nuevoPedido(to, { productos: lista, pedidoStr, monto });
      s.pedido = { ...(s.pedido ?? {}), estado: 'confirmar' };
      return this.comboSeguirCarrito(to);
    }
    // Vino por texto: se suma al pedido pendiente o abre uno nuevo, y sigue el flujo de siempre.
    return this.aplicarCarrito(to, [c.item, ...extra], this.pedidoPendiente(to) ? 'agregar' : 'nuevo');
  }

  /**
   * Carrito que llega mientras elige sabores: si son pizzas (las tocó en el carrusel de
   * recomendaciones), esos son los sabores. Devuelve true si lo usó.
   */
  async comboSaboresDesdeCarrito(to, items) {
    const s = sesion(to);
    const c = s.combo;
    if (!c || !['sabores', 'ambiguo'].includes(c.paso) || !items.length || !items.every((i) => esPizza(i.product_retailer_id))) return false;
    const sabores = [...new Set(items.map((i) => PIZZA_POR_ID.get(String(i.product_retailer_id)).sabor))].filter((sab) => !c.sabores.includes(sab));
    const cupo = (c.nSabores ?? maxSabores(c.tamano ?? 8)) - c.sabores.length;
    if (!sabores.length || sabores.length > cupo) return false;
    c.sabores.push(...sabores);
    c.ambiguos = [];
    await this.comboSiguientePaso(to);
    return true;
  }

  // ---- Carrito con pizzas: "¿Deseas combinar las porciones?" por cada línea ----------------

  /** Líneas del pedido que son pizzas de un solo sabor y aún no se les preguntó. */
  pizzasSinPreguntar(to) {
    const s = sesion(to);
    // v3.9: si ya dijo hoy que esa pizza es de un solo sabor, no se le pregunta otra vez.
    for (const p of s.productos ?? []) if (esPizza(p.product_retailer_id) && !p.combinada && !p.comboPreguntado && this.yaDecidioUnSolo(to, p.product_retailer_id)) p.comboPreguntado = true;
    return (s.productos ?? []).map((p, i) => (esPizza(p.product_retailer_id) && !p.combinada && !p.comboPreguntado ? i : -1)).filter((i) => i >= 0);
  }

  /**
   * Antes de "¿Está todo bien?": pregunta por las pizzas del carrito. Devuelve true si preguntó.
   * v3.18 (antes se preguntaba UNA por UNA "¿La quieres así o combinada?", tedioso con 4 pizzas):
   *   1. Dos o tres pizzas de un sabor con las MISMAS porciones (4 y 4, 6 y 6, 4·4·4) pueden ser UNA pizza
   *      combinada (8, 12): "¿Es una sola pizza de 8 porciones (4 Vegetariana · 4 Napolitana)?".
   *   2. Una sola pizza: "¿La quieres así o combinada?" (como antes).
   *   3. Varias: una sola pregunta, "¿Alguna la quieres combinada?", con botones de las pizzas (máx. 3; con
   *      2 pizzas, el 3.º es "Así están bien"). También entiende la respuesta escrita.
   */
  async comboPreguntarCarrito(to) {
    const s = sesion(to);
    const pendientes = this.pizzasSinPreguntar(to);
    if (!pendientes.length) { s.comboPregunta = null; s.comboJuntar = null; return false; }
    const junta = this.pizzasParaJuntar(to, pendientes);
    if (junta) { await this.preguntarJuntar(to, junta); return true; }
    s.comboJuntar = null;
    if (pendientes.length === 1) {
      const i = pendientes[0];
      const p = s.productos[i];
      const { sabor, tamano } = PIZZA_POR_ID.get(String(p.product_retailer_id));
      s.comboLinea = i;
      s.comboPregunta = { modo: 'una', lineas: [i], at: Date.now() };
      await whatsappService.sendInteractiveButtons(to, `Tu pedido tiene *Pizza ${sabor} (${tamano} porciones)*${p.quantity > 1 ? ` x${p.quantity}` : ''} 🍕\n¿La quieres así o *combinada* con otro sabor?`, [
        { type: 'reply', reply: { id: 'pzc_no', title: 'Así está bien ✅' } },
        { type: 'reply', reply: { id: 'pzc_si', title: 'Combinar sabores 🍕' } },
      ]);
      return true;
    }
    const otra = Boolean(s.comboPregunta?.ronda);
    s.comboPregunta = { modo: 'varias', lineas: pendientes, at: Date.now(), ronda: true };
    s.comboLinea = null;
    const lista = pendientes.map((i) => `• ${this.nombreLinea(s.productos[i])}`).join('\n');
    const botones = pendientes.slice(0, pendientes.length <= 2 ? 2 : 3).map((i) => ({ type: 'reply', reply: { id: `pzm:${i}`, title: this.tituloBotonPizza(s.productos[i]) } }));
    if (pendientes.length <= 2) botones.push({ type: 'reply', reply: { id: 'pzm_no', title: 'Así están bien ✅' } });
    const ejemplo = PIZZA_POR_ID.get(String(s.productos[pendientes[Math.min(1, pendientes.length - 1)]].product_retailer_id))?.sabor?.toLowerCase() ?? 'hawaiana';
    const conOtra = ['napolitana', 'hawaiana', 'mexicana'].find((x) => x !== ejemplo);
    const cuerpo = `${otra ? 'Estas pizzas siguen de un solo sabor' : 'Tu pedido tiene estas pizzas'} 🍕\n\n${lista}\n\n¿${otra ? 'Alguna otra' : 'Alguna'} la quieres *combinada* con otro sabor? Toca cuál 👇 o escríbemelo (Ej. _la ${ejemplo} combinada con ${conOtra}_).`
      + (pendientes.length > 2 ? `\n\nSi todas están bien así, escríbeme *ninguna*${pendientes.length > 3 ? '. Para otra que no está en los botones, escríbeme su nombre' : ''}.` : '');
    await whatsappService.sendInteractiveButtons(to, cuerpo.slice(0, 1024), botones);
    return true;
  }

  /** "Pizza Hawaiana (8 porciones)" (o el nombre de la línea si ya es combinada). */
  nombreLinea(p) {
    const info = PIZZA_POR_ID.get(String(p?.product_retailer_id));
    if (info && !p.combinada) return `Pizza ${info.sabor} (${info.tamano} porciones)${p.quantity > 1 ? ` x${p.quantity}` : ''}`;
    return `${p?.nombre || nombrePorId[p?.product_retailer_id] || 'Producto'}${p?.quantity > 1 ? ` x${p.quantity}` : ''}`;
  }

  /** Título de botón (máx. 20): "Hawaiana (8)", "Queso y Bocadi… (6)". */
  tituloBotonPizza(p) {
    const { sabor, tamano } = PIZZA_POR_ID.get(String(p.product_retailer_id)) ?? { sabor: 'Pizza', tamano: '' };
    const cola = ` (${tamano})`;
    const max = 20 - cola.length;
    return `${sabor.length > max ? `${sabor.slice(0, max - 1).trim()}…` : sabor}${cola}`;
  }

  /**
   * v3.18: pizzas de un sabor, de las mismas porciones, que juntas forman UNA pizza combinada:
   * 2 de 4 → 8 (4·4), 2 de 6 → 12 (6·6), 3 de 4 → 12 (4·4·4). Solo líneas x1 de sabores distintos.
   * Devuelve { lineas, tamano, sabores } o null.
   */
  pizzasParaJuntar(to, pendientes) {
    const s = sesion(to);
    const porTamano = new Map();
    for (const i of pendientes) {
      const p = s.productos[i];
      const info = PIZZA_POR_ID.get(String(p.product_retailer_id));
      if (!info || p.juntarPreguntado || (Number(p.quantity) || 1) !== 1) continue;
      // Con un borde de ese tamaño en el pedido, no se juntan (el borde va con su pizza).
      if ((s.productos ?? []).some((x) => bordeDeId(x.product_retailer_id)?.tamano === info.tamano)) continue;
      const g = porTamano.get(info.tamano) ?? [];
      if (!g.some((x) => x.sabor === info.sabor)) g.push({ i, sabor: info.sabor });
      porTamano.set(info.tamano, g);
    }
    for (const [n, g] of porTamano) {
      for (const k of [Math.min(g.length, 3), 2]) {
        if (g.length < k || k < 2) continue;
        const total = n * k;
        if (TAMANOS.includes(total) && (REPARTOS[total]?.[k] ?? []).length === k && REPARTOS[total][k].every((x) => x === n)) {
          const elegidas = g.slice(0, k);
          return { lineas: elegidas.map((x) => x.i), tamano: total, sabores: elegidas.map((x) => x.sabor), porcion: n };
        }
      }
    }
    return null;
  }

  async preguntarJuntar(to, j) {
    const s = sesion(to);
    const item = armarItem({ tamano: j.tamano, sabores: j.sabores });
    if (!item) { for (const i of j.lineas) if (s.productos[i]) s.productos[i].juntarPreguntado = true; return this.comboPreguntarCarrito(to); }
    s.comboJuntar = { ...j, at: Date.now() };
    s.comboPregunta = null;
    const nombres = j.lineas.map((i) => `*${this.nombreLinea(s.productos[i])}*`);
    const lista = nombres.length > 2 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres.join(' y ');
    await whatsappService.sendInteractiveButtons(to, `Agregaste ${lista} 🍕\n\n¿Es *una sola pizza de ${j.tamano} porciones* combinada (${j.sabores.map((sab) => `${j.porcion} ${sab}`).join(' · ')}) por *${cop(item.item_price)}*?`.slice(0, 1024), [
      { type: 'reply', reply: { id: 'pzj_si', title: 'Sí, es una sola 🍕' } },
      { type: 'reply', reply: { id: 'pzj_no', title: 'No, son aparte' } },
    ]);
  }

  /** "Sí, es una sola": las líneas se reemplazan por la pizza combinada. "No": quedan aparte. */
  async juntarRespuesta(to, si) {
    const s = sesion(to);
    const j = s.comboJuntar;
    s.comboJuntar = null;
    if (!j || !this.pedidoPendiente(to)) return this.comboSeguirCarrito(to);
    const vigentes = j.lineas.every((i, k) => PIZZA_POR_ID.get(String(s.productos?.[i]?.product_retailer_id))?.sabor === j.sabores[k]);
    if (!vigentes) return this.comboSeguirCarrito(to);
    if (!si) {
      for (const i of j.lineas) s.productos[i].juntarPreguntado = true;
      return this.comboSeguirCarrito(to);
    }
    const item = armarItem({ tamano: j.tamano, sabores: j.sabores });
    if (!item) return this.comboSeguirCarrito(to);
    const quitar = new Set(j.lineas);
    const lista = [];
    s.productos.forEach((p, i) => {
      if (i === j.lineas[0]) lista.push({ ...item, comboPreguntado: true });
      if (!quitar.has(i)) lista.push(p);
    });
    const { pedidoStr, monto } = this.resumenCarrito(lista);
    nuevoPedido(to, { productos: lista, pedidoStr, monto });
    s.pedido = { ...(s.pedido ?? {}), estado: 'confirmar' };
    this.notarPizza(to, { sabor: j.sabores[0], tamano: j.tamano, decision: 'combinar', agregada: true });
    await whatsappService.sendMessage(to, `✅ Listo: *${item.nombre}*`);
    s.comboModo = 'mostrar'; // muestra cómo quedó el pedido, sin otro "Listo"
    return this.comboSeguirCarrito(to);
  }

  /** "Así están bien" / "ninguna": las pizzas pendientes quedan de un solo sabor. */
  async variasSinCombinar(to) {
    const s = sesion(to);
    const lineas = s.comboPregunta?.lineas ?? this.pizzasSinPreguntar(to);
    const d = datosDe(to);
    const ok = new Set(d.pizzasOk ?? []);
    for (const i of lineas) {
      const p = s.productos?.[i];
      if (!p || !esPizza(p.product_retailer_id)) continue;
      p.comboPreguntado = true;
      ok.add(String(p.product_retailer_id));
    }
    recordar(to, { pizzasOk: [...ok] });
    s.comboPregunta = null;
    return this.comboSeguirCarrito(to);
  }

  /** Tocó una pizza en "¿Alguna la quieres combinada?" → se combina esa (con los sabores que ya dijo, si los dijo). */
  async variasElegir(to, i, { sabores = [], tamano = null, porciones = {} } = {}) {
    const s = sesion(to);
    const p = s.productos?.[i];
    if (!p || !esPizza(p.product_retailer_id)) return this.comboSeguirCarrito(to);
    s.comboPregunta = { ...(s.comboPregunta ?? {}), modo: 'una', lineas: [i] };
    s.comboLinea = i;
    if (!sabores.length && !tamano) return this.comboRespuestaCarrito(to, true);
    const info = PIZZA_POR_ID.get(String(p.product_retailer_id));
    if ((Number(p.quantity) || 1) > 1) { s.comboExtra = { sabores, tamano, porciones }; return this.comboRespuestaCarrito(to, true); }
    s.comboPregunta = { ronda: true, modo: null, lineas: [] };
    return this.iniciarCombo(to, { tamano: TAMANOS.includes(tamano) ? tamano : info.tamano, sabores: [info.sabor, ...sabores.filter((x) => x !== info.sabor)], porciones, cantidad: 1, origen: 'carrito', linea: i });
  }

  /**
   * v3.18 · Respuesta ESCRITA a las preguntas de pizzas del carrito:
   *   "¿Es una sola pizza combinada?" → "sí, es una sola" / "no, son aparte";
   *   "¿La quieres así o combinada?" / "¿Alguna la quieres combinada?" →
   *     "así está bien", "ninguna", "todas así" → quedan de un sabor;
   *     "la queso y bocadillo combinada con napolitana (3 y 3)" → esa, combinada con napolitana;
   *     "la de 6", "la segunda", "la hawaiana" → esa (y se le piden los sabores);
   *     "con napolitana", "combinar" (una sola pizza) → esa.
   * Devuelve true si entendió.
   */
  async atenderPreguntaPizzasTexto(to, t) {
    const s = sesion(to);
    const n = normalizar(t).replace(/[¿?¡!.,;:()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!n) return false;
    const SI = /^(si+|sip|claro|correcto|exacto|eso|asi es|si,? (es )?(una sola|la misma|una|combinada|esa)|es una sola|una sola|una|la misma|es la misma|si es la misma|combinada|si combinada|juntalas|juntas|si señor|si senor|ok|dale|de una|listo|perfecto)( por favor| porfa| gracias)?$/;
    const NO = /^(no+|nop|no,? (son )?(aparte|separadas|dos|diferentes|distintas|independientes|asi)|son aparte|aparte|separadas|por separado|son dos|son 2|dos pizzas|son diferentes|cada una aparte|asi|asi estan bien|asi esta bien|estan bien asi|esta bien asi|asi no mas|todas asi|asi todas|dejalas asi|dejala asi)( por favor| porfa| gracias)?$/;
    if (s.comboJuntar) {
      if (SI.test(n)) { await this.juntarRespuesta(to, true); return true; }
      if (NO.test(n)) { await this.juntarRespuesta(to, false); return true; }
      return false;
    }
    const q = s.comboPregunta;
    if (!q) return false;
    const lineas = (q.lineas ?? []).filter((i) => esPizza(s.productos?.[i]?.product_retailer_id));
    if (!lineas.length) { s.comboPregunta = null; return false; }
    const NINGUNA = /^(no+|nop|ninguna|ninguno|ninguna gracias|no ninguna|ninguna de las|ninguna combinada|asi|asi esta bien|asi estan bien|estan bien asi|esta bien asi|asi no mas|todas asi|asi todas|todas estan bien|todo bien|todo bien asi|normal|normales|de un solo sabor|un solo sabor|dejalas asi|dejala asi|no gracias|no,? asi|no,? asi esta bien|no,? asi estan bien|no,? ninguna|sin combinar|no combinar)( por favor| porfa| gracias)?$/;
    if (NINGUNA.test(n)) {
      if (q.modo === 'una') await this.comboRespuestaCarrito(to, false);
      else await this.variasSinCombinar(to);
      return true;
    }
    const leido = leerPedidoPizza(t, {});
    const info = (i) => PIZZA_POR_ID.get(String(s.productos[i].product_retailer_id));
    // ¿Cuál de las pizzas del pedido? Por sabor, por tamaño ("la de 6") o por orden ("la segunda").
    let destino = null;
    if (q.modo === 'una') destino = lineas[0];
    else {
      const porSabor = leido.sabores.map((sab) => lineas.find((i) => info(i).sabor === sab)).filter((i) => i !== undefined);
      if (porSabor.length) destino = porSabor[0];
      if (destino === null) {
        const m = n.match(/\b(?:la|el)?\s*de\s+(\d{1,2})\b/);
        const porTam = m ? lineas.filter((i) => info(i).tamano === Number(m[1])) : [];
        if (porTam.length === 1) destino = porTam[0];
      }
      if (destino === null) {
        const ORD = { primera: 0, primero: 0, segunda: 1, segundo: 1, tercera: 2, tercero: 2, cuarta: 3, cuarto: 3, quinta: 4, ultima: lineas.length - 1, ultimo: lineas.length - 1 };
        const o = n.match(/\b(primera|primero|segunda|segundo|tercera|tercero|cuarta|cuarto|quinta|ultima|ultimo)\b/);
        if (o && lineas[ORD[o[1]]] !== undefined) destino = lineas[ORD[o[1]]];
      }
    }
    const combinar = leido.combinar || /\b(combin\w*|mitad|mitades|con otro sabor|dos sabores|2 sabores|tres sabores|3 sabores)\b/.test(n);
    if (destino === null) {
      // Una sola pizza pendiente o "combinar" sin decir cuál: no se adivina; se repite la pregunta.
      if (q.modo === 'varias' && combinar) { await this.comboPreguntarCarrito(to); return true; }
      return false;
    }
    const base = info(destino).sabor;
    const extras = leido.sabores.filter((sab) => sab !== base);
    if (q.modo === 'una' && !extras.length && !combinar && !/^(si|sí|quiero combinar|combinar)\b/.test(n)) return false;
    await this.variasElegir(to, destino, { sabores: extras, tamano: leido.tamano, porciones: leido.porciones });
    return true;
  }

  // ---- v3.18 · Quitar un producto del pedido ---------------------------------------------

  /**
   * "quita la napolitana", "saca el perro ranchero", "cancelar este" (respondiendo a la pregunta de esa
   * pizza), "ya no quiero la de 4", "elimina una coca cola" → se quita (o se le resta 1) del pedido y se
   * muestra cómo quedó. Si no se sabe cuál, se pregunta. Devuelve true si lo atendió.
   */
  async quitarPorTexto(to, t, { forzar = false } = {}) {
    const s = sesion(to);
    const n = normalizar(t).replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
    const m = n.match(/^(?:(?:por favor|porfa|mejor|y|pero|no|ah|bueno|oye|veci)\s+)*(?:quit\w*|sac\w*|elimin\w*|borr\w*|cancel\w*|retir\w*|anul\w*|descart\w*|ya no (?:quiero|queremos|voy a querer)|no (?:quiero|queremos) (?=(?:la|el|las|los|una|un|esa|ese|esta|este)\b)|no (?:me )?(?:mandes|envies|traigas))\s*(.*)$/);
    if (!m) return false;
    let resto = m[1].replace(/\b(por favor|porfa|porfavor|gracias|del pedido|de mi pedido|de la orden|del carrito|de mi carrito|mejor)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^que\b/.test(resto)) return false; // "no quiero que le echen cebolla" → observación
    if (/^((el|mi|todo el|todo|nuestro) )?(pedido|orden|todo)$/.test(resto)) return false; // todo el pedido: esCancelar
    const p = s.pedido;
    const enviado = p?.estado === 'enviado' && Date.now() - (p.ultimoAt ?? p.enviadoAt ?? 0) < 3 * 3600 * 1000;
    if (!this.pedidoPendiente(to)) {
      if (!enviado || !resto) return false;
      await whatsappService.sendMessage(to, 'Tu pedido ya fue enviado a la cocina 👨‍🍳. Para quitar algo, escríbele ya mismo a un asesor 👇');
      await this.sendContact(to);
      return true;
    }
    const lista = s.productos ?? [];
    if (!resto) return false; // "cancelar" / "ya no quiero" solos: todo el pedido (esCancelar)
    const pronombre = /^(est[ea]s?|es[ea]s?|eso|esto|la|lo|el|las|los|esa pizza|esta pizza|ese plato|este plato|esa|ese|una|uno)$/.test(resto);
    let idx = null;
    if (pronombre) {
      if (s.comboPregunta?.modo === 'una' && Number.isInteger(s.comboPregunta.lineas?.[0])) idx = s.comboPregunta.lineas[0];
      else if (Number.isInteger(s.comboLinea)) idx = s.comboLinea;
      else if (lista.length === 1) idx = 0;
    } else {
      // Por palabras del nombre ("napolitana", "perro ranchero") y por porciones ("la de 4").
      const VACIAS = new Set(['pizza', 'pizzas', 'porcion', 'porciones', 'combinada', 'combinado', 'una', 'uno', 'unos', 'unas', 'las', 'los', 'del', 'con', 'que', 'esa', 'ese', 'esta', 'este']);
      const ws = resto.split(' ').filter((w) => w.length >= 3 && !VACIAS.has(w)).map((w) => w.replace(/(es|s)$/, ''));
      const num = resto.match(/\bde\s+(\d{1,2})\b/)?.[1];
      const puntaje = lista.map((x) => {
        const nombre = normalizar(this.nombreLinea(x)).replace(/[()·]/g, ' ');
        let sc = ws.filter((w) => nombre.split(/\s+/).some((v) => v.replace(/(es|s)$/, '') === w || (w.length >= 5 && v.startsWith(w)))).length;
        if (num && new RegExp(`\\b${num} porciones\\b`).test(nombre)) sc += 1;
        return sc;
      });
      const tope = Math.max(0, ...puntaje);
      const mejores = puntaje.map((v, i) => (v === tope ? i : -1)).filter((i) => i >= 0);
      const iguales = mejores.length > 1 && mejores.every((i) => this.nombreLinea(lista[i]) === this.nombreLinea(lista[mejores[0]]));
      if (tope > 0 && (mejores.length === 1 || iguales)) idx = mejores.at(-1); // dos líneas iguales: se quita la última
      else if (tope > 0 && mejores.length > 1 && !forzar) {
        await whatsappService.sendMessage(to, `¿Cuál quito? ✍️ Escríbeme el nombre completo:\n\n${mejores.map((i) => `• ${this.nombreLinea(lista[i])}`).join('\n')}`);
        return true;
      } else if (!forzar && !/\b(pizza|plato|producto|bebida)\b/.test(resto)) return false; // "quita la cebolla" no es un producto del pedido
    }
    if (idx === null || !lista[idx]) {
      if (forzar || pronombre) {
        await whatsappService.sendMessage(to, `¿Cuál producto quito? ✍️ Escríbeme el nombre:\n\n${lista.map((x) => `• ${this.nombreLinea(x)}`).join('\n')}`);
        return true;
      }
      return false;
    }
    const linea = lista[idx];
    const cant = Number(linea.quantity) || 1;
    const nm = resto.match(/^(\d{1,2}|una|un|uno|dos|tres)\b/);
    const menos = nm ? ({ una: 1, un: 1, uno: 1, dos: 2, tres: 3 }[nm[1]] ?? Number(nm[1])) : cant;
    const nombre = this.nombreLinea({ ...linea, quantity: 1 });
    const nueva = lista.map((x) => ({ ...x }));
    if (menos < cant) nueva[idx].quantity = cant - menos;
    else nueva.splice(idx, 1);
    s.comboPregunta = null; s.comboJuntar = null; s.comboLinea = null; s.comboCantidad = null; s.combo = null;
    if (!nueva.length) {
      await whatsappService.sendMessage(to, `🗑️ Quité *${nombre}*. Tu pedido quedó vacío.`);
      return this.cancelarPedido(to).then(() => true);
    }
    const { pedidoStr, monto } = this.resumenCarrito(nueva);
    const recordatorios = s.pedido?.recordatorios ?? 0;
    nuevoPedido(to, { productos: nueva, pedidoStr, monto });
    s.pedido = { estado: 'confirmar', creadoAt: Date.now(), recordatorios };
    console.log(`[pedido] ${to}: quitó ${menos < cant ? `${menos} x ` : ''}${nombre}`);
    await whatsappService.sendMessage(to, `🗑️ Listo, quité ${menos < cant ? `${menos} ` : ''}*${nombre}* de tu pedido.`);
    s.comboModo = 'mostrar';
    await this.comboSeguirCarrito(to);
    return true;
  }

  async comboRespuestaCarrito(to, combinar) {
    const s = sesion(to);
    const i = s.comboLinea;
    const p = Number.isInteger(i) ? s.productos?.[i] : null;
    if (!p) return this.comboSeguirCarrito(to);
    if (!combinar) {
      p.comboPreguntado = true;
      // v3.9: no se le vuelve a preguntar por esta pizza en el turno (aunque reenvíe el carrito).
      const d = datosDe(to);
      recordar(to, { pizzasOk: [...new Set([...(d.pizzasOk ?? []), String(p.product_retailer_id)])] });
      const info = PIZZA_POR_ID.get(String(p.product_retailer_id));
      this.notarPizza(to, { sabor: info?.sabor, tamano: info?.tamano, decision: 'uno', agregada: true });
      return this.comboSeguirCarrito(to);
    }
    const { sabor, tamano } = PIZZA_POR_ID.get(String(p.product_retailer_id));
    if ((Number(p.quantity) || 1) > 1) {
      s.comboCantidad = { tamano, sabor, linea: i };
      await whatsappService.sendInteractiveButtons(to, `Tienes *${p.quantity}* pizzas ${sabor} de ${tamano} porciones. ¿Las combinamos todas igual o solo una?`, [
        { type: 'reply', reply: { id: 'pz_todas', title: `Las ${p.quantity} iguales` } },
        { type: 'reply', reply: { id: 'pz_una', title: 'Solo una' } },
      ]);
      return;
    }
    s.comboPregunta = s.comboPregunta ? { ...s.comboPregunta, modo: null, lineas: [] } : null; // v3.18
    return this.iniciarCombo(to, { tamano, sabores: [sabor], cantidad: 1, origen: 'carrito', linea: i });
  }

  async comboCantidadCarrito(to, todas) {
    const s = sesion(to);
    const b = s.comboCantidad;
    s.comboCantidad = null;
    const p = b && s.productos?.[b.linea];
    if (!p) return this.comboSeguirCarrito(to);
    const extra = s.comboExtra ?? {}; // v3.18: sabores que escribió al elegir la pizza ("combinada con napolitana")
    s.comboExtra = null;
    const tamano = TAMANOS.includes(extra.tamano) ? extra.tamano : b.tamano;
    return this.iniciarCombo(to, { tamano, sabores: [b.sabor, ...(extra.sabores ?? []).filter((x) => x !== b.sabor)], porciones: extra.porciones ?? {}, cantidad: todas ? Number(p.quantity) || 1 : 1, origen: 'carrito', linea: b.linea });
  }

  /** Siguiente pizza sin preguntar o, si no hay, "¿Está todo bien?". */
  async comboSeguirCarrito(to) {
    const s = sesion(to);
    s.comboLinea = null;
    if (s.comboPregunta?.modo === 'una') s.comboPregunta = { ...s.comboPregunta, modo: null, lineas: [] }; // conserva "ronda"
    if (!this.pizzasSinPreguntar(to).length) { s.comboPregunta = null; s.comboJuntar = null; }
    if (await this.comboPreguntarCarrito(to)) return;
    if (this.pedidoPendiente(to)) { await this.pedirConfirmacion(to, { modo: s.comboModo ?? 'nuevo' }); this.programarRecordatorio(to); }
    s.comboModo = null;
  }
}

export default new MessageHandler();
