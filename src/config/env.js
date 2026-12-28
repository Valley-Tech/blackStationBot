import dotenv from 'dotenv';
import crypto from 'node:crypto';

dotenv.config();

/**
 * Normaliza una clave PEM leída de una variable de entorno.
 *
 * Al pegar la clave en el .env o en Railway se suelen perder los saltos de
 * línea (quedan como "\n" literales) o se cuelan las comillas. OpenSSL 3
 * entonces responde `DECODER routines::unsupported`, que no dice nada útil.
 * Aquí se arregla antes de usarla, igual que ya se hace con la clave de Google.
 */
function normalizarPem(valor) {
  let pem = String(valor ?? '').trim();
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1);
  }
  pem = pem.replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '');
  return pem ? `${pem.trim()}\n` : '';
}

const PRIVATE_KEY = normalizarPem(process.env.PRIVATE_KEY);

// Aviso al arrancar: mejor enterarse aquí que cuando Meta llame al endpoint.
if (PRIVATE_KEY) {
  try {
    crypto.createPrivateKey({ key: PRIVATE_KEY, passphrase: process.env.PASSPHRASE });
    console.log('[flows] clave privada cargada correctamente ✅');
  } catch (error) {
    const codigo = error.code || error.message;
    console.error(`[flows] ❌ no se pudo leer la clave privada: ${codigo}`);
    if (codigo === 'ERR_OSSL_BAD_DECRYPT') {
      console.error('        La PASSPHRASE no coincide con la que usaste al crear private.pem.');
    } else {
      console.error('        Revisa PRIVATE_KEY: debe empezar por "-----BEGIN" y conservar los saltos de línea.');
    }
  }
} else {
  console.warn('[flows] PRIVATE_KEY vacío: el endpoint /flow no podrá descifrar.');
}

export default {
  WEBHOOK_VERIFY_TOKEN: process.env.WEBHOOK_VERIFY_TOKEN,
  API_TOKEN: process.env.API_TOKEN,
  BUSINESS_PHONE: process.env.BUSINESS_PHONE,
  API_VERSION: process.env.API_VERSION,
  PORT: process.env.PORT || 3000,
  BASE_URL: process.env.BASE_URL,
  HUGGINGFACE_API_KEY: process.env.HUGGINGFACE_API_KEY,
  NEBIUS_API_KEY: process.env.NEBIUS_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  // PRIVATE_KEY: process.env.PRIVATE_KEY,
  PRIVATE_KEY,
  APP_SECRET: process.env.APP_SECRET,
  PASSPHRASE: process.env.PASSPHRASE,
  URL_BASE_WOMPI: process.env.URL_BASE_WOMPI,
  WOMPI_PUBLIC_KEY: process.env.WOMPI_PUBLIC_KEY,
  WOMPI_PRIVATE_KEY: process.env.WOMPI_PRIVATE_KEY,
  NODE_TLS_REJECT_UNAUTHORIZED : process.env.NODE_TLS_REJECT_UNAUTHORIZED,
  LOGGRO_API_KEY : process.env.LOGGRO_API_KEY,
  SPREADSHEETID_PEDIDO: process.env.SPREADSHEETID_PEDIDO,
  SPREADSHEETID_RESERVA: process.env.SPREADSHEETID_RESERVA,
  SPREADSHEETID_SURVEY: process.env.SPREADSHEETID_SURVEY,
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
  AWS_REGION: process.env.AWS_REGION,
  AWS_BUCKET_NAME: process.env.AWS_BUCKET_NAME,

  // ---- BlackStationBot (La Estación) ---------------------------------------
  CATALOG_ID: process.env.CATALOG_ID,                         // catálogo del Administrador de ventas de Meta
  CATALOG_TEMPLATE: process.env.CATALOG_TEMPLATE,             // plantilla con botón CATALOG (opcional)
  CATALOG_TEMPLATE_LANG: process.env.CATALOG_TEMPLATE_LANG || 'es_CO',
  // Activo por defecto: el catálogo de Meta tiene las variantes agrupadas (item_group_id), así
  // que cada catálogo muestra UNA tarjeta por grupo ("Jugo Natural") y el cliente elige el
  // sabor o el tamaño dentro del producto. VARIANTES_META=false vuelve a mostrar cada variante.
  VARIANTES_META: !/^(0|false|no)$/i.test(process.env.VARIANTES_META || 'true'),
  FLOW_ID_PEDIDO: process.env.FLOW_ID_PEDIDO,
  FLOW_ID_RESERVA: process.env.FLOW_ID_RESERVA,
  FLOW_ID_ENCUESTA: process.env.FLOW_ID_ENCUESTA,
  NOTIFY_NUMBERS: (process.env.NOTIFY_NUMBERS || '').split(',').map((n) => n.replace(/\D/g, '')).filter(Boolean),
  DOMICILIO_VALOR: Number(process.env.DOMICILIO_VALOR ?? 3000),
  HORA_APERTURA: process.env.HORA_APERTURA || '16:00',           // turno: 4:00 p. m.
  HORA_CIERRE: process.env.HORA_CIERRE || '00:00',               // a 12:00 a. m. (pasa la medianoche)
  // v3.9: memoria del turno. MEMORIA_IA=false → la IA usa solo el historial del CRM (como antes).
  MEMORIA_IA: !/^(0|false|no)$/i.test(process.env.MEMORIA_IA || 'true'),
  // v3.9: abrir el Flow de pedido con los datos que el cliente ya dio (pago, recoger/domicilio, nombre, teléfono).
  // Actívalo SOLO después de publicar el Flow con "init-values" (docs/FLOW-PEDIDO-PRECARGADO.json).
  FLOW_PRECARGA: /^(1|true|si|yes)$/i.test(process.env.FLOW_PRECARGA || 'false'),
  // v3.12: si el cliente ignora el formulario del pedido, tras el último recordatorio el pedido se envía con
  // los datos del chat (nombre, celular, entrega, pago, observaciones). false = como antes.
  PEDIDO_SIN_FLOW: !/^(0|false|no)$/i.test(process.env.PEDIDO_SIN_FLOW || 'true'),
  // v3.17: tarjetas/carrusel solo si el cliente pide verlos ("muéstrame…"); si no, las opciones en texto. false = como antes.
  TARJETAS_SOLO_SI_PIDE: !/^(0|false|no)$/i.test(process.env.TARJETAS_SOLO_SI_PIDE || 'true'),
  // v3.10: la IA recibe la fecha y hora de Colombia y si el restaurante está abierto o cerrado.
  HORA_EN_IA: !/^(0|false|no)$/i.test(process.env.HORA_EN_IA || 'true'),
  // v3.16: la IA marca lo que el cliente pide ([[AGREGAR: …]]) y el bot lo anota en el pedido. PEDIDO_IA=false lo apaga.
  PEDIDO_IA: !/^(0|false|no)$/i.test(process.env.PEDIDO_IA || 'true'),
  // v3.10: menú en la página web (solo se envía si el cliente lo pide: "el menú en la página web").
  MENU_WEB_URL: process.env.MENU_WEB_URL || 'https://blacksstation.github.io/menu.html',
  // v3.5 · seguimiento del pedido sin terminar y adicionales
  RECORDATORIO_PEDIDO_MIN: Number(process.env.RECORDATORIO_PEDIDO_MIN) || 5, // cada cuántos minutos se recuerda
  RECORDATORIO_PEDIDO_MAX: Number(process.env.RECORDATORIO_PEDIDO_MAX ?? 2),  // cuántas veces como máximo (0 = nunca)
  ADICIONAL_MINUTOS: Number(process.env.ADICIONAL_MINUTOS) || 60,           // ventana para sumar un adicional a un pedido enviado
  // Números a los que el bot NO responde (p. ej. el personal del restaurante que escribe a la línea).
  NO_RESPONDER_A: (process.env.NO_RESPONDER_A || '').split(',').map((n) => n.replace(/\D/g, '')).filter(Boolean),
  LOGGRO_TABLE_ID: process.env.LOGGRO_TABLE_ID,               // mesa "Domicilios/WhatsApp" en Loggro
  LOGGRO_LOCATION_STOCK: process.env.LOGGRO_LOCATION_STOCK || '68f9ad7234a2d185b5e0bf68', // bodega General
  LOGGRO_DOMICILIO_PRODUCT_ID: process.env.LOGGRO_DOMICILIO_PRODUCT_ID, // producto "Domicilio" en Loggro (opcional)
};
