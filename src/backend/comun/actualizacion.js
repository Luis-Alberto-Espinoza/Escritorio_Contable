// actualizacion.js — "Acerca de": revisar si hay versión nueva, bajar el zip,
// descomprimirlo y abrir la versión nueva.
//
// Etapa 1: avisar y descargar. Etapa 2: al terminar la descarga se descomprime solo en
// una carpeta nueva al lado del zip ("EscritorioContable 4.0.9"), se borra el zip (ya no
// sirve y con las extensiones ocultas se confunde con la carpeta) y "Abrir la versión
// nueva" la lanza y cierra esta. NO borra ni reemplaza la versión vieja. Los datos no se tocan: su carpeta no depende de dónde esté el
// programa (ver rutasDatos.js).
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
const { execFile, spawn } = require('child_process');
const { app, net, shell, BrowserWindow } = require('electron');
const { getCarpetaDatos } = require('./rutasDatos.js');

const REPO = 'Luis-Alberto-Espinoza/Escritorio_Contable'; // nombre actual (el viejo redirige)
// El nombre lo fija package.json → build.win.artifactName. Mismo nombre en cada Release.
const NOMBRE_ZIP = 'EscritorioContable-Windows.zip';
const URL_ULTIMA_VERSION = `https://api.github.com/repos/${REPO}/releases/latest`;
const URL_ZIP = `https://github.com/${REPO}/releases/latest/download/${NOMBRE_ZIP}`;
const NOMBRE_CONFIG = 'config_actualizacion.json';
// El nombre lo fija package.json → productName.
const NOMBRE_EXE = 'Escritorio Contable.exe';
const ESPERA_REVISAR_MS = 10000;

// Lo último que dijo GitHub: la versión (para nombrar la carpeta descomprimida).
let ultimoRelease = null; // { version }

// Estado de la descarga en curso. Vive acá (no en la pantalla) para que, si el usuario
// cierra Acerca de y lo vuelve a abrir, vea cómo va.
let estado = { fase: 'inactivo' }; // inactivo | descargando | descomprimiendo | preparado | error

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
        ultimoRelease = { version: ultima };
        return { ok: true, actual, ultima, hayNueva: compararVersiones(ultima, actual) > 0 };
    } catch (e) {
        return { ok: false, actual, error: e.name === 'AbortError' ? 'GitHub no respondió a tiempo' : e.message };
    } finally {
        clearTimeout(reloj);
    }
}

function rutaConfig() {
    return path.join(app.getPath('userData'), NOMBRE_CONFIG);
}

// config_actualizacion.json lo comparten TODAS las versiones (userData es el mismo):
//   carpetaDescarga  = la última carpeta elegida en "Guardar como".
//   ultimaDescargada = { version, carpeta, rutaExe } de la última versión descomprimida.
// Así una versión vieja sabe que la nueva ya está bajada y no ofrece otra copia.
function leerConfig() {
    try {
        const c = JSON.parse(fs.readFileSync(rutaConfig(), 'utf8'));
        return c && typeof c === 'object' ? c : {};
    } catch {
        return {};
    }
}

function guardarConfig(cambios) {
    try {
        fs.writeFileSync(rutaConfig(), JSON.stringify({ ...leerConfig(), ...cambios }, null, 2));
    } catch (e) {
        console.error('[actualizacion] no se pudo guardar la config:', e.message);
    }
}

function leerCarpetaRecordada() {
    const c = leerConfig().carpetaDescarga;
    return typeof c === 'string' && c && fs.existsSync(c) ? c : null;
}

function recordarCarpeta(carpeta) {
    guardarConfig({ carpetaDescarga: carpeta });
}

/** La última versión descomprimida, si su .exe sigue existiendo; si no, null. */
function leerUltimaDescargada() {
    const u = leerConfig().ultimaDescargada;
    if (!u || typeof u.version !== 'string' || typeof u.rutaExe !== 'string') return null;
    return fs.existsSync(u.rutaExe) ? u : null;
}

/**
 * ¿Mostrar directo "ya está descargada" en vez de ofrecer descargar? Sí si la última
 * descomprimida es más nueva que esta y no hay otra más nueva en GitHub (o no se pudo
 * preguntar). Sin tocar el disco: se testea con datos de mentira.
 */
function yaEstaDescargada({ ultima, actual, enGithub }) {
    if (!ultima || compararVersiones(ultima.version, actual) <= 0) return false;
    return !enGithub || compararVersiones(ultima.version, enGithub) >= 0;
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

/** ¿`hijo` es `padre` o está adentro? */
function estaAdentro(hijo, padre) {
    const rel = path.relative(padre, hijo);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Corre un programa y espera que termine. */
function correr(programa, args) {
    return new Promise((ok, mal) => {
        execFile(programa, args, { windowsHide: true }, (err, _out, errTexto) => {
            if (err) return mal(new Error(`${programa}: ${errTexto || err.message}`));
            ok();
        });
    });
}

/**
 * Descomprime el zip en "<carpeta del zip>/EscritorioContable <versión>". Si esa carpeta
 * ya existe, se pisa (y se avisa), salvo que sea la del programa que está corriendo o
 * contenga la carpeta de datos: esas no se borran nunca.
 * Sin instalar nada: Windows trae tar (desde Windows 10); Linux, unzip (para probar).
 */
async function descomprimir(rutaZip, version) {
    const carpeta = path.join(path.dirname(rutaZip), `EscritorioContable ${version || 'nueva'}`);

    const existia = fs.existsSync(carpeta);
    if (existia) {
        if (estaAdentro(path.dirname(process.execPath), carpeta)) {
            throw Object.assign(new Error('carpeta_en_uso'), { codigoPropio: 'en_uso' });
        }
        if (estaAdentro(getCarpetaDatos(), carpeta)) {
            throw Object.assign(new Error('carpeta_con_datos'), { codigoPropio: 'con_datos' });
        }
        fs.rmSync(carpeta, { recursive: true, force: true });
    }
    fs.mkdirSync(carpeta, { recursive: true });

    if (process.platform === 'win32') await correr('tar', ['-xf', rutaZip, '-C', carpeta]);
    else await correr('unzip', ['-q', '-o', rutaZip, '-d', carpeta]);

    const rutaExe = path.join(carpeta, NOMBRE_EXE);
    return { carpeta, rutaExe: fs.existsSync(rutaExe) ? rutaExe : null, existia };
}

function mensajeErrorDescomprimir(e) {
    if (e.codigoPropio === 'en_uso') {
        return 'La carpeta de la versión nueva es la del programa que estás usando: no se reemplaza.';
    }
    if (e.codigoPropio === 'con_datos') {
        return 'La carpeta de la versión nueva tiene adentro tus datos: no se reemplaza.';
    }
    return 'Se descargó, pero no se pudo descomprimir. Descomprimí el zip a mano.';
}

function setupActualizacionHandlers(ipcMain, dialog) {
    // Si la versión nueva ya se bajó antes (desde esta u otra versión), la respuesta trae
    // `descargada` con el estado 'preparado': la pantalla muestra "ya está descargada".
    ipcMain.handle('actualizacion:revisar', async () => {
        const r = await revisarVersion();
        if (estado.fase === 'inactivo' || estado.fase === 'error') {
            const ultima = leerUltimaDescargada();
            if (yaEstaDescargada({ ultima, actual: app.getVersion(), enGithub: r.ok ? r.ultima : null })) {
                estado = { fase: 'preparado', version: ultima.version, carpetaNueva: ultima.carpeta,
                    rutaExe: ultima.rutaExe, registrada: true };
                return { ...r, descargada: estado };
            }
        }
        return r;
    });

    ipcMain.handle('actualizacion:estado', async () => estado);

    // Abre "Guardar como" y, si el usuario elige, arranca la descarga. Responde apenas
    // arranca: el avance llega por 'actualizacion:progreso'.
    // En Linux el cuadro no pregunta "¿Reemplazar?": se pisa (decisión del usuario).
    ipcMain.handle('actualizacion:descargar', async (event) => {
        if (estado.fase === 'descargando' || estado.fase === 'descomprimiendo') {
            return { ok: false, error: 'ya_descargando' };
        }

        const ventana = BrowserWindow.fromWebContents(event.sender);
        const r = await dialog.showSaveDialog(ventana, {
            title: 'Elegí dónde guardar la nueva versión',
            defaultPath: path.join(carpetaSugerida(), NOMBRE_ZIP),
            filters: [{ name: 'Archivo zip', extensions: ['zip'] }],
        });
        if (r.canceled || !r.filePath) return { ok: false, cancelado: true };
        const destino = r.filePath;
        recordarCarpeta(path.dirname(destino));

        estado = {
            fase: 'descargando', ruta: destino,
            carpeta: path.dirname(destino), nombre: path.basename(destino),
            porcentaje: 0, recibido: 0, total: 0,
        };
        avisar();

        const version = ultimoRelease && ultimoRelease.version;
        bajarZip(destino)
            .then(async () => {
                estado = { ...estado, fase: 'descomprimiendo', porcentaje: 100 };
                avisar();
                try {
                    const r = await descomprimir(destino, version);
                    estado = { ...estado, fase: 'preparado', version,
                        carpetaNueva: r.carpeta, rutaExe: r.rutaExe, existia: r.existia };
                    if (r.rutaExe) {
                        guardarConfig({ ultimaDescargada: { version, carpeta: r.carpeta, rutaExe: r.rutaExe } });
                    }
                    // Descomprimió bien: el zip ya no sirve. Si falla, queda para hacerlo a mano.
                    try { fs.rmSync(destino, { force: true }); }
                    catch (e) { console.error('[actualizacion] no se pudo borrar el zip:', e.message); }
                    // El explorador NO se abre solo: tapaba la app en medio del proceso.
                    // Si el usuario lo quiere, está el botón "Abrir carpeta".
                } catch (e) {
                    console.error('[actualizacion] falló al descomprimir:', e.message);
                    estado = { ...estado, fase: 'error', error: mensajeErrorDescomprimir(e) };
                }
            })
            .catch((e) => {
                console.error('[actualizacion] falló la descarga:', e.code || '', e.message);
                estado = { ...estado, fase: 'error', error: mensajeError(e) };
            })
            .finally(avisar);

        return { ok: true, estado };
    });

    // Abre el explorador con el .exe nuevo marcado (o la carpeta, si no se encontró).
    ipcMain.handle('actualizacion:abrirCarpeta', async () => {
        const marcar = estado.fase === 'preparado' ? (estado.rutaExe || estado.carpetaNueva) : null;
        if (!marcar || !fs.existsSync(marcar)) {
            return { ok: false, error: 'No se encontró la versión nueva' };
        }
        shell.showItemInFolder(marcar);
        return { ok: true };
    });

    // Lanza el .exe nuevo y cierra este. Las dos conviven un instante: no hay bloqueo de
    // instancia única. El explorador ya quedó abierto, por si la nueva no arranca.
    ipcMain.handle('actualizacion:abrirNueva', async () => {
        if (estado.fase !== 'preparado' || !estado.rutaExe || !fs.existsSync(estado.rutaExe)) {
            return { ok: false, error: 'No se encontró el programa nuevo. Abrilo desde la carpeta.' };
        }
        if (process.platform !== 'win32') {
            return { ok: false, error: 'La versión nueva es para Windows: acá no se puede abrir.' };
        }
        try {
            const hijo = spawn(estado.rutaExe, [], {
                cwd: path.dirname(estado.rutaExe), detached: true, stdio: 'ignore',
            });
            hijo.on('error', e => console.error('[actualizacion] no arrancó la nueva:', e.message));
            hijo.unref();
        } catch (e) {
            return { ok: false, error: 'No se pudo abrir la versión nueva. Abrila desde la carpeta.' };
        }
        setTimeout(() => app.quit(), 500); // que la respuesta llegue a la pantalla
        return { ok: true };
    });
}

module.exports = { setupActualizacionHandlers, compararVersiones, partesVersion, mensajeError, yaEstaDescargada };
