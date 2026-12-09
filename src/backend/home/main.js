const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
// Lo más arriba posible: así hasta los console.log de los require de abajo van al archivo.
const { getCarpetaLogs } = require('../comun/rutasDatos.js');
require('../comun/registroConsola.js').iniciarRegistroConsola(getCarpetaLogs());
// Antes que cualquier lector de PDF: carga pdfjs sin el aviso de canvas (ver el archivo).
require('../comun/pdfjsSinAviso.js');
// comunicacionConFactura y facturaManager movidos a afip/factura/handlers.js
const { screen } = require('electron'); // Necesitamos el módulo 'screen'
const fs = require('fs');

// vepManager movido a afip/vep/handlers.js
// consultaDeudaManager movido a afip/consultaDeuda/handlers.js
// manejarEventoATM movido a atm/handlers.js

// Importar los handlers de usuario modularizados
const setupUserHandlers = require('../cliente/handlers.js');
const setupGruposHandlers = require('../cliente/grupos/handlers.js');
const setupContribuyenteHandlers = require('../cliente/contribuyenteHandlers.js');
const observadorLogin = require('../puppeteer/archivos_comunes/login/observadorLogin.js');
const { crearRegistradorLogin } = require('../cliente/registrarResultadoLogin.js');
const setupMercadoPagoHandlers = require('../afip/extraerDemercadoPago/handlers.js');

// Importar handlers de AFIP por dominio
const setupFacturaHandlers = require('../afip/factura/handlers.js');
const setupFacturaExcelHandlers = require('../afip/facturaExcel/handlers.js');
const setupVepHandlers = require('../afip/vep/handlers.js');
const setupConsultaDeudaHandlers = require('../afip/consultaDeuda/handlers.js');
const setupConsultaComprobantesHandlers = require('../afip/consultaComprobantes/handlers.js');
const setupCancelarAutomatizacionHandlers = require('../comun/cancelarAutomatizacionHandlers.js');
const setupNotaCreditoDebitoHandlers = require('../afip/notaCreditoDebito/handlers.js');
const setupEmpresaHandlers              = require('../afip/empresa/handlers.js');
const setupCuentaTributariaHandlers = require('../afip/cuentaTributaria/handlers.js');
const setupDeclaracionJuradaHandlers = require('../afip/declaracionJurada/handlers.js');
const setupSesionAfipHandlers = require('../afip/sesion/handlers.js');
const setupDatosRegistralesHandlers = require('../afip/datosRegistrales/handlers.js');
const setupDdjjPendientesHandlers = require('../afip/ddjjPendientes/handlers.js');
const setupDdjjDescargasHandlers = require('../afip/ddjjDescargas/handlers.js');
const setupDescargarLibroIvaDdjjHandlers = require('../afip/descargarLibroIvaDdjj/handlers.js');
const setupConsultaVepsHandlers = require('../afip/consultaVeps/handlers.js');
const setupImportarLibroIvaHandlers = require('../afip/importarLibroIva/handlers.js');

// Importar handlers de ATM por servicio
const setupConstanciaFiscalHandlers = require('../atm/constanciaFiscal/handlers.js');
const setupPlanDePagoHandlers = require('../atm/planDePago/handlers.js');
const setupRetencionesHandlers = require('../atm/retenciones/handlers.js');
const setupTasaCeroHandlers = require('../atm/tasaCero/handlers.js');
const setupApremiosHandlers = require('../atm/apremios/handlers.js');
const setupListasATMHandlers = require('../atm/listas/handlers.js');
const setupSesionAtmHandlers = require('../atm/sesion/handlers.js');

// Importar handlers de Planes de Pago AFIP
const setupPlanesDePagoHandlers = require('../afip/planesDePago/handlers.js');
const setupListasPlanesPagoHandlers = require('../afip/planesDePago/handlers_listas.js');

// Historial de acciones (bitacora persistente, un solo usuario)
const setupHistorialHandlers = require('../historial/handlers.js');

// Plantillas Excel (transformar el Excel original de un cliente en el archivo que hace falta)
const setupPlantillasExcelHandlers = require('../plantillasExcel/handlers.js');

// Extraer Tablas PDF (motor copiado de tablas_pdf_a_csv)
const setupTablasPdfHandlers = require('../tablasPdf/handlers.js');

// Carpeta de datos (ver/cambiar dónde viven los .json) — Fase 2
const setupDatosHandlers = require('../comun/handlers.js');

// Importar la nueva función de carga masiva
const { procesarArchivoUsuarios } = require('../cliente/service/cargaMasiva.js');
const { generarPlantillaClientes, generarExcelContribuyentes } = require('../cliente/service/plantillaCargaMasiva.js');
const { getContribuyenteRepo } = require('../cliente/contribuyenteStore.js');
const { gruposManager } = require('../cliente/grupos/gruposManager.js');


let mainWindow;
let puppeteerWindow;
// Variables de factura movidas a afip/factura/handlers.js:
// resultadoCodigo, usuarioSeleccionado, empresaElegida, ultimaEmpresaElegida

function createWindow() {
    // workArea = pantalla menos la barra de tareas (x/y pueden no ser 0 si la
    // barra está arriba o a la izquierda).
    const workArea = screen.getPrimaryDisplay().workArea;

    // Ancho de CONTENIDO deseado (lo que mide window.innerWidth en el front).
    // Si la pantalla es más angosta, se achica al ancho disponible.
    const anchoContenido = Math.min(883, workArea.width);

    // useContentSize: width/height se interpretan como tamaño del contenido,
    // sin contar marco ni barra de título. El alto acá es provisorio: se ajusta
    // abajo con setBounds para que la ventana ENTERA ocupe el alto del workArea.
    mainWindow = new BrowserWindow({
        useContentSize: true,
        show: false,       // se muestra en did-finish-load, ya con el tamaño final (sin salto)
        width: anchoContenido,
        height: workArea.height,
        x: workArea.x,
        y: workArea.y,
        minWidth: 600,     // Más estrecha si es necesario  
        minHeight: 400,
        resizable: true,   // Permitir redimensionar si es necesario
        title: 'Escritorio Contable', // fijo: app.getName() da el "name" (escritorio-contable)
        webPreferences: {
            preload: path.join(__dirname, '../../../preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: true,
            sandbox: false,  // Cambiado a false para permitir require
            experimentalFeatures: false
        }
    });

    // Ajuste final: medimos el marco real (ventana entera - contenido) y
    // fijamos la ventana completa al alto del workArea, arriba del todo y
    // centrada en horizontal, manteniendo el contenido en anchoContenido.
    const [anchoVentana] = mainWindow.getSize();
    const [anchoActual] = mainWindow.getContentSize();
    const anchoTotal = Math.min(anchoContenido + (anchoVentana - anchoActual), workArea.width);
    mainWindow.setBounds({
        x: workArea.x + Math.floor((workArea.width - anchoTotal) / 2),
        y: workArea.y,
        width: anchoTotal,
        height: workArea.height
    });

    mainWindow.loadFile('src/frontend_js/home/index.html');

    // El título lo fija el package.json: que el <title> del HTML no lo pise.
    mainWindow.on('page-title-updated', (e) => e.preventDefault());

    // Ctrl+Shift+R: recarga COMPLETA de la ventana (vuelve al inicio y descarta
    // todo el estado en memoria). Es a propósito: sirve para limpiar el cliente/
    // servicio anterior que queda "pegado". Lo hacemos explícito con
    // reloadIgnoringCache para no depender del acelerador del menú nativo.
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.control && input.shift && input.code === 'KeyR') {
            event.preventDefault();
            mainWindow.webContents.reloadIgnoringCache();
        }
    });

    if (!app.isPackaged) habilitarInspeccion(mainWindow.webContents);

    mainWindow.webContents.once('did-finish-load', () => {
        mainWindow.show();

        // COMENTADO: DevTools deshabilitadas para producción
        // mainWindow.webContents.openDevTools({ mode: 'right' });

        // Devolver el foco a la aplicación principal
        setTimeout(() => {
            mainWindow.focus();
            mainWindow.webContents.focus();

            setTimeout(() => {
                mainWindow.show();
                mainWindow.focus();
            }, 100);
        }, 300);
    });
}

// Solo en desarrollo (pnpm start). Electron no trae Ctrl+Shift+C: en Chrome lo
// maneja el navegador, no la página. Lo agregamos a mano, igual que electron-debug,
// más el clic derecho → "Inspeccionar elemento".
function habilitarInspeccion(webContents) {
    const entrarEnModoSeleccion = () => {
        webContents.devToolsWebContents?.executeJavaScript('DevToolsAPI.enterInspectElementMode()');
    };

    webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.control && input.shift && input.code === 'KeyC') {
            event.preventDefault();
            if (webContents.isDevToolsOpened()) {
                entrarEnModoSeleccion();
            } else {
                webContents.once('devtools-opened', entrarEnModoSeleccion);
                webContents.openDevTools({ mode: 'detach' });
            }
        }
        // Ctrl+Shift+I: le ganamos al acelerador del menú nativo (que abre donde quedó la última vez)
        if (input.type === 'keyDown' && input.control && input.shift && input.code === 'KeyI') {
            event.preventDefault();
            if (webContents.isDevToolsOpened()) webContents.closeDevTools();
            else webContents.openDevTools({ mode: 'detach' });
        }
    });

    webContents.on('context-menu', (event, params) => {
        Menu.buildFromTemplate([{
            label: 'Inspeccionar elemento',
            click: () => {
                // Si DevTools está cerrado, inspectElement lo abriría acoplado: lo abrimos antes en ventana aparte
                if (!webContents.isDevToolsOpened()) webContents.openDevTools({ mode: 'detach' });
                webContents.inspectElement(params.x, params.y);
            }
        }]).popup();
    });
}

function createPuppeteerWindow() {
    console.log('Intentando crear ventana de Puppeteer...');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.workAreaSize;

    const puppeteerWindow = new BrowserWindow({
        width: width,
        height: height,
        x: 0,
        y: 0,
        frame: true,
        fullscreen: false,
        show: false,
        title: 'AFIP - Automatización',
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: false,
            devTools: false
        }
    });

    // Cambia la ruta a absoluta si es necesario
    const puppeteerHtmlPath = path.join(__dirname, '../../frontend_js/puppeteer/index.html');
    console.log('Cargando archivo HTML de Puppeteer:', puppeteerHtmlPath);
    puppeteerWindow.loadFile(puppeteerHtmlPath);

    puppeteerWindow.once('ready-to-show', () => {
        puppeteerWindow.show();
        console.log('Ventana de Puppeteer mostrada');
    });

    puppeteerWindow.on('closed', () => {
        console.log('✅ Ventana de Puppeteer cerrada correctamente');
        puppeteerWindow = null;
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('puppeteer-window-closed');
        }
    });

    puppeteerWindow.on('close', (event) => {
        console.log('🔄 Cerrando ventana de Puppeteer...');
    });

    return puppeteerWindow;
}

function createImageWindow(imagePath) {
    const imageWindow = new BrowserWindow({
        width: 300,
        height: 400,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    imageWindow.loadFile(imagePath);

    // Manejar cierre de ventana de imagen
    imageWindow.on('closed', () => {
        console.log('Ventana de imagen cerrada');
    });
}

// Agregar el handle para IPC
ipcMain.handle('show-screenshot', async (event, imagePath) => {
    createImageWindow(imagePath);
});

// Función para obtener la ventana de Puppeteer (para usar en facturaManager)
function getPuppeteerWindow() {
    return puppeteerWindow;
}

// Exportar la función si facturaManager la necesita
module.exports = { getPuppeteerWindow };

function setupIpcListeners() {
    // Handlers de factura movidos a: afip/factura/handlers.js

    ipcMain.on('procesar-pdf', async (event, filePath) => {
        try {
            const resultados = `Resultados del procesamiento de ${filePath}`;

            event.reply('resultados-pdf', { success: true, resultados });
        } catch (error) {
            console.error('Error al procesar el PDF:', error);
            event.reply('resultados-pdf', { success: false, error: error.message });
        }
    });

    ipcMain.on('exportar-resultados', async (event, resultados) => {
        try {
            event.reply('resultados-exportados', { success: true, message: 'Resultados exportados correctamente' });
        } catch (error) {
            console.error('Error al exportar resultados:', error);
            event.reply('resultados-exportados', { success: false, error: error.message });
        }
    });


    ipcMain.handle('abrir-archivo', async (_event, rutaArchivo) => {
        try {
            await shell.openPath(rutaArchivo);
            return true;
        } catch (err) {
            return false;
        }
    });

    ipcMain.handle('shell:open-directory', async (event, path) => {
        try {
            // showItemInFolder funciona tanto para archivos como para carpetas
            // - Archivo: abre la carpeta contenedora y selecciona el archivo
            // - Carpeta: abre la carpeta (comportamiento según el SO)
            shell.showItemInFolder(path);
            return { success: true };
        } catch (error) {
            console.error(`Failed to show item in folder: ${path}`, error);
            return { success: false, error: error.message };
        }
    });
}

// Main app initialization
app.whenReady().then(async () => {
    try {
        console.log('🚀 Iniciando aplicación...');

        // Create window
        createWindow();
        console.log('✅ Ventana creada');

        // Setup handlers and listeners
        setupUserHandlers(ipcMain, mainWindow, dialog);
        setupGruposHandlers(ipcMain);
        setupContribuyenteHandlers(ipcMain); // modelo plano (listar, sin claves)
        // Todo login real (cualquier servicio) deja asentado si la clave guardada anda.
        observadorLogin.suscribir(crearRegistradorLogin(getContribuyenteRepo()));
        setupDatosHandlers(ipcMain, app, dialog); // carpeta de datos (Fase 2)
        setupMercadoPagoHandlers(ipcMain, mainWindow, dialog);
        setupFacturaHandlers(ipcMain, mainWindow);
        setupFacturaExcelHandlers(ipcMain, mainWindow, dialog, app);
        setupVepHandlers(ipcMain, mainWindow, app);
        setupConsultaDeudaHandlers(ipcMain, app);
        setupConsultaComprobantesHandlers(ipcMain, app);
        setupCancelarAutomatizacionHandlers(ipcMain); // ⏹ Cancelar del lanzador, para todos los servicios
        setupNotaCreditoDebitoHandlers(ipcMain, app);
        setupEmpresaHandlers(ipcMain);
        setupCuentaTributariaHandlers(ipcMain, mainWindow, app);
        setupDeclaracionJuradaHandlers(ipcMain, app);
        setupSesionAfipHandlers(ipcMain); // usa contribuyenteRepo (resolverAcceso)
        setupDatosRegistralesHandlers(ipcMain, mainWindow, app);
        setupDdjjPendientesHandlers(ipcMain, mainWindow, app);
        setupDdjjDescargasHandlers(ipcMain, mainWindow, app);
        setupDescargarLibroIvaDdjjHandlers(ipcMain, mainWindow, app);
        setupConsultaVepsHandlers(ipcMain, mainWindow, app);
        setupImportarLibroIvaHandlers(ipcMain, mainWindow, app);

        // Handlers de ATM por servicio
        setupConstanciaFiscalHandlers(ipcMain, mainWindow, app);
        setupPlanDePagoHandlers(ipcMain, mainWindow, app);
        setupRetencionesHandlers(ipcMain, mainWindow, app);
        setupTasaCeroHandlers(ipcMain, mainWindow, app);
        setupApremiosHandlers(ipcMain, mainWindow, app);
        setupListasATMHandlers(ipcMain);
        setupSesionAtmHandlers(ipcMain); // usa contribuyenteRepo (resolverAcceso)

        // Handlers de Planes de Pago AFIP
        setupPlanesDePagoHandlers(ipcMain, mainWindow, app);
        setupListasPlanesPagoHandlers(ipcMain);

        setupHistorialHandlers(ipcMain); // bitacora de acciones (solo lectura desde el front)
        setupPlantillasExcelHandlers(ipcMain, mainWindow, dialog); // plantillas Excel (elegir archivo + procesar)
        setupTablasPdfHandlers(ipcMain, mainWindow, dialog); // herramienta Extraer Tablas PDF (motor copiado del hermano)

        // Handler para descargar el Excel modelo de carga masiva
        ipcMain.handle('descargar-plantilla-clientes', async () => {
            try {
                const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
                    title: 'Guardar modelo de carga de clientes',
                    defaultPath: 'modelo_carga_clientes.xlsx',
                    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
                });
                if (canceled || !filePath) return { success: false, canceled: true };

                fs.writeFileSync(filePath, await generarPlantillaClientes());
                return { success: true, filePath };
            } catch (error) {
                console.error('Error generando el modelo de carga:', error);
                return { success: false, error: error.message };
            }
        });

        // Exportar clientes a Excel (proceso inverso a la carga masiva). Respeta el
        // filtro de estudio: si el frontend manda un grupoId, exporta SOLO ese estudio
        // (o los sin estudio con '__none__'); sin grupoId, exporta todos.
        // Va por el repo (no por contribuyente:listar) porque el archivo incluye las
        // claves, y listar las oculta a propósito.
        ipcMain.handle('exportar-clientes-excel', async (event, opciones = {}) => {
            try {
                const grupoId = opciones && opciones.grupoId ? opciones.grupoId : null;
                const grupos = gruposManager.listar();

                // Recorte por estudio + etiqueta para el nombre del archivo.
                const repo = getContribuyenteRepo();
                let contribuyentes = await repo.obtenerTodos();
                let etiqueta = '';
                if (grupoId === '__none__') {
                    contribuyentes = contribuyentes.filter(c => !c.grupoId);
                    etiqueta = 'SinEstudio';
                } else if (grupoId) {
                    contribuyentes = contribuyentes.filter(c => c.grupoId === grupoId);
                    const g = grupos.find(x => x.id === grupoId);
                    etiqueta = (g ? g.nombre : 'Estudio').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
                }

                const fecha = new Date().toISOString().slice(0, 10);
                const nombreArchivo = etiqueta
                    ? `clientes_${etiqueta}_${fecha}.xlsx`
                    : `clientes_${fecha}.xlsx`;
                const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
                    title: 'Exportar clientes a Excel',
                    defaultPath: nombreArchivo,
                    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
                });
                if (canceled || !filePath) return { success: false, canceled: true };

                fs.writeFileSync(filePath, await generarExcelContribuyentes(contribuyentes, grupos));
                return { success: true, filePath, total: contribuyentes.length };
            } catch (error) {
                console.error('Error exportando clientes a Excel:', error);
                return { success: false, error: error.message };
            }
        });

        // Handler para la carga masiva de usuarios desde Excel
        ipcMain.handle('cargar-usuarios-masivo', async (event, fileBuffer) => {
            console.log(`[Debug Backend] IPC 'cargar-usuarios-masivo' recibido con datos.`);
            try {
                const resultado = await procesarArchivoUsuarios(fileBuffer);
                return resultado;
            } catch (error) {
                console.error('Error en el proceso de carga masiva (main.js):', error);
                return { 
                    success: false, 
                    errores: 1,
                    listaErrores: [{ fila: 'General', error: error.message }] 
                };
            }
        });

        setupIpcListeners(); // <--- asegúrate de que esta línea se ejecuta
    } catch (error) {
        console.error('❌ Error en inicialización:', error);
    }
});

// App event listeners

// Handler de VEP movido a: afip/vep/handlers.js
// Handler de consultaDeuda movido a: afip/consultaDeuda/handlers.js

// Handlers de facturas tipificadas y facturaCliente movidos a: afip/factura/handlers.js

// NOTE: El bloque de handlers de factura fue eliminado de aqui.
// Ver afip/factura/handlers.js para los handlers:
// - facturaTipificada:generar
// - facturaTipificada:generarLote
// - facturaCliente:generar

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// Manejar errores no capturados
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});
