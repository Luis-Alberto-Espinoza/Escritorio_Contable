// afip/declaracionJurada/cargaManual.js
// Carga SIN Excel: los datos que el usuario tipea en la pantalla → el MISMO modelo canónico
// que devuelven los parsers. El flujo no distingue el origen, salvo por `manual: true`, que
// lo hace cortar (sin grabar) si alguna actividad no se pudo cargar.

/**
 * @param {Object} manual  { actividades: [{ codigo, alicuota, base }], saldoAFavorAnterior }
 *                         alicuota en porcentaje (3 = 3 %); importes como número.
 * @param {string} periodo AAAAMM
 * @throws {Error} con mensaje para el usuario si falta o no cierra algún dato.
 */
function armarModelo(manual, periodo) {
    const lista = (manual && manual.actividades) || [];
    if (!lista.length) throw new Error('Cargá al menos una actividad.');

    const vistas = new Set();
    const actividades = lista.map((a, i) => {
        const n = i + 1;
        const codigo = String(a.codigo || '').trim();
        if (!/^\d+$/.test(codigo)) throw new Error(`Actividad ${n}: falta el código (solo números).`);
        if (!Number.isFinite(a.alicuota) || a.alicuota < 0 || a.alicuota > 100) {
            throw new Error(`Actividad ${n}: la alícuota tiene que estar entre 0 y 100.`);
        }
        if (!Number.isFinite(a.base) || a.base < 0) throw new Error(`Actividad ${n}: la base imponible no es válida.`);
        // La misma fila de ARCA dos veces: la segunda pisaría a la primera.
        const clave = `${codigo}|${a.alicuota}`;
        if (vistas.has(clave)) throw new Error(`Actividad ${n}: el código ${codigo} con esa alícuota está repetido.`);
        vistas.add(clave);
        return { codigo, actividad: `Actividad ${codigo}`, base: a.base, alicuota: a.alicuota / 100 };
    });

    const saldo = manual.saldoAFavorAnterior == null ? 0 : manual.saldoAFavorAnterior;
    if (!Number.isFinite(saldo) || saldo < 0) throw new Error('El saldo a favor anterior no es válido.');

    return { manual: true, hoja: 'carga manual', periodo: String(periodo), actividades, safAnterior: saldo };
}

module.exports = { armarModelo };
