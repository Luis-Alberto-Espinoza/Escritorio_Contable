// rutasDatos.js — costura única para resolver DÓNDE viven los .json de la app.
//
// Antes cada store clavaba `path.join(app.getPath('userData'), '<archivo>')`. Ahora
// todos preguntan acá. El día que se cambie la ubicación (o se agregue SQLite), se toca
// SOLO este archivo.
//
// Orden de resolución (ver docs/rutaArchivos/prompt_centralizar_rutas.md):
//   1. Override del usuario: <userData>/config_datos.json → { carpetaDatos }.
//   2. Default: <padre>/gestor_afip_atm_datos, donde <padre> es la carpeta del .exe
//      (portable o zip descomprimido, ver carpetaAlLadoDelExe) o, si no hay, userData.
//      La 1ª vez migra la ubicación vieja (`datos/` o .json sueltos en userData).
//
// TRAMPA del portable: en un build `target: portable` el .exe se autoextrae a un TEMP,
// así que __dirname / process.execPath / app.getPath('exe') apuntan al TEMP, NO al pen.
// Ahí el único camino confiable es process.env.PORTABLE_EXECUTABLE_DIR.
// En el build `zip` (carpeta ya descomprimida, sin pasar por TEMP: hay PCs donde el
// antivirus o una política bloquean ese autoextraído) no existe esa variable, pero
// process.execPath SÍ es el .exe real → su carpeta es "al lado del programa".

const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const NOMBRE_CONFIG = 'config_datos.json';

// Nombre propio (no "datos") para no pisarnos con otro programa.
const NOMBRE_CARPETA = 'gestor_afip_atm_datos';
const NOMBRE_CARPETA_VIEJA = 'datos';

// Lo que se mueve desde la ubicación vieja. Nombres exactos: nunca se toca otra cosa.
const ARCHIVOS_DE_DATOS = [
    'contribuyentes.json',
    'grupos.json',
    'historial.ndjson',
    'listas_atm.json',
    'listas_planes_pago.json',
    'cuits_asociados_planes.json',
];

let carpetaCache = null;

/** Ruta del puntero de config. Vive SIEMPRE en userData (estable y escribible). */
function rutaConfig() {
    return path.join(app.getPath('userData'), NOMBRE_CONFIG);
}

/** Lee el override del usuario, o null si no hay / está roto. */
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

/**
 * Carpeta que CONTIENE a la de datos. La única diferencia entre builds: el portable
 * (sin instalar) no tiene otro lugar que viaje con el pen que al lado del .exe; el
 * resto usa userData. La carpeta de datos adentro es la misma en todos los casos.
 */
function carpetaPadre() {
    return carpetaAlLadoDelExe() || app.getPath('userData');
}

/**
 * Carpeta del ejecutable real, o null si no corresponde:
 *   - portable → PORTABLE_EXECUTABLE_DIR (execPath apunta al TEMP).
 *   - zip/carpeta descomprimida en Windows → dirname(execPath), si se puede escribir
 *     (en Program Files no se puede → userData).
 *   - dev (`electron .`) o Linux (deb/AppImage, carpetas de solo lectura) → null.
 * Compatibilidad: si al lado del .exe todavía no hay datos pero en userData sí
 * (quien ya usaba la versión descomprimida), se sigue usando userData para no
 * "perder" los clientes.
 */
function carpetaAlLadoDelExe() {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
    if (!app.isPackaged || process.platform !== 'win32') return null;

    const dirExe = path.dirname(process.execPath);
    if (fs.existsSync(path.join(dirExe, NOMBRE_CARPETA))) return dirExe;
    if (fs.existsSync(path.join(app.getPath('userData'), NOMBRE_CARPETA))) return null;
    return esEscribible(dirExe) ? dirExe : null;
}

/**
 * Migra la ubicación vieja a `nueva` (solo si `nueva` todavía no existe):
 *   a) `<padre>/datos/` (portable viejo) → se renombra entera.
 *   b) .json sueltos en `<padre>` (userData viejo, mezclados con la caché de Chromium)
 *      → se MUEVEN adentro (mover, no copiar: no quedan duplicados).
 * Mismo código en Windows y Linux; cada paso simplemente no hace nada si no aplica.
 */
function migrarUbicacionVieja(padre, nueva) {
    const datosViejo = path.join(padre, NOMBRE_CARPETA_VIEJA);
    if (fs.existsSync(datosViejo)) {
        fs.renameSync(datosViejo, nueva);
        console.log('[rutasDatos] migrado', datosViejo, '→', nueva);
        return;
    }
    fs.mkdirSync(nueva, { recursive: true });
    for (const archivo of ARCHIVOS_DE_DATOS) {
        const origen = path.join(padre, archivo);
        if (fs.existsSync(origen)) {
            fs.renameSync(origen, path.join(nueva, archivo));
            console.log('[rutasDatos] movido', origen, '→', nueva);
        }
    }
}

/**
 * Resuelve la carpeta de datos (lazy + cacheada: no cambia durante la ejecución).
 * Asegura que la carpeta exista (mkdir -p) antes de devolverla.
 */
function getCarpetaDatos() {
    if (carpetaCache) return carpetaCache;

    let base = null;

    // 1) Override del usuario, si es válido y escribible. Se respeta tal cual.
    const override = leerOverride();
    if (override) {
        if (esEscribible(override)) base = override;
        else console.error('[rutasDatos] carpeta override no escribible, ignorada:', override);
    }

    // 2) Default: <padre>/gestor_afip_atm_datos, migrando la ubicación vieja la 1ª vez.
    if (!base) {
        const padre = carpetaPadre();
        base = path.join(padre, NOMBRE_CARPETA);
        if (!fs.existsSync(base)) {
            try {
                migrarUbicacionVieja(padre, base);
            } catch (e) {
                console.error('[rutasDatos] no se pudo migrar la ubicación vieja:', e.message);
            }
        }
    }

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
    return {
        carpeta,
        esOverride: !!override && carpeta === override,
        esPortable: !override && !!carpetaAlLadoDelExe(), // "al lado del programa" (portable o zip)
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
};
