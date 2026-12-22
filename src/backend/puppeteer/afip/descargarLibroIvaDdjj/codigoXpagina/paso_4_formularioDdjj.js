// Paso 4 — Declaración Jurada de IVA: "Descargar formulario" de una fila → PDF.
//
// Relevado (páginas guardadas + código de Portal IVA, 2026-12-07):
//   - Solo el F.2051 tiene el botón: navega la MISMA pestaña a siapweb-f2051
//     (#/report.comprobante, "Comprobante Declaración Jurada | MM/AAAA") con un botón de
//     imprimir (react-to-print, sin PDF del servidor): se imprime solo el bloque .preimpresion,
//     igual que ese botón. La lista se pierde: el flujo la vuelve a abrir.
//   - Formularios viejos (F.2002, F.731) no tienen "Descargar formulario": solo el acuse.

const { clickEnFila } = require('./paso_1_abrirLista.js');
const { esperar, soloDigitos, imprimirPagina } = require('./_comun.js');

const TIMEOUT_FORMULARIO = 90000;
const BTN_FORMULARIO = 'Descargar formulario';

const tieneFormulario = (fila) => (fila.botones || []).includes(BTN_FORMULARIO);

/** Página "Comprobante Declaración Jurada" de siapweb-f2051 ya armada (misma pestaña u otra). */
async function esperarComprobante(portal) {
    const fin = Date.now() + TIMEOUT_FORMULARIO;
    while (Date.now() < fin) {
        for (const p of await portal.browser().pages()) {
            if (!/siapweb-f2051/.test(p.url())) continue;
            const listo = await p.evaluate(() => /comprobante declaraci/i.test(document.body ? document.body.innerText : '')
                && /determinaci[oó]n del impuesto/i.test(document.body.innerText)).catch(() => false);
            if (listo) return p;
        }
        await esperar(1000);
    }
    throw new Error('"Descargar formulario" no mostró el Comprobante de la Declaración Jurada (90 s).');
}

/**
 * OJO: deja la pestaña del portal en otra app (la lista hay que volver a abrirla).
 * @returns {Promise<Buffer>} el PDF del formulario
 */
async function descargarFormulario(portal, cuit, fila) {
    await clickEnFila(portal, fila, BTN_FORMULARIO);
    const comprobante = await esperarComprobante(portal);
    await comprobante.bringToFront().catch(() => {});

    const texto = await comprobante.evaluate(() => document.body.innerText).catch(() => '');
    if (!soloDigitos(texto).includes(soloDigitos(cuit))) {
        throw new Error('El comprobante que abrió ARCA no es de este CUIT.');
    }
    if (!texto.includes(fila.periodo)) {
        throw new Error(`El comprobante que abrió ARCA no es del período ${fila.periodo}.`);
    }
    // Que terminen de dibujarse los importes.
    await esperar(1500);
    // Como el botón imprimir de ARCA: solo el formulario, sin barra, título ni texto de la pantalla.
    // Se oculta todo lo que no es el formulario (moverlo le haría perder los estilos de ARCA).
    // Se puede pisar la página: después el flujo vuelve a abrir la lista.
    const aislado = await comprobante.evaluate(() => {
        const formulario = document.querySelector('.preimpresion');
        if (!formulario) return false;
        for (let n = formulario; n && n !== document.body; n = n.parentElement) {
            for (const hermano of n.parentElement.children) {
                if (hermano !== n) hermano.style.setProperty('display', 'none', 'important');
            }
        }
        return true;
    }).catch(() => false);
    if (!aislado) throw new Error('No encontré el formulario en la página del Comprobante de ARCA.');
    return await imprimirPagina(comprobante);
}

module.exports = { descargarFormulario, tieneFormulario };
