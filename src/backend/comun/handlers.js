// comun/handlers.js — IPC de la carpeta de datos (Fase 2), del manual de uso y de "Acerca de".
//
// Deja al frontend: ver dónde viven los .json, abrir esa carpeta, elegir otra
// (o volver al valor por defecto) y reiniciar para aplicar el cambio.
//
// Por qué reiniciar en vez de recargar en caliente: los stores
// (contribuyenteStore, gruposStore, etc.) resuelven su ruta una sola vez y quedan atados a ella.
// Un relaunch los re-crea contra la carpeta nueva; es más simple y seguro que
// invalidar cachés y re-instanciar singletons por todos lados.

const fs = require('fs');
const path = require('path');
const { shell, clipboard } = require('electron');
const { getInfoDatos, getCarpetaDatos, getCarpetaLogs, setCarpetaDatos } = require('./rutasDatos.js');
const { buscarCarpetaCliente } = require('../cliente/buscarCarpetaCliente.js');
const { setupActualizacionHandlers } = require('./actualizacion.js');

// Manual publicado en GitHub Pages. Fija acá: la pantalla no puede pedir otra página.
const URL_MANUAL = 'https://luis-alberto-espinoza.github.io/manual-escritorio-contable/';

// "Acerca de": links fijos acá, por clave. La pantalla pide 'github', no una dirección.
const LINKS_ACERCA_DE = {
    github: 'https://github.com/Luis-Alberto-Espinoza',
    proyecto: 'https://github.com/Luis-Alberto-Espinoza/Escritorio_Contable',
    manual: URL_MANUAL, // la misma del botón del libro
    // La descarga del zip ya no pasa por el navegador: ver actualizacion.js.
    mail: 'mailto:espinoza.luis.alberto1981@gmail.com',
};

function setupDatosHandlers(ipcMain, app, dialog) {
    setupActualizacionHandlers(ipcMain, dialog); // Acerca de: versión nueva + descarga
    ipcMain.handle('datos:getInfo', async () => getInfoDatos());

    ipcMain.handle('datos:abrirCarpeta', async () => {
        try {
            await shell.openPath(getCarpetaDatos());
            return { ok: true };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    });

    // openPath no tira error: devuelve '' si anduvo o el mensaje si no.
    ipcMain.handle('datos:abrirLogs', async () => {
        const carpeta = getCarpetaLogs();
        fs.mkdirSync(carpeta, { recursive: true }); // por si todavía no se escribió nada
        const error = await shell.openPath(carpeta);
        return error ? { ok: false, error } : { ok: true };
    });

    ipcMain.handle('datos:elegirCarpeta', async () => {
        const r = await dialog.showOpenDialog({
            title: 'Elegí la carpeta donde guardar los datos',
            properties: ['openDirectory', 'createDirectory'],
        });
        if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
        return { ok: true, carpeta: r.filePaths[0] };
    });

    // ruta === null → borra el override y vuelve al valor por defecto.
    ipcMain.handle('datos:setCarpeta', async (_e, ruta) => setCarpetaDatos(ruta ?? null));

    ipcMain.handle('datos:reiniciar', async () => {
        app.relaunch();
        app.exit(0);
    });

    // Buscador: abre archivos_afip/ o archivos_atm/ del cliente. Si no existe no crea nada:
    // la pantalla muestra "todavía no tiene archivos".
    ipcMain.handle('carpetaCliente:abrir', async (_e, cuit, origen) => {
        const carpeta = buscarCarpetaCliente(app.getPath('downloads'), cuit, origen);
        if (!carpeta) return { ok: false, sinArchivos: true };
        const error = await shell.openPath(carpeta); // '' si anduvo
        return error ? { ok: false, error } : { ok: true, carpeta };
    });

    // Se abre en el navegador predeterminado del usuario.
    ipcMain.handle('manual:abrir', async () => {
        try {
            await shell.openExternal(URL_MANUAL);
            return { ok: true };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    });

    // Versión desde package.json (app.getVersion), nunca escrita a mano.
    // Dónde está el programa que está corriendo (conviven varias versiones en carpetas
    // distintas). Portable: el .exe real lo da PORTABLE_EXECUTABLE_FILE (execPath es el
    // TEMP). Zip: execPath. Desarrollo: la carpeta del proyecto.
    const ubicacionPrograma = () => process.env.PORTABLE_EXECUTABLE_FILE
        || (app.isPackaged ? process.execPath : app.getAppPath());

    ipcMain.handle('acercaDe:abrirUbicacion', async () => {
        const ruta = ubicacionPrograma();
        if (app.isPackaged) shell.showItemInFolder(ruta); // marca el .exe
        else await shell.openPath(ruta);
        return { ok: true };
    });

    ipcMain.handle('acercaDe:info', async () => ({
        nombre: 'Escritorio Contable',
        version: app.getVersion(),
        autor: 'Luis Alberto Espinoza',
        mail: LINKS_ACERCA_DE.mail.replace('mailto:', ''),
        github: LINKS_ACERCA_DE.github,
        proyecto: LINKS_ACERCA_DE.proyecto,
        licencia: 'GPL-3.0-or-later',
        anio: 2026,
        // Carpeta del programa: la del .exe (zip/portable) o la del proyecto (desarrollo).
        ubicacion: app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE
            ? path.dirname(ubicacionPrograma()) : ubicacionPrograma(),
    }));

    // Mail: además de abrir el programa de correo, copia la dirección al portapapeles
    // (si no hay programa de correo configurado, el usuario la pega en su correo web).
    ipcMain.handle('acercaDe:abrirLink', async (_e, clave) => {
        const url = LINKS_ACERCA_DE[clave];
        if (!url) return { ok: false, error: 'link_desconocido' };
        let copiado = false;
        if (clave === 'mail') {
            clipboard.writeText(url.replace('mailto:', ''));
            copiado = true;
        }
        try {
            await shell.openExternal(url);
            return { ok: true, copiado };
        } catch (e) {
            return { ok: false, copiado, error: e.message };
        }
    });
}

module.exports = setupDatosHandlers;
