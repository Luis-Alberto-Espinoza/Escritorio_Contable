// actualizacion.js — "Acerca de": revisar si hay versión nueva y bajar el zip (etapa 1).
//
// Etapa 1 = solo avisar y descargar. NO toca el programa instalado: descomprimir y
// reemplazar es la etapa 2 (ojo: la carpeta de datos vive al lado del .exe).
//
// Por qué la descarga la hace el programa y no el navegador: así sabe el avance,
// cuándo termina y la ruta exacta donde quedó el archivo.
//
// Carpeta sugerida en "Guardar como":
//   1. La última elegida (config_actualizacion.json en userData), si todavía existe.
//   2. Zip/portable en Windows → la carpeta de ARRIBA del programa: ahí, en la etapa 2,
//      el zip nuevo se descomprime al lado de la versión vieja sin mezclarse.
//   3. Si no (pnpm start, Linux) → Descargas.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, net, shell, BrowserWindow } = require('electron');

const REPO = 'Luis-Alberto-Espinoza/Escritorio_Contable'; // nombre actual (el viejo redirige)
// El nombre lo fija package.json → build.win.artifactName. Mismo nombre en cada Release.
const NOMBRE_ZIP = 'EscritorioContable-Windows.zip';
const URL_ULTIMA_VERSION = `https://api.github.com/repos/${REPO}/releases/latest`;
const URL_ZIP = `https://github.com/${REPO}/releases/latest/download/${NOMBRE_ZIP}`;
const NOMBRE_CONFIG = 'config_actualizacion.json';
const ESPERA_REVISAR_MS = 10000;

// Lo último que dijo GitHub: versión y huella (sha256) del zip publicado.
// Sirve para saber si el zip que ya está en la carpeta elegida es idéntico.
let ultimoRelease = null; // { version, huella }

// Destino elegido cuando el zip ya estaba: espera que el usuario confirme.
let destinoPendiente = null;

// Estado de la descarga en curso. Vive acá (no en la pantalla) para que, si el usuario
// cierra Acerca de y lo vuelve a abrir, vea cómo va.
let estado = { fase: 'inactivo' }; // inactivo | descargando | listo | error

/** "v4.0.8" o "4.0.8" → [4, 0, 8]. Lo que no es número cuenta como 0. */
function partesVersion(texto) {
    return String(texto || '').trim().replace(/^v/i, '').split('.')
        .map(p => parseInt(p, 10) || 0);
}

/** -1 si a < b, 0 si son iguales, 1 si a > b. */
function compararVersiones(a, b) {
    const pa = partesVersion(a);
    const pb = partesVersion(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = pa[i] || 0;
        const y = pb[i] || 0;
        if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
}

/** Error técnico → mensaje para el usuario. El detalle técnico va al log, no a la pantalla. */
function mensajeError(e) {
    const texto = String((e && e.message) || '');
    const codigo = e && e.code;
    if (codigo === 'ENOSPC') return 'No hay espacio suficiente en el disco.';
    if (codigo === 'EACCES' || codigo === 'EPERM' || codigo === 'EROFS') {
        return 'No se puede guardar en esa carpeta. Elegí otra.';
    }
    if (/GitHub respondió 404/.test(texto)) return 'No se encontró la versión en GitHub.';
    if (/net::ERR_(INTERNET_DISCONNECTED|NETWORK_CHANGED|NAME_NOT_RESOLVED|CONNECTION_|TIMED_OUT|NETWORK_|ADDRESS_UNREACHABLE)/.test(texto)) {
        return 'Se cortó la conexión a internet. Revisá la conexión y volvé a intentarlo.';
    }
    return 'No se pudo descargar. Volvé a intentarlo.';
}

/** Pregunta a GitHub cuál es el último Release y lo compara con la versión actual. */
async function revisarVersion() {
    const actual = app.getVersion();
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), ESPERA_REVISAR_MS);
    try {
        const res = await net.fetch(URL_ULTIMA_VERSION, {
            headers: { 'User-Agent': 'EscritorioContable', Accept: 'application/vnd.github+json' },
            signal: corte.signal,
        });
        if (!res.ok) return { ok: false, actual, error: `GitHub respondió ${res.status}` };
        const datos = await res.json();
        const ultima = String(datos.tag_name || '').replace(/^v/i, '');
        if (!ultima) return { ok: false, actual, error: 'GitHub no informó la versión' };
        const zip = (datos.assets || []).find(a => a.name === NOMBRE_ZIP);
        // GitHub da la huella como "sha256:abc...". Si no viene, no se compara.
        const huella = zip && /^sha256:/.test(zip.digest || '') ? zip.digest.slice(7).toLowerCase() : null;
        ultimoRelease = { version: ultima, huella };
        return { ok: true, actual, ultima, hayNueva: compararVersiones(ultima, actual) > 0 };
    } catch (e) {
        return { ok: false, actual, error: e.name === 'AbortError' ? 'GitHub no respondió a tiempo' : e.message };
    } finally {
        clearTimeout(reloj);
    }
}

/** Huella sha256 de un archivo, leyéndolo por partes (el zip pesa unos 140 MB). */
function huellaDeArchivo(ruta) {
    return new Promise((ok, mal) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(ruta)
            .on('data', parte => hash.update(parte))
            .on('end', () => ok(hash.digest('hex')))
            .on('error', mal);
    });
}

/** ¿El archivo de `ruta` es idéntico al zip publicado? false si no hay con qué comparar. */
async function esIgualAlPublicado(ruta) {
    if (!ultimoRelease || !ultimoRelease.huella || !fs.existsSync(ruta)) return false;
    try {
        return (await huellaDeArchivo(ruta)) === ultimoRelease.huella;
    } catch (e) {
        console.error('[actualizacion] no se pudo leer el zip existente:', e.message);
        return false;
    }
}

function rutaConfig() {
    return path.join(app.getPath('userData'), NOMBRE_CONFIG);
}

function leerCarpetaRecordada() {
    try {
        const c = JSON.parse(fs.readFileSync(rutaConfig(), 'utf8')).carpetaDescarga;
        return typeof c === 'string' && c && fs.existsSync(c) ? c : null;
    } catch {
        return null;
    }
}

function recordarCarpeta(carpeta) {
    try {
        fs.writeFileSync(rutaConfig(), JSON.stringify({ carpetaDescarga: carpeta }, null, 2));
    } catch (e) {
        console.error('[actualizacion] no se pudo recordar la carpeta:', e.message);
    }
}

/** Carpeta del programa en Windows empaquetado (portable o zip), o null. */
function carpetaDelPrograma() {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
    if (!app.isPackaged || process.platform !== 'win32') return null;
    return path.dirname(process.execPath);
}

function carpetaSugerida() {
    const recordada = leerCarpetaRecordada();
    if (recordada) return recordada;
    const programa = carpetaDelPrograma();
    if (programa) return path.dirname(programa); // la de arriba
    return app.getPath('downloads');
}

/** Manda el estado a todas las ventanas abiertas (la pantalla pinta lo que llega). */
function avisar() {
    for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('actualizacion:progreso', estado);
    }
}

/** Baja el zip a `destino`. Escribe en un .descargando y recién al final lo renombra:
 *  así un archivo cortado nunca queda con el nombre bueno. */
async function bajarZip(destino) {
    const temporal = destino + '.descargando';
    const res = await net.fetch(URL_ZIP, { headers: { 'User-Agent': 'EscritorioContable' } });
    if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);

    const total = Number(res.headers.get('content-length')) || 0;
    let recibido = 0;
    let ultimoPorcentaje = -1;
    const archivo = fs.createWriteStream(temporal);
    const terminoDeEscribir = new Promise((ok, mal) => { archivo.on('finish', ok); archivo.on('error', mal); });

    try {
        const lector = res.body.getReader();
        for (;;) {
            const { done, value } = await lector.read();
            if (done) break;
            recibido += value.length;
            if (!archivo.write(Buffer.from(value))) {
                await new Promise(ok => archivo.once('drain', ok));
            }
            const porcentaje = total ? Math.floor((recibido / total) * 100) : null;
            // Avisar solo cuando cambia el número (o cada 1 MB si no se sabe el total):
            // no inundar la pantalla.
            const marca = total ? porcentaje : Math.floor(recibido / 1048576);
            if (marca !== ultimoPorcentaje) {
                ultimoPorcentaje = marca;
                estado = { ...estado, porcentaje, recibido, total };
                avisar();
            }
        }
        archivo.end();
        await terminoDeEscribir;
        fs.renameSync(temporal, destino);
    } catch (e) {
        archivo.destroy();
        fs.rmSync(temporal, { force: true });
        throw e;
    }
}

function setupActualizacionHandlers(ipcMain, dialog) {
    ipcMain.handle('actualizacion:revisar', async () => revisarVersion());

    ipcMain.handle('actualizacion:estado', async () => estado);

    // Abre "Guardar como" y, si el usuario elige, arranca la descarga. Responde apenas
    // arranca: el avance llega por 'actualizacion:progreso'.
    // Si en el destino ya está el zip idéntico al publicado, NO descarga: responde
    // { yaExiste } y espera que la pantalla vuelva a llamar con { confirmar: true }.
    // En Linux el cuadro no pregunta "¿Reemplazar?": se pisa (decisión del usuario).
    ipcMain.handle('actualizacion:descargar', async (event, opciones = {}) => {
        if (estado.fase === 'descargando' || estado.fase === 'revisando') {
            return { ok: false, error: 'ya_descargando' };
        }

        let destino;
        if (opciones.confirmar && destinoPendiente) {
            destino = destinoPendiente;
        } else {
            const ventana = BrowserWindow.fromWebContents(event.sender);
            const r = await dialog.showSaveDialog(ventana, {
                title: 'Elegí dónde guardar la nueva versión',
                defaultPath: path.join(carpetaSugerida(), NOMBRE_ZIP),
                filters: [{ name: 'Archivo zip', extensions: ['zip'] }],
            });
            if (r.canceled || !r.filePath) return { ok: false, cancelado: true };
            destino = r.filePath;
            recordarCarpeta(path.dirname(destino));

            if (fs.existsSync(destino)) {
                const anterior = estado;
                estado = { fase: 'revisando', carpeta: path.dirname(destino), nombre: path.basename(destino) };
                avisar();
                const igual = await esIgualAlPublicado(destino);
                estado = anterior;
                avisar();
                if (igual) {
                    destinoPendiente = destino;
                    return { ok: false, yaExiste: true, ruta: destino, version: ultimoRelease.version };
                }
            }
        }
        destinoPendiente = null;

        estado = {
            fase: 'descargando', ruta: destino,
            carpeta: path.dirname(destino), nombre: path.basename(destino),
            porcentaje: 0, recibido: 0, total: 0,
        };
        avisar();

        bajarZip(destino)
            .then(() => { estado = { ...estado, fase: 'listo', porcentaje: 100 }; })
            .catch((e) => {
                console.error('[actualizacion] falló la descarga:', e.code || '', e.message);
                estado = { ...estado, fase: 'error', error: mensajeError(e) };
            })
            .finally(avisar);

        return { ok: true, estado };
    });

    // Abre la carpeta con el zip marcado.
    ipcMain.handle('actualizacion:abrirCarpeta', async () => {
        if (estado.fase !== 'listo' || !fs.existsSync(estado.ruta)) {
            return { ok: false, error: 'No se encontró el archivo descargado' };
        }
        shell.showItemInFolder(estado.ruta);
        return { ok: true };
    });
}

module.exports = { setupActualizacionHandlers, compararVersiones, partesVersion, mensajeError };
