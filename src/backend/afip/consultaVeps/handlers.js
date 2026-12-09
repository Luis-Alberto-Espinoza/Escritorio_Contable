// afip/consultaVeps/handlers.js
// Handler IPC de Descargar VEP (lote): Seti → Consulta de VEP → PDF de cada VEP (y de cada
// subVEP de los consolidados) + un Excel resumen por cliente.
//
// Los clientes se agrupan por LOGIN (el resolver dice con qué clave entra cada uno):
// un navegador y un login por grupo.
//
// datos = { trabajos: [{ id, cuit, nombre, desde, hasta (AAAAMM), pagados, pendientes, expirados, pdf, excel }], visible }
// Progreso por 'consultaVeps:update': { tipo: 'progreso'|'resultado'|'finalizado', ... }
// En 'resultado': estado ('exito'|'sinDatos'|'parcial'|'error'|'cancelado'), files, arbol, excel, fallas, downloadDir.
// arbol = [{ nro, ruta|null, hijos: [{ nro, ruta|null }] }]: cada VEP con sus subVEPs (para la pantalla).

const consultaVepsManager = require('./consultaVepsManager.js');
const { getContribuyenteRepo } = require('../../cliente/contribuyenteStore.js');
const { crearCorteCaptchaAfip } = require('../corteCaptchaAfip.js');
const { historialRepo } = require('../../historial/historialRepo.js');

const PERIODO = /^\d{4}(0[1-9]|1[0-2])$/;

/** Valida el pedido de un cliente; devuelve el texto del problema o null. */
function problemaDelPedido({ desde, hasta, pagados, pendientes, expirados, pdf, excel }) {
    if (!PERIODO.test(String(desde || '')) || !PERIODO.test(String(hasta || ''))) return 'período desde/hasta inválido';
    if (String(desde) > String(hasta)) return 'el período "desde" es posterior al "hasta"';
    if (!pagados && !pendientes && !expirados) return 'no se eligió qué bajar (pagados, pendientes y/o expirados)';
    if (!pdf && !excel) return 'no se eligió qué archivos generar (PDF y/o Excel)';
    return null;
}

function setupConsultaVepsHandlers(ipcMain, mainWindow, app) {
    const repo = getContribuyenteRepo();

    ipcMain.handle('consultaVeps:procesar', async (_event, datos) => {
        const { trabajos, visible } = datos || {};
        if (!Array.isArray(trabajos) || trabajos.length === 0) {
            return { success: false, error: 'MISSING_CONTRIBUYENTES', message: 'No se recibieron clientes para descargar' };
        }
        console.log(`[ConsultaVeps] ${trabajos.length} cliente(s)`);

        const total = trabajos.length;
        const downloadsPath = app.getPath('downloads');
        const resultados = [];

        const enviar = (msg) => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('consultaVeps:update', msg);
        };

        // Cierra un contribuyente: lo suma a resultados, avisa al front y al historial.
        const cerrar = (contribuyente, r) => {
            if (resultados.some(x => x.contribuyente.cuit === contribuyente.cuit)) return;   // ya cerrado
            const estado = r.error === 'CANCELADO' ? 'cancelado' : (r.estado || (r.success ? 'exito' : 'error'));
            resultados.push({ contribuyente, estado });
            enviar({
                tipo: 'resultado', id: contribuyente.id, cuit: contribuyente.cuit, nombre: contribuyente.nombre,
                estado, error: r.error, mensaje: r.message, files: r.files || [], arbol: r.arbol || [], excel: r.excel, fallas: r.fallas || [],
                downloadDir: r.downloadDir, procesados: resultados.length, total
            });
            historialRepo.registrar({
                dominio: 'consultaVeps', accion: 'descargar',
                // PARCIAL y FALLO van como error en el historial (guía §3.5.4).
                estado: estado === 'exito' || estado === 'sinDatos' ? 'exito' : 'error',
                cliente: { id: contribuyente.id, nombre: contribuyente.nombre, cuit: contribuyente.cuit },
                resumen: r.message || '',
                detalle: (r.files || []).length ? { archivo: r.files[0], archivos: r.files } : null,
                error: estado === 'exito' || estado === 'sinDatos' ? null : r.message
            });
        };

        // 1. Agrupar por login (orden de llegada)
        const grupos = new Map(); // loginCuit → { credenciales, trabajos }
        for (const t of trabajos) {
            const contribuyente = { id: t.id, cuit: String((t && t.cuit) || ''), nombre: t && t.nombre };
            if (!contribuyente.cuit) {
                cerrar(contribuyente, { success: false, error: 'DATOS_INVALIDOS', message: 'No se procesó: falta el CUIT' });
                continue;
            }
            const problema = problemaDelPedido(t);
            if (problema) {
                cerrar(contribuyente, { success: false, error: 'DATOS_INVALIDOS', message: `No se procesó: ${problema}` });
                continue;
            }
            const pedido = { desde: String(t.desde), hasta: String(t.hasta), pagados: !!t.pagados, pendientes: !!t.pendientes, expirados: !!t.expirados, pdf: !!t.pdf, excel: !!t.excel };
            console.log(`[ConsultaVeps] ${contribuyente.cuit} · ${pedido.desde}-${pedido.hasta} · ${['pagados', 'pendientes', 'expirados'].filter(c => pedido[c]).join(' + ')} · ${['pdf', 'excel'].filter(c => pedido[c]).join(' + ')}`);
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
                grupos.get(acceso.loginCuit).trabajos.push({ contribuyente, ...pedido });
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
                const r = await consultaVepsManager.procesarGrupo(
                    grupo.credenciales, grupo.trabajos, downloadsPath, onProgreso, { visible }
                );
                corte.registrar(r);
                if (r && r.error === 'CANCELADO') {
                    cancelado = { success: false, error: r.error, message: r.message };
                    sinCerrar().forEach(c => cerrar(c, cancelado));
                } else if (!r || r.success === false) {
                    // Falló el login / se cerró el navegador: los que faltaban quedan sin hacer.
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

module.exports = setupConsultaVepsHandlers;
