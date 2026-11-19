// _ventanas.js — pestañas/ventanas que abre AFIP (PDF en pestaña nueva, popup del acuse).
//
// Regla (gotcha 1 de la guía): escuchar la pestaña nueva ANTES del click que la abre.
// Uso:
//   const espera = esperarPestanaNueva(browser, { urlIncluye: 'detalle-ticket' });
//   await clickQueAbre();
//   const pestana = await espera.pestana(30000);   // null si no apareció
//   espera.cancelar();                              // siempre (en finally)

const esperar = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Empieza a escuchar pestañas nuevas. Cada pestaña se "agarra" apenas se crea y se le
 * engancha un escucha de respuestas, así no se pierde el PDF si llega enseguida.
 * @param {import('puppeteer').Browser} browser
 * @param {Object} [opciones]
 * @param {string} [opciones.urlIncluye]  quedarse solo con la pestaña cuya URL contiene esto
 */
function esperarPestanaNueva(browser, { urlIncluye } = {}) {
    const vistas = [];   // [{ page, pdf: Buffer|null }]

    const alCrear = async (target) => {
        if (target.type() !== 'page') return;
        try {
            const page = await target.page();
            if (!page) return;
            const entrada = { page, pdf: null };
            page.on('response', async (resp) => {
                try {
                    const tipo = (resp.headers()['content-type'] || '').toLowerCase();
                    if (!tipo.includes('pdf') || entrada.pdf) return;
                    const buf = await resp.buffer();
                    if (esPdf(buf)) entrada.pdf = buf;
                } catch (_) { /* respuesta ya liberada (redirect, pestaña cerrada) */ }
            });
            vistas.push(entrada);
        } catch (_) { /* pestaña que murió al nacer */ }
    };
    browser.on('targetcreated', alCrear);

    const elegida = () => vistas.find(v => !urlIncluye || (v.page.url() || '').includes(urlIncluye)) || null;

    return {
        /** Espera la pestaña (con su URL ya puesta si se pidió urlIncluye). */
        async pestana(timeout = 30000) {
            const fin = Date.now() + timeout;
            while (Date.now() < fin) {
                const v = elegida();
                if (v) return v;
                await esperar(250);
            }
            return null;
        },
        /** Todas las pestañas que se abrieron desde que se empezó a escuchar. */
        todas: () => vistas.slice(),
        cancelar: () => browser.off('targetcreated', alCrear)
    };
}

function esPdf(buf) {
    return !!buf && buf.length > 500 && Buffer.from(buf).subarray(0, 4).toString() === '%PDF';
}

/**
 * Saca los bytes del PDF de una pestaña que muestra (o bajó) un PDF.
 * 1) el que capturó el escucha de respuestas; 2) si no, se pide de nuevo la URL desde
 *    adentro de la pestaña (sirve para direcciones normales y para "blob:").
 * @param {{page, pdf}} vista  de esperarPestanaNueva
 * @returns {Promise<{pdf: Buffer, url: string, como: string}>}
 */
async function pdfDePestana(vista, timeout = 30000) {
    const { page } = vista;
    const fin = Date.now() + timeout;
    let ultimoError = '';
    while (Date.now() < fin) {
        if (vista.pdf) return { pdf: vista.pdf, url: page.url(), como: 'respuesta' };
        const url = page.url();
        if (url && url !== 'about:blank') {
            try {
                const base64 = await page.evaluate(async () => {
                    const r = await fetch(location.href, { credentials: 'include' });
                    const bytes = new Uint8Array(await r.arrayBuffer());
                    let s = '';
                    for (let i = 0; i < bytes.length; i += 0x8000) {
                        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
                    }
                    return btoa(s);
                });
                const buf = Buffer.from(base64, 'base64');
                if (esPdf(buf)) return { pdf: buf, url, como: url.startsWith('blob:') ? 'blob' : 'url' };
                ultimoError = `la pestaña no trae un PDF (${buf.length} bytes)`;
            } catch (e) {
                ultimoError = e.message;
            }
        }
        await esperar(500);
    }
    throw new Error(`No se pudo leer el PDF de la pestaña nueva (${page.url()}): ${ultimoError || 'no cargó'}`);
}

async function cerrar(vista) {
    if (vista && vista.page && !vista.page.isClosed()) await vista.page.close().catch(() => {});
}

module.exports = { esperarPestanaNueva, pdfDePestana, esPdf, cerrar, esperar };
