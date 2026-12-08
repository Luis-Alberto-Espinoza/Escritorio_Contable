// Paso 2 — "Descargar acuse de recibo" de una fila (Libro IVA y DDJJ de IVA, igual en las dos).
//
// Relevado (páginas guardadas + código de Portal IVA, 2026-12-07):
//   El botón hace window.open("api/dj/acuse/<nroTransaccion>"): pestaña NUEVA que termina en
//   Seti (#/presentacion/ticket?nroTransaccion=…) con el "Acuse de recibo de DJ". No baja un
//   archivo: se imprime la pestaña a PDF (si ARCA mandara un PDF, se usa ese tal cual).
//   La lista de Portal IVA queda donde estaba.

const { esperarPestanaNueva, cerrar } = require('../../ddjjDescargas/codigoXpagina/_ventanas.js');
const { clickEnFila } = require('./paso_1_abrirLista.js');
const { esperar, soloDigitos, imprimirPagina } = require('./_comun.js');

const TIMEOUT_PESTANA = 40000;
const TIMEOUT_ACUSE = 40000;

const BTN_ACUSE = 'Descargar acuse de recibo';

/**
 * @param {import('puppeteer').Page} portal  Lista de presentadas a la vista (paso 1).
 * @param {string} cuit
 * @param {Object} fila  de abrirLista
 * @returns {Promise<Buffer>} el PDF del acuse
 */
async function descargarAcuse(portal, cuit, fila) {
    const espera = esperarPestanaNueva(portal.browser());
    try {
        await clickEnFila(portal, fila, BTN_ACUSE);
        const vista = await espera.pestana(TIMEOUT_PESTANA);
        if (!vista) throw new Error('"Descargar acuse de recibo" no abrió la pestaña del acuse (40 s).');
        const page = vista.page;
        await page.bringToFront().catch(() => {});

        // Esperar: o el PDF (respuesta de ARCA) o la página del acuse ya armada (con el código de control).
        const fin = Date.now() + TIMEOUT_ACUSE;
        let enPagina = false;
        while (Date.now() < fin && !vista.pdf) {
            enPagina = await page.evaluate(() => {
                const t = document.body ? document.body.innerText : '';
                return /acuse de recibo/i.test(t) && /c[oó]digo de control/i.test(t);
            }).catch(() => false);
            if (enPagina) break;
            await esperar(500);
        }
        if (vista.pdf) return vista.pdf;
        if (!enPagina) throw new Error(`La pestaña del acuse no mostró el "Acuse de recibo" (${page.url()}).`);

        const texto = await page.evaluate(() => document.body.innerText).catch(() => '');
        if (!soloDigitos(texto).includes(soloDigitos(cuit))) {
            throw new Error('El acuse que abrió ARCA no es de este CUIT.');
        }
        return await imprimirPagina(page);
    } finally {
        espera.cancelar();
        for (const v of espera.todas()) await cerrar(v);
        await portal.bringToFront().catch(() => {});
    }
}

module.exports = { descargarAcuse };
