// Paso 1 — Seti: ir a "Consulta de VEP" (Pagos → Consulta de VEP).
//
// Seti se abre con abrirSeti de DDJJ pendientes (mismo servicio, mismo buscador "ddjj y").
// Ruta por hash: cambiarla navega sin recargar (la sesión sigue). Plan B: el menú lateral.
// La pantalla está lista cuando el desplegable "Cuit del Contribuyente" tiene opciones.

const { cerrarAvisos, esperar } = require('../../ddjjPendientes/codigoXpagina/_seti.js');

const RUTA_CONSULTA_VEPS = '#/pago/consulta-veps';
const SELECTOR_OPCION_CUIT = 'li[id^="cuitcontribuyente-multiselect-option-"]';
const TIMEOUT_PANTALLA = 30000;

/**
 * @param {import('puppeteer').Page} page  Pestaña de Seti.
 */
async function irAConsultaVeps(page) {
    await page.evaluate((ruta) => { window.location.hash = ruta; }, RUTA_CONSULTA_VEPS);
    try {
        await page.waitForSelector(SELECTOR_OPCION_CUIT, { timeout: TIMEOUT_PANTALLA });
    } catch (_) {
        console.warn('        [ConsultaVeps] La ruta directa no cargó; voy por el menú...');
        await page.evaluate(() => {
            const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
            const titulo = Array.from(document.querySelectorAll('.card-title'))
                .find(t => norm(t.textContent) === 'pagos');
            if (titulo) titulo.click();
        });
        await page.waitForSelector('#menuConsultaVep-link', { timeout: TIMEOUT_PANTALLA })
            .catch(() => { throw new Error('Seti: no apareció el menú "Consulta de VEP".'); });
        await cerrarAvisos(page, { ventanaMs: 2000 });
        await page.evaluate(() => document.querySelector('#menuConsultaVep-link').click());
        await page.waitForSelector(SELECTOR_OPCION_CUIT, { timeout: TIMEOUT_PANTALLA })
            .catch(() => { throw new Error('Seti: no cargó la lista de contribuyentes de "Consulta de VEP".'); });
    }

    // El tour de bienvenida puede aparecer al entrar a la sección.
    await cerrarAvisos(page, { ventanaMs: 2500 });
    await esperar(300);
}

module.exports = { irAConsultaVeps };
