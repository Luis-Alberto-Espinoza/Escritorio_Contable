// Paso 1 — Acciones → "PDF" de una fila de la lista de fenix.
//
// Abre una pestaña NUEVA con el PDF en el visor del navegador; la lista de fenix queda donde
// estaba. Se sacan los bytes del PDF (no se usa el visor) y se cierra la pestaña.

const { abrirAccion } = require('../../DECLARACION_JURADA/codigoXpagina/_busquedaFenix.js');
const { esperarPestanaNueva, pdfDePestana, cerrar } = require('./_ventanas.js');

const TIMEOUT_PESTANA = 30000;
const TIMEOUT_PDF = 45000;

/**
 * @param {import('puppeteer').Page} fenix  con la lista de resultados a la vista
 * @param {Object} fila                     de parseResultados (cuit, est, periodo, fechaMod)
 * @returns {Promise<Buffer>} el PDF
 */
async function descargarPdf(fenix, fila) {
    const espera = esperarPestanaNueva(fenix.browser());
    let vista = null;
    try {
        const accion = await abrirAccion(fenix, fila, 'PDF');
        if (!accion.ok) throw new Error(`No se pudo elegir "PDF": ${accion.motivo}`);

        vista = await espera.pestana(TIMEOUT_PESTANA);
        if (!vista) throw new Error('"PDF" no abrió la pestaña con el PDF (30 s)');

        const { pdf, como } = await pdfDePestana(vista, TIMEOUT_PDF);
        console.log(`        [DdjjDescargas] PDF ${fila.cuit} ${fila.periodo}: ${pdf.length} bytes (${como})`);
        return pdf;
    } finally {
        espera.cancelar();
        // Cerrar TODAS las que se hayan abierto (si AFIP abrió más de una, no dejar basura).
        for (const v of espera.todas()) await cerrar(v);
        await fenix.bringToFront().catch(() => {});
    }
}

module.exports = { descargarPdf };
