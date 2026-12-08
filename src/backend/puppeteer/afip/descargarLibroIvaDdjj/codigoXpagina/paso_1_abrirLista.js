// Paso 1 — Portal IVA → representar al cliente → "Declaraciones juradas presentadas" →
// Libro IVA o Declaración Jurada de IVA → leer las filas de la tabla.
//
// Abrir Portal IVA y elegir el representado se reusa de Importar Libro IVA.
// Los botones se eligen por su aria-label fijo (el texto "CONSULTAR" se repite).
// Si un botón no aparece, plan B: la ruta por hash (navega sin perder la sesión).
//
// Error ≠ vacío (gotcha 13): la lista se da por cargada cuando respondió la API de la app
// (api/app/livas_anteriores o api/app/ddjj_anteriores). Si respondió bien y no hay filas,
// el cliente no tiene presentaciones; si no respondió y no hay filas, es error.

const { abrirPortalIva } = require('../../importarLibroIva/codigoXpagina/paso_1_abrirPortalIva.js');
const { elegirRepresentado } = require('../../importarLibroIva/codigoXpagina/paso_2_elegirRepresentado.js');
const { esperar } = require('./_comun.js');

const LISTAS = {
    libro: {
        nombre: 'Libro IVA',
        boton: 'button[aria-label*="iva.home.btn.declaraciones.anteriores.LibroIVA"]',
        ruta: '#/livas.anteriores',
        api: 'api/app/livas_anteriores'
    },
    ddjj: {
        nombre: 'Declaración Jurada de IVA',
        boton: 'button[aria-label*="iva.home.btn.declaraciones.anteriores.portal"]',
        ruta: '#/declaraciones.anteriores',
        api: 'api/app/ddjj_anteriores'
    }
};

// "Declaraciones juradas presentadas" → CONSULTAR, en la home de Portal IVA.
const BTN_PRESENTADAS = 'button[aria-label*="iva.home.btn.declaraciones.anteriores.alt"]';

const TIMEOUT_BOTON = 20000;
const TIMEOUT_API = 60000;
const TIMEOUT_FILAS = 15000;

/** Click real (mouse de Puppeteer) si el botón aparece; false si no. */
async function clickSiAparece(page, selector, timeout) {
    const el = await page.waitForSelector(selector, { visible: true, timeout }).catch(() => null);
    if (!el) return false;
    await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await el.click();
    return true;
}

// Corre en el navegador: las filas de todas las tablas, con sus columnas por encabezado.
function leerFilasEnPagina() {
    const limpio = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const filas = [];
    document.querySelectorAll('#main table').forEach(tabla => {
        const encabezados = Array.from(tabla.querySelectorAll('thead th')).map(th => limpio(th.textContent).toLowerCase());
        const col = (nombre) => encabezados.findIndex(h => h.startsWith(nombre));
        const iPeriodo = col('período'), iForm = col('formulario'), iSec = col('secuencia');
        const iFecha = encabezados.findIndex(h => h.includes('presentaci'));
        tabla.querySelectorAll('tbody tr').forEach(tr => {
            const tds = Array.from(tr.children).map(td => limpio(td.textContent));
            const botones = Array.from(tr.querySelectorAll('button'))
                .map(b => b.getAttribute('title') || b.getAttribute('data-original-title') || '')
                .filter(Boolean);
            filas.push({
                periodo: tds[iPeriodo] || '',
                formulario: (tds[iForm] || '').replace(/^F\.?\s*/i, ''),
                secuencia: tds[iSec] || '',
                fecha: tds[iFecha] || '',
                botones
            });
        });
    });
    return filas;
}

/**
 * @param {import('puppeteer').Page} page   Pestaña del portal AFIP (logueada).
 * @param {string} cuit                     Cliente (objetivo).
 * @param {'libro'|'ddjj'} tipo
 * @returns {Promise<{portal: import('puppeteer').Page, filas: Array<{periodo, formulario, secuencia, fecha, botones}>}>}
 */
async function abrirLista(page, cuit, tipo) {
    const lista = LISTAS[tipo];
    const portal = await abrirPortalIva(page);
    await elegirRepresentado(portal, cuit);

    // Escuchar la API ANTES de los clicks que la disparan.
    let respuestaApi = null;
    const escucha = portal.waitForResponse(r => r.url().includes(lista.api), { timeout: TIMEOUT_API })
        .then(r => { respuestaApi = r; }, () => {});

    const porBotones = await clickSiAparece(portal, BTN_PRESENTADAS, TIMEOUT_BOTON)
        && await clickSiAparece(portal, lista.boton, TIMEOUT_BOTON);
    if (!porBotones) {
        console.warn(`        [DescargarLibroIvaDdjj] No encontré los botones de "${lista.nombre}": voy por la ruta ${lista.ruta}`);
        await portal.evaluate(ruta => { window.location.hash = ruta; }, lista.ruta);
    }

    await escucha;
    if (respuestaApi && !respuestaApi.ok()) {
        throw new Error(`Portal IVA no devolvió la lista de ${lista.nombre} (HTTP ${respuestaApi.status()}).`);
    }

    // Filas dibujadas (con la API ya respondida, un rato para que React las pinte).
    const hayFilas = await portal.waitForFunction(() => document.querySelectorAll('#main table tbody tr').length > 0,
        { timeout: TIMEOUT_FILAS }).then(() => true, () => false);
    if (!hayFilas && !respuestaApi) {
        throw new Error(`No cargó la lista de ${lista.nombre} (sin respuesta de Portal IVA).`);
    }
    if (hayFilas) await esperar(500);

    const filas = await portal.evaluate(leerFilasEnPagina);
    console.log(`        [DescargarLibroIvaDdjj] ${cuit} ${lista.nombre}: ${filas.length} presentación(es) en la lista`);
    return { portal, filas };
}

/**
 * Botón de una fila, buscando la fila por período + secuencia + fecha (no por posición:
 * la lista se vuelve a abrir entre una fila y otra).
 * @returns {Promise<import('puppeteer').ElementHandle|null>}
 */
async function botonDeFila(portal, fila, titulo) {
    const handle = await portal.evaluateHandle((f, titulo) => {
        const limpio = (s) => String(s || '').replace(/\s+/g, ' ').trim();
        for (const tr of document.querySelectorAll('#main table tbody tr')) {
            const textos = Array.from(tr.children).map(td => limpio(td.textContent));
            if (!textos.includes(f.periodo) || !textos.includes(f.secuencia) || !textos.includes(f.fecha)) continue;
            return Array.from(tr.querySelectorAll('button')).find(b =>
                (b.getAttribute('title') || b.getAttribute('data-original-title')) === titulo) || null;
        }
        return null;
    }, fila, titulo);
    return handle.asElement();
}

/** Click real en el botón de una fila. Tira error si no está. */
async function clickEnFila(portal, fila, titulo) {
    const boton = await botonDeFila(portal, fila, titulo);
    if (!boton) throw new Error(`No encontré el botón "${titulo}" de ${fila.periodo} (${fila.secuencia}).`);
    await boton.evaluate(b => b.scrollIntoView({ block: 'center' }));
    await boton.click();
}

module.exports = { abrirLista, clickEnFila, LISTAS };
