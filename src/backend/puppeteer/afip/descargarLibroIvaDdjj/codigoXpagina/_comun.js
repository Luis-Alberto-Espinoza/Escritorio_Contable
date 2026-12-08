// Utilidades de Descargar Libro IVA y DDJJ.
//
// Portal IVA (siapweb.cloud.afip.gob.ar/iva, React) → "Declaraciones juradas presentadas":
//   - Libro IVA (#/livas.anteriores): por fila "Ver" lleva a IVA Simple (liva.afip.gob.ar),
//     donde están los botones Acuse y Presentación (descargas directas de PDF).
//   - Declaración Jurada de IVA (#/declaraciones.anteriores): por fila "Descargar acuse de
//     recibo" (pestaña nueva, api/dj/acuse/<nroTransaccion> → Seti) y "Descargar formulario"
//     (solo F.2051: lleva a siapweb-f2051 "Comprobante Declaración Jurada", para imprimir).
// Cada fila de la tabla es UNA presentación (la original y cada rectificativa, por separado).

const esperar = (ms) => new Promise(r => setTimeout(r, ms));

const soloDigitos = (s) => String(s || '').replace(/\D/g, '');

function esPdf(buf) {
    return !!buf && buf.length > 500 && Buffer.from(buf).subarray(0, 4).toString() === '%PDF';
}

/** "10/2026" → "202610" (null si no se entiende) */
function periodoAAAAMM(texto) {
    const m = String(texto || '').match(/(\d{1,2})\/(\d{4})/);
    return m ? `${m[2]}${m[1].padStart(2, '0')}` : null;
}

/** "202610" → "10/2026" */
const verMes = (aaaamm) => `${aaaamm.slice(4)}/${aaaamm.slice(0, 4)}`;

/** "DJ Original" → "Original" · "DJ 1° rectificativa" → "Rect1" (para el nombre del archivo) */
function secuenciaCorta(texto) {
    const t = String(texto || '');
    if (/original/i.test(t)) return 'Original';
    const m = t.match(/(\d+)\s*[°º]?\s*rectif/i);
    if (m) return `Rect${m[1]}`;
    return t.replace(/^\s*DJ\s*/i, '').trim() || 'SinSecuencia';
}

// Corre en el navegador: print() pasa a ser una marca (el diálogo de Chrome congela Puppeteer).
function neutralizarPrint() {
    window.print = () => { window.__printLlamado = true; };
}

/** PDF de la página tal cual la imprimiría Chrome ("Guardar como PDF"). */
async function imprimirPagina(page) {
    await page.evaluateOnNewDocument(neutralizarPrint).catch(() => {});
    await page.evaluate(neutralizarPrint).catch(() => {});
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 10000 }).catch(() => {});
    const pdf = Buffer.from(await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' }
    }));
    if (!esPdf(pdf)) throw new Error('El PDF generado salió vacío o inválido.');
    return pdf;
}

/** Cierra todas las pestañas menos la del portal AFIP (la del login). */
async function cerrarOtrasPestanas(page) {
    const pages = await page.browser().pages().catch(() => []);
    for (const p of pages) {
        if (p !== page && !p.isClosed()) await p.close().catch(() => {});
    }
    await page.bringToFront().catch(() => {});
}

module.exports = {
    esperar, soloDigitos, esPdf, periodoAAAAMM, verMes, secuenciaCorta,
    neutralizarPrint, imprimirPagina, cerrarOtrasPestanas
};
