// afip/ddjjDescargas/handlers.js
// Handler IPC de DDJJ descargas (lote): bajar el PDF y/o el Acuse de las DDJJ presentadas.
//
// El front manda un "trabajo" por cliente (su rango de períodos y qué bajar); acá se agrupan
// por LOGIN (el resolver dice con qué clave entra cada uno). Un navegador y un login por grupo.
//
// datos = { trabajos: [{ id, cuit, nombre, desde, hasta (AAAAMM), pdf, acuse }], organismo, formulario, visible }
// Progreso por 'ddjjDescargas:update': { tipo: 'progreso'|'resultado'|'finalizado', ... }
// En 'resultado': estado ('exito'|'sinDatos'|'parcial'|'error'|'cancelado'), files, fallas, downloadDir.

const ddjjDescargasManager = require('./ddjjDescargasManager.js');
const { getContribuyenteRepo } = require('../../cliente/contribuyenteStore.js');
const { crearCorteCaptchaAfip } = require('../corteCaptchaAfip.js');
const { historialRepo } = require('../../historial/historialRepo.js');

const PERIODO = /^\d{4}(0[1-9]|1[0-2])$/;

/** Valida un trabajo del front; devuelve el texto del problema o null. */
function problemaDelTrabajo(t) {
    if (!t || !t.cuit) return 'falta el CUIT';
    if (!PERIODO.test(String(t.desde || '')) || !PERIODO.test(String(t.hasta || ''))) return 'período desde/hasta inválido';
    if (String(t.desde) > String(t.hasta)) return 'el período "desde" es posterior al "hasta"';
    if (!t.pdf && !t.acuse) return 'no se eligió qué bajar (PDF y/o Acuse)';
    return null;
}

function setupDdjjDescargasHandlers(ipcMain, mainWindow, app) {
    const repo = getContribuyenteRepo();

    ipcMain.handle('ddjjDescargas:procesar', async (_event, datos) => {
        const { trabajos, organismo, formulario, visible } = datos || {};
        if (!Array.isArray(trabajos) || trabajos.length === 0) {
            return { success: false, error: 'MISSING_CONTRIBUYENTES', message: 'No se recibieron clientes para descargar' };
        }
        if (!organismo || !formulario) {
            return { success: false, error: 'MISSING_FORMULARIO', message: 'Falta el organismo o el formulario' };
        }
        const filtros = { organismo, formulario };
        console.log(`[DdjjDescargas] ${trabajos.length} cliente(s) · ${organismo} / ${formulario}`);

        const total = trabajos.length;
        const downloadsPath = app.getPath('downloads');
        const resultados = [];

        const enviar = (msg) => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ddjjDescargas:update', msg);
        };

        // Cierra un contribuyente: lo suma a resultados, avisa al front y al historial.
        const cerrar = (contribuyente, r) => {
            if (resultados.some(x => x.contribuyente.cuit === contribuyente.cuit)) return;   // ya cerrado
            const estado = r.estado || (r.error === 'CANCELADO' ? 'cancelado' : (r.success ? 'exito' : 'error'));
            resultados.push({ contribuyente, estado });
            enviar({
                tipo: 'resultado', id: contribuyente.id, cuit: contribuyente.cuit, nombre: contribuyente.nombre,
                estado, error: r.error, mensaje: r.message, files: r.files || [], fallas: r.fallas || [],
                downloadDir: r.downloadDir, procesados: resultados.length, total
            });
            historialRepo.registrar({
                dominio: 'ddjjDescargas', accion: 'descargar',
                // PARCIAL y FALLO van como error en el historial (guía §3.5.4).
                estado: estado === 'exito' || estado === 'sinDatos' ? 'exito' : 'error',
                cliente: { id: contribuyente.id, nombre: contribuyente.nombre, cuit: contribuyente.cuit },
                resumen: r.message || '',
                detalle: (r.files || []).length ? { archivo: r.files[0], archivos: r.files } : null,
                error: estado === 'exito' || estado === 'sinDatos' ? null : r.message
            });
        };

        // 1. Validar y agrupar por login (orden de llegada)
        const grupos = new Map(); // loginCuit → { credenciales, trabajos }
        for (const t of trabajos) {
            const contribuyente = { id: t.id, cuit: String(t.cuit || ''), nombre: t.nombre };
            const problema = problemaDelTrabajo(t);
            if (problema) {
                cerrar(contribuyente, { success: false, error: 'DATOS_INVALIDOS', message: `No se procesó: ${problema}` });
                continue;
            }
            try {
                const acceso = await repo.resolverAcceso(contribuyente.cuit, 'afip');
                if (!acceso) {
                    cerrar(contribuyente, { success: false, error: 'SIN_ACCESO', message: 'Sin acceso AFIP (ni clave propia ni representante con clave)' });
                    continue;
                }
                contribuyente.nombre = acceso.objetivoNombre || contribuyente.nombre;
                if (!grupos.has(acceso.loginCuit)) {
                    grupos.set(acceso.loginCuit, {
                        credenciales: { usuario: acceso.loginCuit, contrasena: acceso.loginClave },
                        trabajos: []
                    });
                }
                grupos.get(acceso.loginCuit).trabajos.push({
                    contribuyente, desde: String(t.desde), hasta: String(t.hasta), pdf: !!t.pdf, acuse: !!t.acuse
                });
            } catch (e) {
                cerrar(contribuyente, { success: false, error: 'UNEXPECTED_ERROR', message: e.message });
            }
        }

        // 2. Un login por grupo. Si AFIP pide captcha, el resto del lote se saltea.
        const corte = crearCorteCaptchaAfip();
        let cancelado = null; // "Cancelar" del lanzador: los grupos que faltan no arrancan
        for (const [loginCuit, grupo] of grupos) {
            const contribuyentes = grupo.trabajos.map(t => t.contribuyente);
            if (cancelado) {
                contribuyentes.forEach(c => cerrar(c, cancelado));
                continue;
            }
            if (corte.activo) {
                contribuyentes.forEach(c => cerrar(c, { success: false, error: 'CAPTCHA_BLOQUEO', message: corte.mensaje }));
                continue;
            }

            const onProgreso = ({ tipo, contribuyente, ...resto }) => {
                // Tras "Cancelar" el flujo sigue un rato por detrás: sus avisos ya no cuentan.
                if (cancelado) return;
                if (tipo === 'resultado') return cerrar(contribuyente, resto);
                enviar({
                    tipo, id: contribuyente.id, cuit: contribuyente.cuit, nombre: contribuyente.nombre,
                    estado: 'procesando', mensaje: resto.mensaje, procesados: resultados.length, total
                });
            };

            const sinCerrar = () => {
                const yaCerrados = new Set(resultados.map(x => x.contribuyente.cuit));
                return contribuyentes.filter(c => !yaCerrados.has(c.cuit));
            };

            try {
                const r = await ddjjDescargasManager.procesarGrupo(
                    grupo.credenciales, grupo.trabajos, filtros, downloadsPath, onProgreso, { visible }
                );
                corte.registrar(r);
                if (r && r.error === 'CANCELADO') {
                    cancelado = { success: false, error: r.error, message: r.message };
                    sinCerrar().forEach(c => cerrar(c, cancelado));
                } else if (!r || r.success === false) {
                    // Falló el login / no abrió fenix / se cerró el navegador: los que faltaban quedan sin hacer.
                    const msg = r && r.error === 'NAVEGADOR_CERRADO'
                        ? r.message
                        : `No se pudo entrar con el CUIT ${loginCuit}: ${(r && r.message) || 'error desconocido'}`;
                    const error = (r && r.error) || 'LOGIN_FAILED';
                    sinCerrar().forEach(c => cerrar(c, { success: false, error, message: msg }));
                } else {
                    sinCerrar().forEach(c => cerrar(c, { success: false, error: 'SIN_RESULTADO', message: 'El flujo terminó sin dar resultado para este cliente' }));
                }
            } catch (e) {
                sinCerrar().forEach(c => cerrar(c, { success: false, error: 'UNEXPECTED_ERROR', message: e.message }));
            }
        }

        const cuenta = (estado) => resultados.filter(r => r.estado === estado).length;
        enviar({
            tipo: 'finalizado', total,
            exitosos: cuenta('exito'), sinDatos: cuenta('sinDatos'), parciales: cuenta('parcial'),
            fallidos: cuenta('error'), cancelados: cuenta('cancelado')
        });
        return { success: true };
    });
}

module.exports = setupDdjjDescargasHandlers;
