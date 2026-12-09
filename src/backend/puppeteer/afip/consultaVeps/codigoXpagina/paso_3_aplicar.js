// Paso 3 — "Aplicar" y leer la respuesta de la API de Seti (no la tabla de la pantalla).
//
// Visto en vivo (2026-12-08), "Aplicar" pide:
//   GET /setiweb/api/pagos?usuario=TODOS&contribuyente=<CUIT>&estado=<codigo>&tipoDePago=TODOS
//       &mes=-&anio=-&ultimosMeses=12&orden={"valor":"vepId","tipo":"desc"}&pagina=1&totalPagina=20&cantTotal=0
//   → { success, data: { vepsConsultados: [ {estado, nroVep, cuit, importe, descripcion,
//        fechaDePago, isSuperVep, isSubVep, entidadPago, …} ], cantTotal: "23" }, error }
// Pagina en el servidor: 20 por página (pagina=2 trae el resto).

const TIMEOUT_RESPUESTA = 60000;
const TIMEOUT_BOTON = 15000;

const esConsultaVeps = (cuit) => (r) => {
    if (!r.url().includes('/setiweb/api/pagos?')) return false;
    try { return new URL(r.url()).searchParams.get('contribuyente') === String(cuit); } catch (_) { return false; }
};

// El id del botón es dinámico, pero termina siempre igual ("…e-filter___apply-button").
const SELECTOR_APLICAR = 'button[id$="_apply-button"]';

async function clickAplicar(page) {
    await page.waitForFunction((sel) => {
        const b = document.querySelector(sel);
        return b && b.offsetParent !== null && !b.disabled;
    }, { timeout: TIMEOUT_BOTON }, SELECTOR_APLICAR)
        .catch(() => { throw new Error('Seti: no apareció el botón "Aplicar" de Consulta de VEP.'); });
    const boton = await page.$(SELECTOR_APLICAR);
    try { await boton.scrollIntoView(); } catch (_) {}
    await boton.click(); // click real: en Seti el click por DOM a veces no hace nada
}

/**
 * @param {import('puppeteer').Page} page  Pestaña de Seti con el CUIT ya elegido.
 * @param {string} cuit
 * @returns {Promise<{veps: Array<Object>, cantTotal: number, url: string}>}  veps = solo la página 1
 * @throws si AFIP no responde, responde con error o la respuesta no trae una lista
 *         (nunca se toma como "sin VEP").
 */
async function aplicar(page, cuit) {
    const promesa = page.waitForResponse(esConsultaVeps(cuit), { timeout: TIMEOUT_RESPUESTA });
    promesa.catch(() => {});
    // Si se cierra el navegador (Cancelar), waitForResponse no se entera y esperaría los 60s:
    // cortar en el acto. Con page.on/off (un page.once no se saca con off).
    let alCerrar;
    const cerrada = new Promise((_, mal) => {
        alCerrar = () => {
            const e = new Error('Se cerró el navegador.');
            e.code = 'NAVEGADOR_CERRADO';
            mal(e);
        };
        page.on('close', alCerrar);
    });
    cerrada.catch(() => {});

    let respuesta;
    try {
        await Promise.race([clickAplicar(page), cerrada]);
        respuesta = await Promise.race([promesa, cerrada]);
    } catch (e) {
        if (e.code === 'NAVEGADOR_CERRADO' || page.isClosed()) {
            const err = new Error('Se cerró el navegador.');
            err.code = 'NAVEGADOR_CERRADO';
            throw err;
        }
        if (/Aplicar/.test(e.message)) throw e;
        throw new Error(`AFIP no respondió la consulta de VEP en ${TIMEOUT_RESPUESTA / 1000}s.`);
    } finally {
        page.off('close', alCerrar);
    }
    if (!respuesta.ok()) throw new Error(`AFIP respondió ${respuesta.status()} a la consulta de VEP.`);

    let json;
    try {
        json = await respuesta.json();
    } catch (_) {
        throw new Error('AFIP devolvió una respuesta que no es JSON en la consulta de VEP.');
    }
    const veps = json && json.data && json.data.vepsConsultados;
    if (!json || json.success !== true || (json.error && String(json.error).trim()) || !Array.isArray(veps)) {
        throw new Error(`AFIP devolvió error en la consulta de VEP: ${(json && json.error) || 'respuesta inesperada'}`);
    }
    return { veps, cantTotal: Number(json.data.cantTotal) || veps.length, url: respuesta.url() };
}

module.exports = { aplicar };
