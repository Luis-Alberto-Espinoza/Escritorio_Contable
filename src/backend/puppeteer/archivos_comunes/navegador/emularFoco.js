// emularFoco.js
// Hace que Chrome trate la página como enfocada aunque su ventana esté atrás.
//
// Por qué (visto con el registrador 2026-10-08, login ATM): con la ventana sin foco, el evento
// 'focus' del campo llega recién con la primera tecla; lo que la página hace en ese foco
// (máscaras, select(), repintes) cae DESPUÉS del primer dígito y se come o reordena las
// primeras teclas. Con la emulación el foco se entrega en el momento. A diferencia de
// bringToFront, no le saca el foco a la ventana del usuario.
// La sesión CDP queda viva a propósito: si se desconecta, la emulación se apaga.
// Usado por: login ATM, DDJJ (período de la búsqueda de fenix).

const conEmulacion = new WeakSet();   // páginas que ya la tienen (no abrir una sesión CDP por campo)

/**
 * @param {import('puppeteer').Page} page
 * @param {string} [etiqueta]  para el aviso si falla
 */
async function emularFoco(page, etiqueta = 'emularFoco') {
    if (conEmulacion.has(page)) return;
    try {
        const cdp = await page.createCDPSession();
        await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        conEmulacion.add(page);
    } catch (err) {
        // Si falla seguimos: quien escribe verifica y reintenta igual.
        console.warn(`⚠️ [${etiqueta}] No se pudo emular el foco de la página: ${err.message}`);
    }
}

module.exports = { emularFoco };
