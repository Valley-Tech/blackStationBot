/**
 * Pedidos escritos y observaciones para la cocina (v3.11).
 *
 * 1. OBSERVACIONES: lo que el cliente pide sobre la preparación, en cualquier momento de la conversación:
 *      "No quiero que le echen salsa de maíz"  → "Sin salsa de maíz"
 *      "la quiero sin salsa piña"              → "Sin salsa piña"
 *      "con poca lechuga", "poca papa ripio"   → "Con poca lechuga", "Poca papa ripio"
 *      "la salsa aparte", "bien asada"         → "La salsa aparte", "Bien asada"
 *    Se anotan en la memoria del turno, van precargadas en el campo "recomendacion" del Flow y,
 *    aunque el cliente las borre u olvide en el Flow, llegan a la comanda de Loggro y al aviso.
 *
 * 2. PEDIDO POR TEXTO (sin carrito): "Veci para pedirte una picada para 4 personas",
 *    "me regalas 2 perros rancheros y una coca cola 1.5" → los productos exactos con su cantidad.
 *    Si el cliente no dice cuál ("una salchipapa", "2 hamburguesas"), ese pedazo queda "dudoso"
 *    y el bot le muestra las opciones (carrusel), como siempre.
 */
import { normalizar } from './conversacion.js';
import { buscarLocal } from './busquedaPlatos.js';
import { precios } from '../data/catalogo.js';

// ---------------------------------------------------------------------------
//  Observaciones
// ---------------------------------------------------------------------------

const VERBOS_PONER = '(?:echen|eche|echan|eches|echar|echarle|pongan|ponga|pongas|poner|ponerle|agreguen|agregue|agregues|agregar|coloquen|coloque|colocar|incluyan|incluya|tenga|tengan|traiga|traigan|lleve|lleven|venga con|vengan con|vaya con|vayan con|le echen|le pongan)';
const NO_PONER = new RegExp(`\\b(?:no quiero que|que no|no)\\s+(?:le |les |me |nos |se )?(?:(?:vayan|vaya|van|va) a\\s+)?${VERBOS_PONER}\\s+(.+)$`);
const SIN = /\b(sin)\s+(?!(?:domicilio|problema|problemas|embargo|nada|novedad|novedades|cambio|cambios|observaci|recomendaci|borde|bordes|afan|prisa|falta|duda|dudas|mas|nadie|eso)\b)(.+)$/;
const CANTIDAD_ING = /\b((?:con |bien )?(?:poca|poco|pocas|pocos|mucha|mucho|muchas|muchos|extra|bastante|harta|harto|hartas|hartos|doble|menos|abundante)\s+(?!(?:plata|tiempo|hambre|gente|personas|gusto|gustos|carino|cariño|amor|gracias|frio|calor|afan|afán|prisa|suerte|exito|éxito)\b)[a-zñáéíóú]+(?:\s+(?:de\s+)?[a-zñáéíóú]+){0,2})$/;
const OTRAS = [
  /\b((?:la |las |el |los )?(?:salsa|salsas|queso|ensalada|papas?|cebolla|vegetales)\s+(?:aparte|por aparte|separad[oa]s?))\b/,
  /\b(aparte (?:la |las |el |los )?(?:salsa|salsas|queso|ensalada|papas?|cebolla|vegetales))\b/,
  /\b(bien (?:asad[oa]s?|cocid[oa]s?|tostad[oa]s?|dorad[oa]s?|frit[oa]s?|calientes?|crocantes?|crujientes?|gratinad[oa]s?))\b/,
  /\b(t[eé]rmino (?:medio|tres cuartos|3\/4|azul|bien asado))\b/,
  /\b((?:partid[oa]s?|picad[oa]s?|cortad[oa]s?) en (?:\w+\s*){1,3})$/,
  /\b(que (?:venga|vengan|vaya|vayan) (?:sin|con) .+)$/,
];
// Frases que NO son observaciones aunque tengan las palabras ("¿tiene salsa de maíz?").
const PREGUNTA_INGREDIENTE = /\b(tiene|tienen|trae|traen|lleva|llevan|viene con|vienen con|que trae|que lleva)\b/;
const RELLENO_FINAL = /\s*(?:,|\by\b)?\s*(?:por favor|porfa|porfavor|xfa|xf|plis|gracias|muchas gracias|ok|listo|vale)\s*$/;

function limpiarObs(t) {
  return String(t).replace(RELLENO_FINAL, '').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:!?-]+$/g, '').trim();
}
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** La frase con las tildes del texto original ("salsa de maiz" → "salsa de maíz"). */
function conTildes(original, normal, frase) {
  const o = original.normalize('NFC');
  const plano = o.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const i = normal.indexOf(frase);
  if (i < 0 || plano !== normal) return frase;
  return o.slice(i, i + frase.length).toLowerCase();
}

/**
 * Observaciones del texto y el texto que queda sin ellas (para buscar platos sin que "salsa de maíz"
 * traiga los platos con maíz).
 * @returns {{ observaciones: string[], resto: string }}
 */
export function observacionesEnTexto(texto) {
  const original = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (!original) return { observaciones: [], resto: '' };
  const normal = normalizar(original);
  const obs = [];
  const quitar = [];
  // Cláusulas: por signos y por " y " / " pero " (así "sin cebolla y sin tomate" da dos observaciones).
  const clausulas = normal.split(/[.;!?¿¡\n]+|,\s*|\s+(?:y|pero|e)\s+(?=(?:sin|con|no|poca|poco|mucha|mucho|extra|bien|la salsa|que no|aparte)\b)/).map((c) => c.trim()).filter(Boolean);
  for (const c of clausulas) {
    const pregunta = PREGUNTA_INGREDIENTE.test(c) && !/\b(sin|no)\b/.test(c);
    if (pregunta) continue;
    let m = c.match(NO_PONER);
    if (m && m[1]) {
      const objeto = limpiarObs(m[1]).replace(/^(?:la|el|los|las|nada de|ningun[ao]?)\s+/, '');
      if (objeto && objeto.split(' ').length <= 6) { obs.push(`Sin ${conTildes(original, normal, objeto)}`); quitar.push(m[0]); continue; }
    }
    m = c.match(SIN);
    if (m) {
      const objeto = limpiarObs(m[2]);
      if (objeto && objeto.split(' ').length <= 6) { obs.push(`Sin ${conTildes(original, normal, objeto)}`); quitar.push(m[0]); continue; }
    }
    m = c.match(CANTIDAD_ING);
    if (m) { const f = limpiarObs(m[1]); obs.push(mayuscula(conTildes(original, normal, f))); quitar.push(m[0]); continue; }
    for (const re of OTRAS) {
      m = c.match(re);
      if (m) { const f = limpiarObs(m[1]); obs.push(mayuscula(conTildes(original, normal, f))); quitar.push(m[0]); break; }
    }
  }
  let resto = normal;
  for (const q of quitar) resto = resto.replace(q, ' ');
  resto = resto.replace(/\b(?:y|pero|e)\s*$/, '').replace(/\s+/g, ' ').replace(/^[\s,.;]+|[\s,.;]+$/g, '').trim();
  return { observaciones: [...new Set(obs)], resto };
}

/** "No", "ninguna", "así está bien", "nada" → el cliente no tiene observaciones. */
export const sinObservaciones = (texto) => /^(no+|nop|nope|ninguna|ninguno|nada|ningun[ao]?|no gracias|no señor[ae]?|no senor[ae]?|asi esta bien|asi esta perfecto|asi|normal|todo normal|todo bien|como viene|como venga|sin observaciones|sin observacion|sin recomendaciones|no tengo|no hay|ok|listo|dale|perfecto|esta bien|no,? (gracias|asi esta bien|ninguna|nada))[\s!.👍🙏😊]*$/.test(normalizar(texto));

// ---------------------------------------------------------------------------
//  Pedido escrito
// ---------------------------------------------------------------------------

/** ¿El cliente está pidiendo/comprando (no preguntando)? */
const COMPRA = /\b(quiero|quisiera|queremos|deseo|deseamos|necesito|necesitamos|regalame|regaleme|regalenme|regalanos|dame|deme|denme|danos|mandame|mandeme|manden|mandenme|traeme|traigame|vendeme|vendame|ponme|pongame|anotame|anoteme|agregame|agregueme|enviame|envieme|pideme|me (?:regala|regalas|regalan|da|das|dan|trae|traes|traen|manda|mandas|mandan|vende|vendes|venden|pone|pones|ponen|envia|envias|envian|anota|anotas|agrega|agregas|puedes vender|puede vender|pueden vender|pueden mandar|puedes mandar|pueden regalar|puedes regalar)|para (?:pedir|pedirte|pedirle|pedirles|ordenar|encargar)|pedirte|pedirle|pedirles|ordenar|encargar|voy a (?:querer|pedir|llevar)|vamos a (?:querer|pedir|llevar)|me llevo|nos llevamos|agrega|agregue|agregale|sumale|suma)\b/;
const EMPIEZA_CANTIDAD = /^(?:y\s+|tambien\s+|ademas\s+|otra?\s+)?(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d{1,2})\b/;
export const esCompra = (texto) => {
  const t = normalizar(texto).replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  return COMPRA.test(t) || EMPIEZA_CANTIDAD.test(t);
};

const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const UNIDAD = '(?:porciones|porcion|personas|persona|pax|litros?|lts?|l|ml|oz|onzas|carnes|sabores|gramos|gr|g)';
/** Números escritos que identifican la variante ("para 4 personas", "1.5", "litro y medio", "personal"). */
function numerosVariante(t) {
  const s = t.replace(/\blitro y medio\b/g, '1.5').replace(/(\d),(\d)/g, '$1.$2');
  const out = new Set();
  for (const m of s.matchAll(/\b(\d+(?:\.\d+)?)\b/g)) out.add(m[1]);
  for (const m of s.matchAll(/\b(dos|tres|cuatro|cinco|seis|ocho|doce)\s+(?=personas|porciones)/g)) out.add(String(NUM[m[1]] ?? { doce: 12, ocho: 8, seis: 6 }[m[1]]));
  return out;
}
const numerosNombre = (nombre) => new Set([...normalizar(nombre).replace(/(\d),(\d)/g, '$1.$2').matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => m[1]));

/** Cantidad pedida en un pedazo: "2 perros" → 2; "picada para 4 personas" → 1 (el 4 es de la variante). */
function cantidadDe(t, consumidos = new Set()) {
  const s = t.replace(/(\d),(\d)/g, '$1.$2');
  const re = new RegExp(`\\b(\\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\\b(?!\\s*(?:\\.\\d|${UNIDAD}\\b))`, 'g');
  for (const m of s.matchAll(re)) {
    const v = /\d/.test(m[1]) ? Number(m[1]) : NUM[m[1]];
    if (/\d/.test(m[1]) && consumidos.has(m[1])) continue;
    const antes = s.slice(Math.max(0, m.index - 6), m.index);
    if (/para\s*$/.test(antes)) continue; // "para 4" (personas)
    if (v >= 1 && v <= 30) return v;
  }
  return 1;
}

/** Un pedazo del pedido → { id, nombre, cantidad } o null si no se sabe cuál es (varias opciones). */
export function resolverPedazo(pedazo) {
  const res = buscarLocal(pedazo);
  if (!res.length) return { estado: 'nada' };
  const tope = res[0].score;
  let cand = res.filter((r) => r.score >= tope - 0.01);
  const nums = numerosVariante(normalizar(pedazo));
  if (cand.length > 1 && nums.size) {
    const conNum = cand.filter((r) => [...numerosNombre(r.e.nombre)].some((n) => nums.has(n)));
    if (conNum.length) cand = conNum;
  }
  if (cand.length > 1) {
    // "personal" / "familiar" / "pequeña"… palabras de la variante que solo una tiene.
    const ws = normalizar(pedazo).split(' ');
    const conPalabra = cand.filter((r) => ws.some((w) => w.length >= 4 && normalizar(r.e.nombre).split(' ').includes(w) && cand.filter((o) => normalizar(o.e.nombre).split(' ').includes(w)).length === 1));
    if (conPalabra.length === 1) cand = conPalabra;
  }
  if (cand.length !== 1) return { estado: 'dudoso', opciones: cand.map((r) => r.e.id) };
  const e = cand[0].e;
  const cantidad = cantidadDe(normalizar(pedazo), numerosNombre(e.nombre));
  return { estado: 'ok', id: e.id, nombre: e.nombre, cantidad, precio: precios[e.nombre] ?? e.precio ?? 0 };
}

/**
 * Pedido escrito → { items: [{ id, nombre, cantidad, precio }], dudosos: [pedazo], nada: [pedazo] }.
 * Divide por comas, " y ", " más ", saltos de línea ("una picada para 4 y 2 coca colas personales").
 */
export function productosEnTexto(texto) {
  const t = normalizar(texto).replace(/[¿?¡!]/g, ' ');
  const pedazos = t.split(/\n|,|;|\s+\+\s+|\s+(?:y|mas|tambien|ademas|con)\s+(?=(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d{1,2})\b)/).map((p) => p.trim()).filter(Boolean);
  const items = [];
  const dudosos = [];
  const nada = [];
  for (const p of pedazos) {
    const r = resolverPedazo(p);
    if (r.estado === 'ok') {
      const ya = items.find((i) => i.id === r.id);
      if (ya) ya.cantidad += r.cantidad; else items.push({ id: r.id, nombre: r.nombre, cantidad: r.cantidad, precio: r.precio });
    } else if (r.estado === 'dudoso') dudosos.push(p);
    else nada.push(p);
  }
  return { items, dudosos, nada };
}
