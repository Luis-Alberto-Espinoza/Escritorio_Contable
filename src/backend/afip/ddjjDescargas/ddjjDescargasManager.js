// Manager de DDJJ descargas (Mis Aplicaciones Web → Buscar → Acciones PDF / Acuse).
// Orquesta UN grupo del lote: login una vez con la clave del grupo, abre fenix una vez y
// el flujo recorre los meses y las filas de todos los clientes que entran con esa clave.

const puppeteerManager = require('../../puppeteer/archivos_comunes/navegador/puppeteer-manager.js');
const loginManager = require('../../puppeteer/afip/archivosComunes/login/login_arca.js');
const flujo = require('../../puppeteer/afip/ddjjDescargas/flujos/flujo_ddjjDescargas.js');
const { resolverHeadless } = require('../../puppeteer/archivos_comunes/navegador/browserLauncher.js');
const { RESULTADO_NAVEGADOR_CERRADO, seCerroElNavegador } = require('../../comun/navegadorCerrado.js');

const URL_LOGIN_AFIP = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';

/**
 * @param {{usuario: string, contrasena: string}} credenciales  login del grupo
 * @param {Array} trabajos  [{ contribuyente:{id,cuit,nombre}, desde, hasta (AAAAMM), pdf, acuse }]
 * @param {{organismo, formulario}} filtros
 * @param {string} downloadsPath
 * @param {Function} onProgreso  ({ tipo:'progreso'|'resultado', contribuyente, ... }) => void
 * @param {Object} [opciones]
 * @param {boolean} [opciones.visible]  false = navegador oculto; si no llega, visible
 * @returns {Promise<{success, error?, message?}>}
 *          success:false = falló el login, no abrió fenix o se cerró el navegador
 *          (los que no recibieron resultado los cierra el handler).
 */
async function procesarGrupo(credenciales, trabajos, filtros, downloadsPath, onProgreso, { visible } = {}) {
    console.log(`[DdjjDescargas Manager] Login ${credenciales.usuario}: ${trabajos.length} contribuyente(s)`);

    return await puppeteerManager.ejecutar(async (browser, page) => {
        const primero = trabajos[0].contribuyente;

        onProgreso({ tipo: 'progreso', contribuyente: primero, mensaje: `Iniciando sesión en AFIP con ${credenciales.usuario}…` });
        const login = await loginManager.hacerLogin(page, URL_LOGIN_AFIP, credenciales);
        if (seCerroElNavegador(browser, page)) return RESULTADO_NAVEGADOR_CERRADO;
        if (!login.success) {
            return { success: false, error: login.error || 'LOGIN_FAILED', message: login.message };
        }

        onProgreso({ tipo: 'progreso', contribuyente: primero, mensaje: 'Abriendo Mis Aplicaciones Web…' });
        let fenix;
        try {
            fenix = await flujo.abrirFenix(page, credenciales);
        } catch (e) {
            if (seCerroElNavegador(browser, page, e)) return RESULTADO_NAVEGADOR_CERRADO;
            return { success: false, error: 'FENIX_NO_ABRIO', message: `No abrió Mis Aplicaciones Web: ${e.message}` };
        }

        // fenix es OTRA pestaña: si el usuario la cierra, se corta igual que con el navegador.
        const seCerro = () => !browser.isConnected() || fenix.isClosed();
        try {
            await flujo.descargarGrupo(fenix, trabajos, filtros, downloadsPath, onProgreso, seCerro);
        } catch (e) {
            if (seCerro() || seCerroElNavegador(browser, fenix, e)) return RESULTADO_NAVEGADOR_CERRADO;
            return { success: false, error: 'FLUJO_ERROR', message: e.message };
        }
        if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
        return { success: true };
    }, { headless: resolverHeadless(visible) });
}

module.exports = { procesarGrupo };
