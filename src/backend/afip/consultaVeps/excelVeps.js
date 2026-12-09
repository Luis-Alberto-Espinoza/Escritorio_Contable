// afip/consultaVeps/excelVeps.js
// Excel resumen de los VEP bajados de un cliente: una hoja "VEP" con un renglón por VEP
// (los subVEPs van debajo de su consolidado) y el archivo PDF que le corresponde.

const ExcelJS = require('exceljs');
const estilos = require('../../tablasPdf/motor/utils/estilosExcel.js');

const ENCABEZADO = ['Estado', 'Nro. VEP', 'Tipo', 'Consolidado', 'Descripción', 'Enviado a', 'Importe', 'Fecha de pago', 'PDF'];

// "2026-08-27 15:50:09.0" → Date para Excel; vacío → null.
// En UTC a propósito: ExcelJS guarda la fecha en UTC, así la celda muestra la misma hora que AFIP.
function fechaDePago(texto) {
    const m = String(texto || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
}

/**
 * @param {Array<{estadoTexto, vep, archivo, error}>} filas
 * @param {{cuit, nombre}} contribuyente
 * @param {{desde, hasta}} rango  AAAAMM
 * @param {string} ruta  dónde guardar
 */
async function generarExcelVeps(filas, contribuyente, rango, ruta) {
    const wb = new ExcelJS.Workbook();
    const hoja = wb.addWorksheet('VEP');

    const verMes = (p) => `${p.slice(4)}/${p.slice(0, 4)}`;
    hoja.getCell(1, 1).value = `VEP de ${contribuyente.nombre || ''} - CUIT ${contribuyente.cuit} - período fiscal ${verMes(rango.desde)} a ${verMes(rango.hasta)}`;
    estilos.estilizarTitulo(hoja.getCell(1, 1));
    hoja.mergeCells(1, 1, 1, ENCABEZADO.length);

    const filaEnc = 3;
    hoja.getRow(filaEnc).values = ENCABEZADO;
    for (const f of filas) {
        const v = f.vep;
        const tipo = v.isSubVep ? 'SubVEP' : (v.isSuperVep ? 'Consolidado' : 'VEP');
        const fila = hoja.addRow([
            f.estadoTexto,
            Number(v.nroVep),
            tipo,
            v.isSubVep ? Number(v.superVep) || v.superVep : '',
            v.descripcion || '',
            v.entidadPago || '',
            typeof v.importe === 'number' ? v.importe : Number(v.importe) || null,
            fechaDePago(v.fechaDePago),
            f.archivo || (f.error ? `No se bajó: ${f.error}` : '')
        ]);
        f.fila = fila.number;
    }
    estilos.estilizarTabla(hoja, { filaEncabezado: filaEnc });
    // Después de la tabla: la cebra pisaría los colores y el formato de los números.
    for (const f of filas) {
        const fila = hoja.getRow(f.fila);
        fila.getCell(2).numFmt = estilos.FMT_ENTERO;
        fila.getCell(4).numFmt = estilos.FMT_ENTERO;
        fila.getCell(8).numFmt = 'dd/mm/yyyy hh:mm';
        if (f.error) estilos.marcarEstado(fila.getCell(9), 'error');
    }
    estilos.autoajustarAnchos(hoja, ENCABEZADO.length, { maximo: 50 });
    estilos.ajustarImpresion(hoja);

    await wb.xlsx.writeFile(ruta);
    return ruta;
}

module.exports = { generarExcelVeps };
