// Manager de Consulta de VEP (Presentación de DDJJ y Pagos → Pagos → Consulta de VEP).
// Orquesta UN grupo del lote: login una vez con la clave del grupo, abre Seti una vez y,
// en la misma pestaña, consulta cada contribuyente que entra con esa clave.

const puppeteerManager = require('../../puppeteer/archivos_comunes/navegador/puppeteer-manager.js');
const loginManager = require('../../puppeteer/afip/archivosComunes/login/login_arca.js');
const flujo = require('../../puppeteer/afip/consultaVeps/flujos/flujo_consultaVeps.js');
const { resolverHeadless } = require('../../puppeteer/archivos_comunes/navegador/browserLauncher.js');
const { RESULTADO_NAVEGADOR_CERRADO, seCerroElNavegador } = require('../../comun/navegadorCerrado.js');

const URL_LOGIN_AFIP = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';

/**
 * @param {{usuario: string, contrasena: string}} credenciales  login del grupo
 * @param {Array<{contribuyente: {id, cuit, nombre}, desde, hasta, pagados, pendientes, expirados}>} trabajos
 *        los que entran con ese login
 * @param {string} downloadsPath
 * @param {Function} onProgreso  (datos) => void, una llamada antes y otra después de cada uno
 * @param {Object} [opciones]
 * @param {boolean} [opciones.visible]  false = navegador oculto; si no llega, visible
 */
async function procesarGrupo(credenciales, trabajos, downloadsPath, onProgreso, { visible } = {}) {
    console.log(`[ConsultaVeps Manager] Login ${credenciales.usuario}: ${trabajos.length} contribuyente(s)`);
    const primero = trabajos[0].contribuyente;

    return await puppeteerManager.ejecutar(async (browser, page) => {
        const seCerro = () => seCerroElNavegador(browser, page);

        onProgreso({ tipo: 'progreso', contribuyente: primero, mensaje: `Iniciando sesión en AFIP con ${credenciales.usuario}…` });
        const login = await loginManager.hacerLogin(page, URL_LOGIN_AFIP, credenciales);
        if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
        if (!login.success) {
            return { success: false, error: login.error || 'LOGIN_FAILED', message: login.message };
        }

        onProgreso({ tipo: 'progreso', contribuyente: primero, mensaje: 'Abriendo Presentación de DDJJ y Pagos…' });
        let seti;
        try {
            seti = await flujo.abrirSeti(page);
        } catch (e) {
            if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
            return { success: false, error: e.code || 'SETI_NO_ABRIO', message: e.message };
        }

        const resultados = [];
        for (const trabajo of trabajos) {
            const { contribuyente } = trabajo;
            if (seCerro()) return RESULTADO_NAVEGADOR_CERRADO;
            const avisar = (mensaje) => onProgreso({ tipo: 'progreso', contribuyente, mensaje });
            avisar('Consultando VEP...');
            let r = await flujo.procesarCliente(seti, trabajo, downloadsPath, avisar);
            if (!r.success && seCerro()) r = RESULTADO_NAVEGADOR_CERRADO;
            resultados.push({ contribuyente, ...r });
            onProgreso({ tipo: 'resultado', contribuyente, ...r });
        }
        return { success: true, resultados };
    }, { headless: resolverHeadless(visible) });
}

module.exports = { procesarGrupo };
