// buscarCarpetaCliente.js
// Encuentra la carpeta de descargas de un cliente SIN crear nada (getDownloadPath sí crea).
//
// Se busca por CUIT y no armando el nombre: la razón social puede cambiar y algunos servicios
// arman la carpeta con otro nombre, así que el mismo CUIT puede tener 2 carpetas
// (ver docs/rutaArchivos/unificar_guardado_archivos.md).

const fs = require('fs');
const path = require('path');

const SUBCARPETA = { afip: 'archivos_afip', atm: 'archivos_atm' };

/**
 * @param {string} downloadsPath  ruta base de descargas (app.getPath('downloads'))
 * @param {string} cuit
 * @param {'afip'|'atm'} origen
 * @returns {string|null}  ruta a `<cuit>_<Nombre>/archivos_<origen>`, o null si no hay.
 *          Si hay varias carpetas del mismo CUIT, la modificada más recientemente.
 */
function buscarCarpetaCliente(downloadsPath, cuit, origen) {
    const sub = SUBCARPETA[origen];
    const cuitLimpio = String(cuit || '').replace(/\D/g, '');
    if (!sub || !cuitLimpio) return null;

    const base = path.join(downloadsPath, 'gestor_afip_atm');
    let entradas;
    try {
        entradas = fs.readdirSync(base, { withFileTypes: true });
    } catch (_) {
        return null; // todavía no se descargó nada de ningún cliente
    }

    const candidatas = entradas
        .filter(e => e.isDirectory() && (e.name === cuitLimpio || e.name.startsWith(cuitLimpio + '_')))
        .map(e => path.join(base, e.name, sub))
        .map(ruta => {
            try {
                const st = fs.statSync(ruta);
                return st.isDirectory() ? { ruta, cuando: st.mtimeMs } : null;
            } catch (_) {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => b.cuando - a.cuando);

    return candidatas.length ? candidatas[0].ruta : null;
}

module.exports = { buscarCarpetaCliente };
