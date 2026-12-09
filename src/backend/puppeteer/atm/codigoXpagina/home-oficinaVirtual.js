// atm/codigoXpagina/home-oficinaVirtual.js
// Desde el home de Mis Trámites (ya logueado) abre la Oficina Virtual en una pestaña
// nueva. Lo usan Retenciones, Apremios, Planes de Pago y Constancias.
//
// El botón de ATM llama a navigateTo(...): cartel "Aguarde", token por ajax y un
// formulario con target _blank. Un cartel o su fondo oscuro a la vista se come el clic
// sin dar error: por eso pantalla libre antes, espera con límite y un segundo intento
// llamando a navigateTo directo.

const { esperarPantallaLibreAtm } = require('./pantallaLibreAtm.js');

const SELECTOR_BOTON = 'a.btn.btn-ofv-3[title="Abrir Oficina Virtual"]';
const ESPERA_PESTANA_MS = 15000;
const ETIQUETA = '[OficinaVirtual]';

/**
 * Promesa de la PRIMERA pestaña nueva que aparezca (que no estuviera antes). Hay que
 * crearla ANTES del clic. Con límite: si no aparece, resuelve null.
 */
function esperarPestanaNueva(browser, conocidas, timeout) {
    return browser.waitForTarget(
        t => t.type() === 'page' && !conocidas.has(t),
        { timeout }
    ).then(target => target.page()).catch(() => null);
}

/**
 * Qué hay encima del centro del botón. Si no es el botón (o algo adentro), el clic no le
 * llega: se anota en el log para saber qué lo tapa.
 */
async function diagnosticarBoton(page) {
    return page.evaluate((selector) => {
        const boton = document.querySelector(selector);
        if (!boton) return 'el botón no está en la página';
        const r = boton.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return 'el botón está oculto (sin tamaño)';
        const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!encima) return 'el botón está fuera de la pantalla';
        if (boton === encima || boton.contains(encima)) return '';
        const describir = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
        return `lo tapa ${describir(encima)}`;
    }, SELECTOR_BOTON).catch(error => `no se pudo revisar (${error.message})`);
}

/**
 * Abre la Oficina Virtual y devuelve su pestaña.
 * @param {import('puppeteer').Page} page - El home de Mis Trámites, ya logueado.
 * @returns {Promise<import('puppeteer').Page>}
 */
async function irAOficinaVirtual(page) {
    const browser = page.browser();
    console.log(`${ETIQUETA} Entrando a la Oficina Virtual...`);

    // 1) Pantalla libre: sin carteles ni fondos oscuros que se coman el clic.
    const pantalla = await esperarPantallaLibreAtm(page, { timeout: 5000, etiqueta: 'OficinaVirtual' });
    console.log(`${ETIQUETA} Pantalla antes del clic: ${pantalla}`);

    const tapado = await diagnosticarBoton(page);
    if (tapado) console.warn(`⚠️ ${ETIQUETA} Antes del clic: ${tapado}`);

    // 2) Primer intento: el clic, como una persona.
    const conocidas = new Set(browser.targets());
    let pestana = null;
    try {
        const espera = esperarPestanaNueva(browser, conocidas, ESPERA_PESTANA_MS);
        await page.click(SELECTOR_BOTON);
        console.log(`${ETIQUETA} Clic en "Abrir Oficina Virtual", esperando la pestaña nueva...`);
        pestana = await espera;
    } catch (error) {
        console.warn(`⚠️ ${ETIQUETA} El clic no se pudo hacer: ${error.message}`);
    }

    // 3) Segundo intento: llamar directo a la función de ATM que abre la Oficina Virtual
    //    (no depende de que el clic llegue al botón).
    if (!pestana) {
        const despues = await diagnosticarBoton(page);
        console.warn(`⚠️ ${ETIQUETA} No se abrió la pestaña en ${ESPERA_PESTANA_MS / 1000}s${despues ? ` (${despues})` : ''}. Reintento llamando a navigateTo...`);
        await esperarPantallaLibreAtm(page, { timeout: 3000, etiqueta: 'OficinaVirtual' });
        const conocidas2 = new Set(browser.targets());
        const espera = esperarPestanaNueva(browser, conocidas2, ESPERA_PESTANA_MS);
        const llamada = await page.evaluate(() => {
            if (typeof navigateTo !== 'function') return false;
            navigateTo('/oficinavirtual/login.jsp', false, 10, null, false);   // función de la página de ATM
            return true;
        }).catch(error => { console.warn(`⚠️ ${ETIQUETA} navigateTo falló: ${error.message}`); return false; });
        pestana = llamada ? await espera : null;
        if (!llamada) console.warn(`⚠️ ${ETIQUETA} La página no tiene navigateTo (¿cambió el home de ATM?)`);
    }

    if (!pestana) {
        throw new Error('No se pudo abrir la Oficina Virtual de ATM: la pestaña nueva no apareció (ni con el clic ni llamando a navigateTo). Ver el log [OficinaVirtual].');
    }

    // 4) La pestaña nueva: al frente y con los alert de JS aceptados.
    await pestana.bringToFront().catch(() => {});
    pestana.on('dialog', async dialog => {
        console.log(`${ETIQUETA} Dialog detectado: ${dialog.message()}`);
        await dialog.accept().catch(() => {});
    });

    // Esperar a que cargue (como antes). Ya NO se clickea "el primer botón que aparezca":
    // si hay un cartel a la vista, solo se anota (así se sabe cuál es, sin clics a ciegas).
    await new Promise(resolve => setTimeout(resolve, 2000));
    const estadoNueva = await esperarPantallaLibreAtm(pestana, { timeout: 3000, etiqueta: 'OficinaVirtual pestaña nueva' })
        .catch(() => 'NO_SE_PUDO_LEER');
    console.log(`${ETIQUETA} Pestaña de la Oficina Virtual lista (${estadoNueva})`);

    return pestana;
}

module.exports = { entrarOficinaVirtual: irAOficinaVirtual };
