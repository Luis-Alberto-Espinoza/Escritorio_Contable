// Manager de Descargar Libro IVA y DDJJ (Portal IVA → presentadas → Libro IVA / DDJJ de IVA → PDF).
// Orquesta UN grupo del lote: login una vez con la clave del grupo y procesa cada cliente que
// entra con esa clave (cada uno abre su propia pestaña de Portal IVA).

const puppeteerManager = require('../../puppeteer/archivos_comunes/navegador/puppeteer-manager.js');
const loginManager = require('../../puppeteer/afip/archivosComunes/login/login_arca.js');
const flujo = require('../../puppeteer/afip/descargarLibroIvaDdjj/flujos/flujo_descargarLibroIvaDdjj.js');
const { resolverHeadless } = require('../../puppeteer/archivos_comunes/navegador/browserLauncher.js');
const { RESULTADO_NAVEGADOR_CERRADO, seCerroElNavegador } = require('../../comun/navegadorCerrado.js');

const URL_LOGIN_AFIP = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';

/**
 * @param {{usuario: string, contrasena: string}} credenciales  login del grupo
 * @param {Array} trabajos  [{ contribuyente:{id,cuit,nombre}, desde, hasta (AAAAMM), libro, ddjj }]
 * @param {string} downloadsPath
 * @param {Function} onProgreso  ({ tipo:'progreso'|'resultado', contribuyente, ... }) => void
 * @param {Object} [opciones]
 * @param {boolean} [opciones.visible]  false = navegador oculto; si no llega, visible
 * @returns {Promise<{success, error?, message?}>}
 *          success:false = falló el login o se cerró el navegador (los que no recibieron
 *          resultado los cierra el handler).
 */
async function procesarGrupo(credenciales, trabajos, downloadsPath, onProgreso, { visible } = {}) {
    console.log(`[DescargarLibroIvaDdjj Manager] Login ${credenciales.usuario}: ${trabajos.length} contribuyente(s)`);

    return await puppeteerManager.ejecutar(async (browser, page) => {
        const seCerro = () => seCerroElNavegador(browser, page);

        onProgreso({ tipo: 'progreso', contribuyente: trabajos[0].contribuyente, mensaje: `Iniciando sesión en AFIP con ${credenciales.usuario}…` });
        const login = await loginManager.hacerLogin(page, URL_LOGIN_AFIP, credenciales);
        if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
        if (!login.success) {
            return { success: false, error: login.error || 'LOGIN_FAILED', message: login.message };
        }

        for (const trabajo of trabajos) {
            if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
            const { contribuyente } = trabajo;
            const avisar = (mensaje) => onProgreso({ tipo: 'progreso', contribuyente, mensaje });
            let r;
            try {
                r = await flujo.procesarCliente(page, trabajo, downloadsPath, avisar, seCerro);
            } catch (e) {
                r = { success: false, estado: 'error', error: 'FLUJO_ERROR', message: e.message };
            }
            if (!r || seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
            onProgreso({ tipo: 'resultado', contribuyente, ...r });
        }
        return { success: true };
    }, { headless: resolverHeadless(visible) });
}

module.exports = { procesarGrupo };
