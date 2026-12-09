// atm/codigoXpagina/pantallaLibreAtm.js
// ¿La página de ATM está libre para hacer clic? Los carteles de Bootstrap 3 de Mis Trámites
// ponen un fondo oscuro (.modal-backdrop) que se come los clics sin dar error. Si un cartel
// se cierra durante su animación de entrada, el fondo puede quedar huérfano: se espera a
// que se vaya y, si no, se saca y se anota en el log.

/**
 * Lo que hay a la vista en la página. Corre DENTRO de la página.
 * @returns {{ modales: string[], fondos: number }}
 */
function estadoPantallaEnPagina() {
    const visible = (el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
    };
    const modales = Array.from(document.querySelectorAll('.modal'))
        .filter(visible)
        .map(m => {
            const titulo = (m.querySelector('.modal-title')?.textContent || '').replace(/\s+/g, ' ').trim();
            return `${m.id || '(sin id)'}${titulo ? ` "${titulo}"` : ''}`;
        });
    const fondos = Array.from(document.querySelectorAll('.modal-backdrop')).filter(visible).length;
    return { modales, fondos };
}

/** ¿Ni cartel ni fondo a la vista? Corre DENTRO de la página (autocontenida: puppeteer la serializa). */
function pantallaLibreEnPagina() {
    const visible = (el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
    };
    return !Array.from(document.querySelectorAll('.modal, .modal-backdrop')).some(visible);
}

/**
 * Espera a que no haya ningún cartel ni fondo a la vista. Si al final quedan SOLO fondos
 * (sin cartel), son huérfanos: se sacan. Si queda un cartel, no se toca (no se clickea a
 * ciegas): se avisa en el log para saber cuál es.
 * @param {import('puppeteer').Page} page
 * @param {Object} [opciones]
 * @param {number} [opciones.timeout=5000]
 * @param {string} [opciones.etiqueta='pantallaLibreAtm'] - Prefijo del log
 * @returns {Promise<'LIBRE'|'FONDO_SACADO'|'CARTEL_A_LA_VISTA'>}
 */
async function esperarPantallaLibreAtm(page, { timeout = 5000, etiqueta = 'pantallaLibreAtm' } = {}) {
    try {
        await page.waitForFunction(pantallaLibreEnPagina, { timeout });
        return 'LIBRE';
    } catch {
        // sigue abajo: ver qué quedó
    }

    let estado;
    try {
        estado = await page.evaluate(estadoPantallaEnPagina);
    } catch (error) {
        console.warn(`⚠️ [${etiqueta}] No se pudo leer la pantalla: ${error.message}`);
        return 'CARTEL_A_LA_VISTA';
    }

    if (estado.modales.length > 0) {
        console.warn(`⚠️ [${etiqueta}] Sigue a la vista: ${estado.modales.join(', ')} (fondos: ${estado.fondos})`);
        return 'CARTEL_A_LA_VISTA';
    }

    await page.evaluate(() => {
        document.querySelectorAll('.modal-backdrop').forEach(f => f.remove());
        document.body.classList.remove('modal-open');
        document.body.style.paddingRight = '';
    });
    console.warn(`⚠️ [${etiqueta}] Quedó ${estado.fondos} fondo(s) oscuro(s) sin cartel (Bootstrap): se sacaron`);
    return 'FONDO_SACADO';
}

module.exports = { esperarPantallaLibreAtm, estadoPantallaEnPagina };
