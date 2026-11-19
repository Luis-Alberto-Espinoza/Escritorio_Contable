// Paso 2 — Acciones → "Acuse" de una fila de la lista de fenix.
//
// Relevado (2026-11-18, a mano):
//   - fenix cambia de pantalla: "Acuse de presentación Nro: …" con Seti incrustado (iframe,
//     #/presentacion/consulta) y un botón "volver" (volver.png).
//   - Se abre una VENTANA nueva de Seti (#/detalle-ticket) con el acuse: barra con
//     "página 1 de 1", imprimir y un botón de PDF.
// Acá: esperar esa ventana → botón PDF de Seti (el PDF oficial de AFIP, generado con Apache FOP:
// visto en la 1ª corrida real) → cerrarla → "volver" en fenix → esperar la lista otra vez.
// Si la lista no vuelve, se avisa (volvio:false) y el flujo repite la búsqueda.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { abrirAccion, hayListaResultados } = require('../../DECLARACION_JURADA/codigoXpagina/_busquedaFenix.js');
const nav = require('../../DECLARACION_JURADA/codigoXpagina/_navegacion.js');
const { esperarPestanaNueva, pdfDePestana, esPdf, cerrar, esperar } = require('./_ventanas.js');

const TIMEOUT_VENTANA = 40000;
const TIMEOUT_CONTENIDO = 30000;
const TIMEOUT_BOTON_PDF = 20000;
const TIMEOUT_LISTA = 25000;

// Corre en la ventana del acuse: botón de PDF de la barra (no el de imprimir).
function buscarBotonPdf() {
    const txt = (el) => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')]
        .filter(Boolean).join(' ').replace(/\s+/g, ' ').toLowerCase();
    return Array.from(document.querySelectorAll('button, a[role="button"], [role="button"]'))
        .filter(b => b.offsetParent !== null && !b.disabled)
        .find(b => /picture_as_pdf|\bpdf\b|descargar/.test(txt(b)) && !/print|imprimir/.test(txt(b))) || null;
}

/** Espera un .pdf terminado (sin .crdownload) en la carpeta. */
async function esperarArchivoPdf(dir, timeout) {
    const fin = Date.now() + timeout;
    while (Date.now() < fin) {
        const listos = fs.readdirSync(dir).filter(f => /\.pdf$/i.test(f));
        if (listos.length && !fs.readdirSync(dir).some(f => f.endsWith('.crdownload'))) {
            const buf = fs.readFileSync(path.join(dir, listos[0]));
            if (esPdf(buf)) return buf;
        }
        await esperar(300);
    }
    return null;
}

/** El PDF del acuse con el botón PDF de Seti: llega como descarga o en una pestaña nueva. */
async function pdfDeLaVentana(ventana) {
    const page = ventana.page;
    const boton = (await page.evaluateHandle(buscarBotonPdf)).asElement();
    if (!boton) throw new Error('La ventana del acuse no tiene el botón PDF');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddjj_acuse_'));
    const espera = esperarPestanaNueva(page.browser());
    try {
        const cdp = await page.target().createCDPSession();
        await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: tempDir });
        await boton.click();
        const fin = Date.now() + TIMEOUT_BOTON_PDF;
        while (Date.now() < fin) {
            const archivo = await esperarArchivoPdf(tempDir, 500);
            if (archivo) return archivo;
            const otra = espera.todas()[0];
            if (otra) return (await pdfDePestana(otra, Math.max(fin - Date.now(), 5000))).pdf;
        }
        throw new Error('El botón PDF del acuse no bajó nada (20 s)');
    } finally {
        espera.cancelar();
        for (const v of espera.todas()) await cerrar(v);
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

/** "volver" de fenix (botón con volver.png) y esperar la lista. */
async function volverALista(fenix) {
    await fenix.bringToFront().catch(() => {});
    const handle = await fenix.evaluateHandle(() => Array.from(document.querySelectorAll('.v-button')).find(b => {
        if (b.offsetParent === null) return false;
        const img = b.querySelector('img');
        return img && /volver/i.test(img.getAttribute('src') || '');
    }) || null);
    const el = handle.asElement();
    if (!el) {
        console.warn('        [DdjjDescargas] No encontré el botón "volver" de fenix.');
        return false;
    }
    try { await el.scrollIntoView(); } catch (_) {}
    await el.click();
    await nav.esperarVaadinIdle(fenix);
    const ok = await fenix.waitForFunction(hayListaResultados, { timeout: TIMEOUT_LISTA }).then(() => true).catch(() => false);
    if (ok) await esperar(800);   // filas de la tabla
    else console.warn('        [DdjjDescargas] Tras "volver" no apareció la lista de resultados.');
    return ok;
}

/**
 * @param {import('puppeteer').Page} fenix  con la lista de resultados a la vista
 * @param {Object} fila                     de parseResultados
 * @returns {Promise<{pdf: Buffer, volvio: boolean}>}
 */
async function descargarAcuse(fenix, fila) {
    const espera = esperarPestanaNueva(fenix.browser(), { urlIncluye: 'detalle-ticket' });
    let resultado = null;
    let errorAcuse = null;
    try {
        const accion = await abrirAccion(fenix, fila, 'Acuse');
        if (!accion.ok) throw new Error(`No se pudo elegir "Acuse": ${accion.motivo}`);

        const ventana = await espera.pestana(TIMEOUT_VENTANA);
        if (!ventana) {
            const abiertas = espera.todas().map(v => v.page.url()).join(' · ') || 'ninguna';
            throw new Error(`"Acuse" no abrió la ventana del acuse (40 s). Ventanas nuevas: ${abiertas}`);
        }
        await ventana.page.bringToFront().catch(() => {});
        await ventana.page.waitForFunction(() => /acuse de recibo/i.test(document.body ? document.body.innerText : ''),
            { timeout: TIMEOUT_CONTENIDO })
            .catch(() => { throw new Error('La ventana del acuse no mostró el "Acuse de recibo" (30 s)'); });
        await ventana.page.waitForNetworkIdle({ idleTime: 500, timeout: 10000 }).catch(() => {});

        const pdf = await pdfDeLaVentana(ventana);
        console.log(`        [DdjjDescargas] Acuse ${fila.cuit} ${fila.periodo}: ${pdf.length} bytes`);
        resultado = { pdf };
    } catch (e) {
        errorAcuse = e;
    } finally {
        espera.cancelar();
        for (const v of espera.todas()) await cerrar(v);
    }

    // Volver SIEMPRE (también si falló): la fila siguiente arranca desde la lista.
    const volvio = await fenix.evaluate(hayListaResultados).catch(() => false) || await volverALista(fenix);
    if (errorAcuse) {
        errorAcuse.volvio = volvio;
        throw errorAcuse;
    }
    return { ...resultado, volvio };
}

module.exports = { descargarAcuse };
