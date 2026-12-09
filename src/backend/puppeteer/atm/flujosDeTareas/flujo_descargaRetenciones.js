const { exigirLoginATM } = require('../codigoXpagina/login_atm.js');
const { entrarOficinaVirtual } = require('../codigoXpagina/home-oficinaVirtual.js');
const { navegarARetenciones } = require('../codigoXpagina/oficina_retenciones.js');
const { descargarRetencionGenerico } = require('../codigoXpagina/retenciones_generico.js');
const { launchBrowserAndPage, resolverHeadless } = require('../../archivos_comunes/navegador/browserLauncher.js');
const puppeteerManager = require('../../archivos_comunes/navegador/puppeteer-manager.js'); // "⏹ Cancelar" del lanzador
const { resumirConsultas } = require('../../../atm/retenciones/resumenConsultas.js');
const { normalizarConsultas, armarRecorrido, periodosDe, describirPeriodos, consultaHecha } = require('../../../atm/retenciones/tiposRetencion.js');

/**
 * Flujo completo para descargar retenciones desde ATM
 *
 * Orden del recorrido (importante para el tiempo total): un solo login, y por
 * cada tipo de retención se navega el menú UNA vez y adentro se recorren sus
 * periodos. Lo único que se repite por periodo es elegir año/mes y consultar,
 * que es la parte barata. Solo se entra a los tipos que tienen algo pedido.
 *
 * Cada consulta terminada se avisa EN EL MOMENTO (`consultaTerminada`) para que
 * "Procesar los restantes" pida solo lo pendiente: si se cancela, el resultado
 * final nunca llega.
 *
 * @param {Object} credencialesATM - Credenciales del usuario {cuit, clave}
 * @param {string} nombreUsuario - Nombre del usuario para construir la ruta de descarga
 * @param {string} downloadsPath - Ruta base de descargas (app.getPath('downloads'))
 * @param {Function} enviarProgreso - (estado, mensaje, datosExtra) para reportar progreso
 * @param {Array} pedido - Consultas [{ tipo, periodo }] (ver atm/retenciones/tiposRetencion.js)
 * @param {Object} [opciones]
 * @param {boolean} [opciones.visible] - false = navegador oculto; si no llega, visible
 * @returns {Promise<Object>} Resultado del flujo {exito, mensaje, files?, downloadDir?}
 */
async function flujoDescargaRetenciones(credencialesATM, nombreUsuario, downloadsPath, enviarProgreso, pedido, { visible } = {}) {
    let browser;

    const consultas = normalizarConsultas(pedido);
    if (consultas.length === 0) {
        throw new Error('No se recibió ningún periodo para descargar.');
    }

    const recorrido = armarRecorrido(consultas);
    const listaPeriodos = periodosDe(consultas);
    const rangoTexto = describirPeriodos(listaPeriodos);

    const avisarConsulta = (estado, mensaje, tipo, periodo, hecha) =>
        enviarProgreso(estado, mensaje, { consultaTerminada: { tipo: tipo.id, periodo, hecha } });

    try {
        enviarProgreso('info', `Iniciando navegador... (periodos: ${rangoTexto})`);
        // launchBrowserAndPage reusa la pestaña inicial (sin about:blank de más)
        // y aplica el viewport por defecto.
        const lanzado = await launchBrowserAndPage({ headless: resolverHeadless(visible) });
        browser = lanzado.browser;
        puppeteerManager.registrar(browser);
        const page = lanzado.page;

        // PASO 1: Navegar a la URL de login de ATM
        const urlATM = 'https://atm.mendoza.gov.ar/portalatm/misTramites/misTramitesLogin.jsp';
        await page.goto(urlATM);

        // PASO 2: Login en ATM
        enviarProgreso('info', 'Iniciando sesión en ATM...');
        // Si el login falla corta acá (antes seguía de largo y fallaba después sin decir por qué).
        await exigirLoginATM(page, credencialesATM);

        // PASO 3: Entrar a la Oficina Virtual
        enviarProgreso('info', 'Navegando a la oficina virtual...');
        const oficinaVirtualPage = await entrarOficinaVirtual(page);

        // Array para recolectar todos los archivos descargados y detalles por sub-servicio
        const todosLosArchivos = [];
        const detalles = [];
        let directorioBase = null;

        /**
         * Vuelve a dejar la pantalla del tipo de retención lista después de un error.
         * Recarga y re-navega el menú para no arrastrar un DOM roto al periodo siguiente.
         */
        const resincronizarPantalla = async (submenuIndex) => {
            try {
                await oficinaVirtualPage.reload({ waitUntil: 'networkidle2', timeout: 30000 });
                await new Promise(resolve => setTimeout(resolve, 2000));
                await navegarARetenciones(oficinaVirtualPage, submenuIndex);
                return true;
            } catch (errorResinc) {
                console.error(`[Retenciones] No se pudo resincronizar la pantalla: ${errorResinc.message}`);
                return false;
            }
        };

        // PASO 4: Iterar por cada tipo de retención (SECUENCIAL, uno a la vez)
        // Navegador cerrado ("⏹ Cancelar" o a mano): cortar acá, no seguir con los reintentos
        // y las resincronizaciones de cada tipo y periodo sobre un navegador que ya no existe.
        const cortarSiSeCerro = () => {
            if (browser.isConnected?.() === false) throw new Error('Se cerró el navegador antes de terminar.');
        };

        for (const { tipo: tipoRetencion, periodos: periodosDelTipo } of recorrido) {
            cortarSiSeCerro();

            // Navegar UNA sola vez al tipo de retención; los periodos se recorren adentro
            try {
                enviarProgreso('info', `Abriendo ${tipoRetencion.nombre}...`);
                await navegarARetenciones(oficinaVirtualPage, tipoRetencion.submenuIndex);
            } catch (errorNavegacion) {
                console.error(`[${tipoRetencion.nombre}] ❌ No se pudo abrir la sección:`, errorNavegacion.message);
                enviarProgreso('error', `${tipoRetencion.nombre}: no se pudo abrir la sección - ${errorNavegacion.message}`);

                // Todos los periodos de este tipo quedan como fallidos
                periodosDelTipo.forEach(periodoFallido => {
                    detalles.push({
                        success: false,
                        tipo: tipoRetencion.nombre,
                        periodo: periodoFallido,
                        registros: 0,
                        archivosDescargados: 0,
                        files: [],
                        downloadDir: null,
                        mensaje: `Error de navegación: ${errorNavegacion.message}`,
                        error: true
                    });
                });

                // Intentar recuperar la pantalla para el próximo tipo
                await resincronizarPantalla(tipoRetencion.submenuIndex).catch(() => {});
                continue;
            }

            // PASO 4.b: Recorrer los periodos dentro del mismo tipo de retención
            for (let indicePeriodo = 0; indicePeriodo < periodosDelTipo.length; indicePeriodo++) {
                cortarSiSeCerro();
                const periodoActual = periodosDelTipo[indicePeriodo];
                const esUltimoPeriodo = indicePeriodo === periodosDelTipo.length - 1;

                let intento = 0;
                const maxReintentos = 1; // Reintentar 1 vez si falla
                let resultado = null;

                // Sistema de reintentos
                while (intento <= maxReintentos && !resultado) {
                    try {
                        const intentoTexto = intento > 0 ? ` (Reintento ${intento}/${maxReintentos})` : '';
                        enviarProgreso('info', `${tipoRetencion.nombre} - periodo ${periodoActual}${intentoTexto}...`);

                        // Ejecutar la descarga usando la función genérica.
                        // Solo recargamos la página en el último periodo del tipo:
                        // en el medio la pantalla queda lista para cambiar año/mes.
                        resultado = await descargarRetencionGenerico({
                            nombre: tipoRetencion.nombre,
                            page: oficinaVirtualPage,
                            nombreUsuario: nombreUsuario,
                            cuit: credencialesATM.cuit,
                            downloadsPath: downloadsPath,
                            periodo: periodoActual,
                            recargarAlFinal: esUltimoPeriodo
                        });

                        // Los archivos que SI bajaron se toman siempre, aunque el
                        // periodo haya terminado incompleto: estan en disco y son validos.
                        if (resultado.files && resultado.files.length > 0) {
                            todosLosArchivos.push(...resultado.files);
                            if (!directorioBase) directorioBase = resultado.downloadDir;
                        }

                        if (resultado.periodoArchivoInesperado) {
                            enviarProgreso('error', `${tipoRetencion.nombre}: se pidió ${periodoActual} y ATM devolvió archivos de ${resultado.periodoArchivoInesperado}. Revisar esos archivos.`);
                        }

                        const hecha = consultaHecha(resultado);
                        const avisar = (estado, mensaje) => avisarConsulta(estado, mensaje, tipoRetencion, periodoActual, hecha);
                        if (!resultado.success) {
                            // Descarga incompleta: ATM no entrego alguno de los dos
                            // archivos. No reintentamos (puede ser generacion de
                            // varios minutos), pero tiene que quedar a la vista.
                            avisar('error', `${tipoRetencion.nombre} (${periodoActual}): ${resultado.mensaje}. Bajaron ${resultado.archivosDescargados} de 2 archivo(s).`);
                        } else if (resultado.registros === 0) {
                            avisar('info', `${tipoRetencion.nombre} (${periodoActual}): ${resultado.mensaje} ${resultado.alertMensaje || ''}`);
                        } else if (resultado.files.length > 0) {
                            avisar('info', `${tipoRetencion.nombre} (${periodoActual}): ${resultado.archivosDescargados} archivo(s) descargado(s).`);
                        } else {
                            // Había registros pero no bajó ningún archivo: hay que avisar,
                            // si no queda como si el periodo no tuviera nada.
                            avisar('error', `${tipoRetencion.nombre} (${periodoActual}): ${resultado.registros} registro(s) pero no se descargó ningún archivo.`);
                        }

                    } catch (errorTipo) {
                        cortarSiSeCerro();
                        console.error(`[${tipoRetencion.nombre}] [${periodoActual}] Error en intento ${intento + 1}:`, errorTipo.message);
                        intento++;

                        if (intento <= maxReintentos) {
                            console.log(`[${tipoRetencion.nombre}] [${periodoActual}] Reintentando en 2 segundos...`);
                            await new Promise(resolve => setTimeout(resolve, 2000));
                            // El DOM quedó en estado desconocido: volver a la pantalla del tipo
                            await resincronizarPantalla(tipoRetencion.submenuIndex);
                        } else {
                            // Agotados los reintentos, reportar error y seguir con el próximo periodo
                            console.error(`[${tipoRetencion.nombre}] [${periodoActual}] ❌ Falló después de ${maxReintentos + 1} intentos`);
                            avisarConsulta('error', `${tipoRetencion.nombre} (${periodoActual}): Error después de ${maxReintentos + 1} intentos - ${errorTipo.message}`, tipoRetencion, periodoActual, false);

                            // Crear resultado de error para el informe
                            resultado = {
                                success: false,
                                tipo: tipoRetencion.nombre,
                                registros: 0,
                                archivosDescargados: 0,
                                files: [],
                                downloadDir: null,
                                mensaje: `Error: ${errorTipo.message}`,
                                error: true
                            };

                            // Dejar la pantalla lista para el siguiente periodo o tipo
                            await resincronizarPantalla(tipoRetencion.submenuIndex);
                        }
                    }
                }

                // Agregar resultado al array de detalles (con el periodo al que corresponde)
                if (resultado) {
                    detalles.push({ ...resultado, periodo: periodoActual });
                }

                // Pequeña pausa entre periodos
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            // Pequeña pausa entre tipos
            await new Promise(resolve => setTimeout(resolve, 1000));
        }

        // PASO 5: Cuenta final (archivos faltantes Y consultas fallidas) y resultado consolidado.
        // Un cartel de éxito con algo faltante es el peor caso: el usuario le cree.
        const resumen = resumirConsultas(detalles, todosLosArchivos.length, rangoTexto);

        if (resumen.descargaIncompleta) {
            enviarProgreso('error', resumen.mensaje);
        } else if (todosLosArchivos.length > 0) {
            enviarProgreso('exito', `Proceso completado (${rangoTexto}). Total: ${todosLosArchivos.length} archivo(s) de ${resumen.totalRegistros} registro(s).`);
        } else {
            enviarProgreso('info', resumen.mensaje);
        }

        return {
            exito: true,
            descargaIncompleta: resumen.descargaIncompleta,
            archivosEsperados: resumen.archivosEsperados,
            archivosFaltantes: resumen.archivosFaltantes,
            incompletas: resumen.incompletas,
            consultasFallidas: resumen.consultasFallidas,
            mensaje: resumen.mensaje,
            files: todosLosArchivos,
            downloadDir: todosLosArchivos.length > 0 ? directorioBase : null,
            detalles: detalles // ← Información detallada por sub-servicio y periodo
        };

    } catch (error) {
        console.error('Error en el flujo de descarga de retenciones:', error.message);
        enviarProgreso('error', `Error en el flujo de descarga de retenciones: ${error.message}`);
        throw error; // Lanzar para que el worker lo capture
    } finally {
        if (browser) {
            await browser.close();
            enviarProgreso('info', 'Proceso finalizado. Navegador cerrado.');
        }
    }
}

module.exports = {
    flujoDescargaRetenciones
};
