// Paso 3 — Libro IVA: el ojo ("Ver") de una fila → IVA Simple, Vista Previa → PDF.
//
// Relevado (páginas guardadas 2026-12-07, libroIva/elOjo):
//   - "Ver" hace goToLiva(...): ARCA pasa por auth.afip.gob.ar ("Redireccionando...") y abre
//     IVA Simple en la Vista Previa ("Vista Previa | 10/2026 Original - Presentación enviada el …"):
//     totales de Ventas y Compras + información consolidada. Es lento: se espera hasta 3 min
//     mirando TODAS las pestañas. Deja la pestaña del portal fuera de la lista.
//   - La página deja la variable global `datosPresentacion` (descripcionPeriodo "10/2026",
//     descripcionSecuencia "Original", cuitInformante): se confirma cliente y período antes de imprimir.
// La Vista Previa no tiene un "descargar" propio: se imprime la página a PDF.
// La página no muestra de quién es: antes de imprimir se le agrega arriba una línea con nombre y CUIT.
// Si se pide el Excel, además se baja el zip del botón "XML" (btnDescargarVistaPrevia →
// window.open("descargarPresentacionZIPNew.do?s=false")): se pide esa misma dirección desde la
// página (misma sesión, misma presentación abierta) y vuelve como bytes. Es el archivo real de AFIP.

const { clickEnFila } = require('./paso_1_abrirLista.js');
const { esperar, soloDigitos, imprimirPagina } = require('./_comun.js');

const TIMEOUT_LIVA = 3 * 60000;
const TIMEOUT_CONTENIDO = 30000;
const URL_LIVA = /liva\.afip\.gob\.ar\/liva\//;
const URL_VISTA_PREVIA = 'https://liva.afip.gob.ar/liva/jsp/verVistaPrevia.do';

/** Pestaña de IVA Simple ya cargada, o null. */
async function buscarLiva(browser) {
    for (const p of await browser.pages()) {
        if (!URL_LIVA.test(p.url())) continue;
        const lista = await p.evaluate(() => document.readyState === 'complete').catch(() => false);
        if (lista) return p;
    }
    return null;
}

async function esperarLiva(browser, avisar) {
    const inicio = Date.now();
    while (Date.now() - inicio < TIMEOUT_LIVA) {
        const liva = await buscarLiva(browser);
        if (liva) return liva;
        avisar(`ARCA está abriendo el Libro IVA (${Math.round((Date.now() - inicio) / 1000)} s)…`);
        await esperar(1000);
    }
    throw new Error(`Después de "Ver" no cargó el Libro IVA en ${TIMEOUT_LIVA / 60000} min.`);
}

// Corre en el navegador: ¿está la Vista Previa con los totales ya dibujados?
function vistaPreviaLista() {
    const t = document.body ? document.body.innerText : '';
    return /vista previa\s*\|/i.test(t) && /libro iva ventas/i.test(t) && /libro iva compras/i.test(t);
}

/** Con la Vista Previa a la vista. Si "Ver" dejó otra pantalla de IVA Simple, se va a la Vista Previa. */
async function esperarVistaPrevia(liva) {
    const hay = () => liva.waitForFunction(vistaPreviaLista, { timeout: TIMEOUT_CONTENIDO }).then(() => true, () => false);
    if (await hay()) return;
    console.warn(`        [DescargarLibroIvaDdjj] IVA Simple sin Vista Previa en ${liva.url()}: voy a ${URL_VISTA_PREVIA}`);
    await liva.goto(URL_VISTA_PREVIA, { waitUntil: 'load' });
    if (!await hay()) throw new Error('El Libro IVA no mostró la Vista Previa.');
}

/** Confirma que IVA Simple muestra el libro del cliente, del período y de la secuencia de la fila. */
async function verificarLibro(liva, cuit, fila) {
    const info = await liva.evaluate(() => {
        const d = (typeof datosPresentacion !== 'undefined' && datosPresentacion) || {};
        return {
            periodo: d.descripcionPeriodo || '',
            secuencia: d.descripcionSecuencia || '',
            numeroSecuencia: Number.isFinite(Number(d.secuencia)) && d.secuencia != null ? Number(d.secuencia) : null,
            cuit: String(d.cuitInformante || (typeof gUserEmpresaRepresentadaCUIT !== 'undefined' ? gUserEmpresaRepresentadaCUIT : '') || '')
        };
    });
    if (info.cuit && soloDigitos(info.cuit) !== soloDigitos(cuit)) {
        throw new Error(`IVA Simple abrió el libro de otro CUIT (${info.cuit}).`);
    }
    if (info.periodo && info.periodo !== fila.periodo) {
        throw new Error(`IVA Simple abrió otro período (${info.periodo} en vez de ${fila.periodo}).`);
    }
    // "DJ 1° rectificativa" vs "1° Rectificativa": comparar solo original / número de rectificativa.
    const clave = (s) => /original/i.test(s) ? 'original' : ((String(s).match(/(\d+)/) || [])[1] || '');
    if (info.secuencia && clave(info.secuencia) !== clave(fila.secuencia)) {
        throw new Error(`IVA Simple abrió otra presentación (${info.secuencia} en vez de ${fila.secuencia}).`);
    }
    if (!info.periodo) console.warn(`        [DescargarLibroIvaDdjj] ${cuit} ${fila.periodo}: no pude leer el período del libro (sigo).`);
    return info;
}

const cuitConGuiones = (c) => {
    const d = soloDigitos(c);
    return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d;
};

/** Línea arriba de todo con nombre y CUIT del cliente (la Vista Previa no los muestra). */
async function ponerEncabezado(liva, nombre, cuit) {
    const texto = [nombre, `CUIT ${cuitConGuiones(cuit)}`].filter(Boolean).join(' - ');
    await liva.evaluate((t) => {
        const viejo = document.getElementById('escritorioContableEncabezado');
        if (viejo) viejo.remove();
        const div = document.createElement('div');
        div.id = 'escritorioContableEncabezado';
        div.textContent = t;
        div.style.cssText = 'font: bold 16px Arial, sans-serif; color: #000; background: #fff; padding: 8px 12px; border-bottom: 1px solid #999;';
        document.body.insertBefore(div, document.body.firstChild);
    }, texto);
}

const URL_ZIP = 'descargarPresentacionZIPNew.do?s=false';            // botón XML
const URL_PRESENTACION = 'descargarFormularioPresentacion.do';     // botón Presentación (F.2083)
const TIMEOUT_DESCARGA = 2 * 60000;

/** Pide desde la página (con la sesión de IVA Simple) la misma dirección que usa el botón. */
async function bajarDeLaPagina(liva, url) {
    const base64 = await liva.evaluate(async (url, timeout) => {
        const ctrl = new AbortController();
        const reloj = setTimeout(() => ctrl.abort(), timeout);
        try {
            const r = await fetch(url, { credentials: 'include', signal: ctrl.signal });
            if (!r.ok) throw new Error(`AFIP respondió ${r.status}`);
            const bytes = new Uint8Array(await r.arrayBuffer());
            let bin = '';
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            return btoa(bin);
        } finally {
            clearTimeout(reloj);
        }
    }, url, TIMEOUT_DESCARGA);
    return Buffer.from(base64, 'base64');
}

/** El zip del botón XML de la presentación abierta en IVA Simple. */
async function bajarZip(liva) {
    const zip = await bajarDeLaPagina(liva, URL_ZIP);
    if (zip.length < 4 || zip[0] !== 0x50 || zip[1] !== 0x4b) throw new Error('el botón XML no devolvió un zip');
    return zip;
}

/** El PDF del botón Presentación (formulario F.2083, la DDJJ del Libro IVA Digital). */
async function bajarPresentacion(liva) {
    const pdf = await bajarDeLaPagina(liva, URL_PRESENTACION);
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('el botón Presentación no devolvió un PDF');
    return pdf;
}

/**
 * @param {import('puppeteer').Page} portal  Lista de Libro IVA a la vista (paso 1).
 * @param {string} cuit
 * @param {string} nombre  del cliente, para el encabezado
 * @param {Object} fila  de abrirLista
 * @param {(msg: string) => void} avisar
 * @param {{conZip?: boolean}} [opciones]  conZip: bajar también el zip del botón XML (para el Excel)
 * @returns {Promise<{pdf: Buffer, presentacion?: Buffer, errorPresentacion?: string,
 *          zip?: Buffer, errorZip?: string, numeroSecuencia: number|null}>}
 *          numeroSecuencia: el de `datosPresentacion` (para confirmar que el zip es de esta presentación)
 */
async function descargarVistaPrevia(portal, cuit, nombre, fila, avisar, { conZip = false } = {}) {
    await clickEnFila(portal, fila, 'Ver');
    const liva = await esperarLiva(portal.browser(), avisar);
    await liva.bringToFront().catch(() => {});
    await esperarVistaPrevia(liva);
    const info = await verificarLibro(liva, cuit, fila);
    await esperar(1000);   // que terminen de dibujarse las tablas consolidadas
    // Presentación y zip primero: imprimir agrega la línea del encabezado, ellos no dependen de la pantalla.
    let presentacion, errorPresentacion;
    avisar('Bajando la presentación (F.2083)…');
    try {
        presentacion = await bajarPresentacion(liva);
    } catch (e) {
        errorPresentacion = e.message;
    }
    let zip, errorZip;
    if (conZip) {
        avisar('Bajando el libro completo (botón XML)…');
        try {
            zip = await bajarZip(liva);
        } catch (e) {
            errorZip = e.message;
        }
    }
    await ponerEncabezado(liva, nombre, cuit);
    const pdf = await imprimirPagina(liva);
    return { pdf, presentacion, errorPresentacion, zip, errorZip, numeroSecuencia: info.numeroSecuencia };
}

module.exports = { descargarVistaPrevia };
