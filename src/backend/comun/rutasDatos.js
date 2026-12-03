// rutasDatos.js — costura única para resolver DÓNDE viven los .json de la app.
//
// Antes cada store clavaba `path.join(app.getPath('userData'), '<archivo>')`. Ahora
// todos preguntan acá. El día que se cambie la ubicación (o se agregue SQLite), se toca
// SOLO este archivo.
//
// Orden (son solo tres):
//   1. La carpeta elegida a mano: <userData>/config_datos.json → { carpetaDatos }.
//   2. Si no hay: un nivel más arriba de la carpeta del .exe (Windows, zip o portable).
//      Así la carpeta de datos queda AL LADO de la del programa, no adentro: cada versión
//      nueva descomprimida en el mismo lugar la encuentra. Si el .exe está en la raíz
//      del disco (no hay nivel superior), al mismo nivel del .exe.
//   3. Si ahí no se puede escribir, o es desarrollo (pnpm start) o Linux: userData.
//
// TRAMPA del portable: en un build `target: portable` el .exe se autoextrae a un TEMP,
// así que __dirname / process.execPath / app.getPath('exe') apuntan al TEMP, NO al pen.
// Ahí el único camino confiable es process.env.PORTABLE_EXECUTABLE_DIR.
// En el build `zip` no existe esa variable, pero process.execPath SÍ es el .exe real.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const NOMBRE_CONFIG = 'config_datos.json';

// Nombre propio (no "datos") para no pisarnos con otro programa.
const NOMBRE_CARPETA = 'gestor_afip_atm_datos';

let carpetaCache = null;

/** Ruta del puntero de config. Vive SIEMPRE en userData (estable y escribible). */
function rutaConfig() {
    return path.join(app.getPath('userData'), NOMBRE_CONFIG);
}

/** Lee la carpeta elegida a mano, o null si no hay / está roto. */
function leerOverride() {
    try {
        const parsed = JSON.parse(fs.readFileSync(rutaConfig(), 'utf8'));
        const c = parsed && typeof parsed.carpetaDatos === 'string' ? parsed.carpetaDatos.trim() : '';
        return c || null;
    } catch (e) {
        if (e.code !== 'ENOENT') console.error('[rutasDatos] config ilegible:', e.message);
        return null;
    }
}

/** ¿Se puede escribir en esta carpeta? Prueba real (crea y borra un archivo temporal). */
function esEscribible(carpeta) {
    try {
        fs.mkdirSync(carpeta, { recursive: true });
        const testigo = path.join(carpeta, `.w_${process.pid}.tmp`);
        fs.writeFileSync(testigo, '');
        fs.unlinkSync(testigo);
        return true;
    } catch {
        return false;
    }
}

/** Carpeta del .exe real en Windows empaquetado (zip o portable), o null (dev / Linux). */
function carpetaDelExe() {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
    if (!app.isPackaged || process.platform !== 'win32') return null;
    return path.dirname(process.execPath);
}

/** Un nivel más arriba; en la raíz del disco no hay más arriba → la misma. */
function nivelDeArriba(carpeta) {
    return path.dirname(carpeta);
}

/**
 * La decisión, sin tocar el disco (se testea con funciones de mentira).
 * dirExe = carpeta del .exe o null; escribible(carpeta) → boolean.
 */
function elegirCarpetaDatos({ override, dirExe, userData, escribible }) {
    // 1) Elegida a mano.
    if (override) {
        if (escribible(override)) return override;
        console.error('[rutasDatos] carpeta elegida no escribible, ignorada:', override);
    }
    // 2) Un nivel más arriba del .exe (en la raíz, el mismo nivel).
    if (dirExe) {
        const destino = nivelDeArriba(dirExe);
        if (escribible(destino)) return path.join(destino, NOMBRE_CARPETA);
    }
    // 3) userData.
    return path.join(userData, NOMBRE_CARPETA);
}

/**
 * Resuelve la carpeta de datos (lazy + cacheada: no cambia durante la ejecución).
 * Asegura que la carpeta exista (mkdir -p) antes de devolverla.
 */
function getCarpetaDatos() {
    if (carpetaCache) return carpetaCache;
    const base = elegirCarpetaDatos({
        override: leerOverride(),
        dirExe: carpetaDelExe(),
        userData: app.getPath('userData'),
        escribible: esEscribible,
    });
    fs.mkdirSync(base, { recursive: true });
    carpetaCache = base;
    return carpetaCache;
}

/** Ruta absoluta a un archivo de datos por nombre. Único punto de armado de rutas. */
function rutaDato(nombreArchivo) {
    return path.join(getCarpetaDatos(), nombreArchivo);
}

/** Carpeta de los .log diarios (ver registroConsola.js). Siempre dentro de la de datos. */
function getCarpetaLogs() {
    return path.join(getCarpetaDatos(), 'logs');
}

/**
 * Escritura ATÓMICA: escribe a un `.tmp` y hace rename sobre el destino. Un rename es
 * atómico dentro del mismo filesystem, así que sacar el pendrive a mitad de guardado NO
 * deja el .json corrupto: o queda el viejo entero, o el nuevo entero.
 */
function escribirAtomico(rutaDestino, contenido) {
    const tmp = `${rutaDestino}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, contenido, 'utf8');
    fs.renameSync(tmp, rutaDestino);
    return true;
}

/**
 * Persiste (o limpia con null) la carpeta elegida por el usuario y invalida la cache.
 * Valida escritura antes de aceptar. Devuelve { ok, carpeta } o { ok:false, error }.
 * OJO: el proceso ya tiene stores atados a la ruta vieja → conviene relaunch tras esto.
 */
function setCarpetaDatos(nuevaCarpeta) {
    if (nuevaCarpeta != null) {
        if (typeof nuevaCarpeta !== 'string' || !nuevaCarpeta.trim()) {
            return { ok: false, error: 'ruta_invalida' };
        }
        if (!esEscribible(nuevaCarpeta)) return { ok: false, error: 'no_escribible' };
    }
    try {
        const cfg = { carpetaDatos: nuevaCarpeta || undefined };
        escribirAtomico(rutaConfig(), JSON.stringify(cfg, null, 2));
        carpetaCache = null; // se re-resuelve al próximo getCarpetaDatos()
        return { ok: true, carpeta: nuevaCarpeta || null };
    } catch (e) {
        return { ok: false, error: e.message };
    }
}

/** Info para la UI: dónde estamos parados y por qué. */
function getInfoDatos() {
    const carpeta = getCarpetaDatos();
    const override = leerOverride();
    const esOverride = !!override && carpeta === override;
    const dirExe = carpetaDelExe();
    return {
        carpeta,
        esOverride,
        // "Al lado del programa": la de la regla 2.
        esPortable: !esOverride && !!dirExe && path.dirname(carpeta) === nivelDeArriba(dirExe),
        existe: fs.existsSync(carpeta),
        escribible: esEscribible(carpeta),
    };
}

module.exports = {
    getCarpetaDatos,
    getCarpetaLogs,
    rutaDato,
    escribirAtomico,
    setCarpetaDatos,
    getInfoDatos,
    elegirCarpetaDatos,
    NOMBRE_CARPETA,
};
