// afip/descargarLibroIvaDdjj/service/excelLibroIva.js
// Excel del Libro IVA armado con el zip que baja el botón "XML" de la Vista Previa (IVA Simple,
// descargarPresentacionZIPNew.do). El zip trae:
//   libro_iva.xml              totales declarados (los del F.2083) + período y secuencia
//   liva_export.xsd            el molde del XML (no se usa)
//   comprobantes_compras.csv   un comprobante por renglón (windows-1252, separador ";", coma decimal)
//   comprobantes_ventas.csv    ídem
// Hojas: Resumen · Compras · Ventas · Control (lo que suman los comprobantes contra lo declarado).
// Las notas de crédito vienen en negativo en los CSV.

const ExcelJS = require('exceljs');
const XLSX = require('xlsx');            // solo para abrir el zip (XLSX.CFB lee zip; ya es dependencia)
const iconv = require('iconv-lite');
const { parse } = require('csv-parse/sync');
const estilos = require('../../../tablasPdf/motor/utils/estilosExcel.js');

// Códigos de comprobante de AFIP (tabla de "Tipos de comprobante"). El que no esté, sale "Tipo N".
const TIPOS = {
    1: 'Factura A', 2: 'Nota de Débito A', 3: 'Nota de Crédito A', 4: 'Recibo A', 5: 'Nota de Venta al Contado A',
    6: 'Factura B', 7: 'Nota de Débito B', 8: 'Nota de Crédito B', 9: 'Recibo B', 10: 'Nota de Venta al Contado B',
    11: 'Factura C', 12: 'Nota de Débito C', 13: 'Nota de Crédito C', 15: 'Recibo C', 16: 'Nota de Venta al Contado C',
    19: 'Factura E', 20: 'Nota de Débito E', 21: 'Nota de Crédito E',
    49: 'Comprobante de Bienes Usados', 51: 'Factura M', 52: 'Nota de Débito M', 53: 'Nota de Crédito M', 54: 'Recibo M',
    60: 'Cuenta de Venta y Líquido Producto A', 61: 'Cuenta de Venta y Líquido Producto B',
    63: 'Liquidación A', 64: 'Liquidación B', 66: 'Despacho de Importación',
    81: 'Tique Factura A', 82: 'Tique Factura B', 83: 'Tique', 109: 'Tique C', 110: 'Tique Nota de Crédito',
    111: 'Tique Factura C', 112: 'Tique Nota de Crédito A', 113: 'Tique Nota de Crédito B', 114: 'Tique Nota de Crédito C',
    115: 'Tique Nota de Débito A', 116: 'Tique Nota de Débito B', 117: 'Tique Nota de Débito C',
    118: 'Tique Factura M', 119: 'Tique Nota de Crédito M', 120: 'Tique Nota de Débito M',
    201: 'Factura de Crédito Electrónica MiPyME A', 202: 'Nota de Débito Electrónica MiPyME A', 203: 'Nota de Crédito Electrónica MiPyME A',
    206: 'Factura de Crédito Electrónica MiPyME B', 207: 'Nota de Débito Electrónica MiPyME B', 208: 'Nota de Crédito Electrónica MiPyME B',
    211: 'Factura de Crédito Electrónica MiPyME C', 212: 'Nota de Débito Electrónica MiPyME C', 213: 'Nota de Crédito Electrónica MiPyME C'
};
const nombreTipo = (codigo) => TIPOS[Number(codigo)] || `Tipo ${codigo}`;
const esNotaCredito = (codigo, total) => /cr[eé]dito/i.test(TIPOS[Number(codigo)] || '') || total < 0;

const TOLERANCIA = 0.01;
const redondear = (n) => Math.round(n * 100) / 100;

// ===== Lectura del zip =====

/** { nombre → Buffer } de los archivos del zip. */
function abrirZip(buffer) {
    if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        throw new Error('lo que bajó el botón XML no es un zip');
    }
    const cfb = XLSX.CFB.read(buffer, { type: 'buffer' });
    const archivos = {};
    for (const f of cfb.FileIndex) {
        if (f.content && f.content.length && f.name) archivos[f.name.toLowerCase()] = Buffer.from(f.content);
    }
    return archivos;
}

// Número del CSV de AFIP: "178088,66" → 178088.66; vacío → null.
function numeroCsv(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return null;
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : s;
}

function leerCsv(buffer) {
    if (!buffer) return { encabezados: [], filas: [] };
    const texto = iconv.decode(buffer, 'win1252');
    const filas = parse(texto, { delimiter: ';', relax_column_count: true, skip_empty_lines: true, bom: true });
    const [encabezados = [], ...datos] = filas;
    return { encabezados: encabezados.map(h => String(h).trim()), filas: datos };
}

/** Valor numérico de <seccion>…<grupo>…<campo> del libro_iva.xml (0 si no está). */
function valorXml(xml, seccion, grupo, campo) {
    const bloque = (texto, tag) => {
        const m = texto.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
        return m ? m[1] : '';
    };
    let t = seccion ? bloque(xml, seccion) : xml;
    if (grupo) t = bloque(t, grupo);
    const v = bloque(t, campo);
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}

/** Lee el zip: datos de la presentación, totales declarados y comprobantes. */
function leerZipLibro(buffer) {
    const archivos = abrirZip(buffer);
    const xmlBuf = archivos['libro_iva.xml'];
    if (!xmlBuf) throw new Error('el zip no trae libro_iva.xml');
    const xml = xmlBuf.toString('utf8');

    const suma = (seccion, grupos, campo) => grupos.reduce((acc, g) => acc + valorXml(xml, seccion, g, campo), 0);
    const declarado = {
        compras: {
            neto: suma('iva_compras', ['totales_compras', 'totales_bienes_usados', 'totales_importacion_bienes', 'totales_importacion_servicios'], 'total_neto_gravado'),
            iva: suma('iva_compras', ['totales_compras', 'totales_bienes_usados', 'totales_importacion_bienes', 'totales_importacion_servicios'], 'total_liquidado')
        },
        ncCompras: {
            neto: suma('iva_compras', ['totales_compras_mlcf_restituir'], 'total_neto_gravado'),
            iva: suma('iva_compras', ['totales_compras_mlcf_restituir'], 'total_liquidado')
        },
        ventas: {
            neto: suma('iva_ventas', ['totales_ventas_ri', 'totales_ventas_cons_fin_exento_no_alcanzado', 'totales_ventas_otros_conceptos_deb_fiscal'], 'total_neto_gravado'),
            iva: suma('iva_ventas', ['totales_ventas_ri', 'totales_ventas_cons_fin_exento_no_alcanzado', 'totales_ventas_otros_conceptos_deb_fiscal'], 'total_liquidado')
        },
        ncVentas: {
            neto: suma('iva_ventas', ['totales_ventas_ri_otros_rest_deb_fiscal', 'totales_ventas_exentos_no_alcanzado_mono_cons_fin_rest_deb_fiscal'], 'total_neto_gravado'),
            iva: suma('iva_ventas', ['totales_ventas_ri_otros_rest_deb_fiscal', 'totales_ventas_exentos_no_alcanzado_mono_cons_fin_rest_deb_fiscal'], 'total_liquidado')
        },
        debitoFiscal: valorXml(xml, null, null, 'total_debito_fiscal'),
        creditoFiscal: valorXml(xml, null, null, 'total_credito_fiscal')
    };

    return {
        presentacion: {
            codigo: valorXml(xml, 'info_presentacion', null, 'codigo'),
            periodo: String(valorXml(xml, 'info_presentacion', null, 'periodo')),
            secuencia: valorXml(xml, 'info_presentacion', null, 'secuencia')
        },
        declarado,
        compras: leerCsv(archivos['comprobantes_compras.csv']),
        ventas: leerCsv(archivos['comprobantes_ventas.csv'])
    };
}

// ===== Cuentas sobre los comprobantes =====

const columnas = (encabezados) => {
    const idx = (re) => encabezados.findIndex(h => re.test(h));
    return {
        fecha: idx(/^fecha de emisi/i),
        tipo: idx(/^tipo de comprobante/i),
        total: idx(/^importe total/i),
        neto: idx(/^total neto gravado/i),
        totalIva: idx(/^total iva/i),
        alicuotas: encabezados.map((h, i) => (/^importe iva \d/i.test(h) ? i : -1)).filter(i => i >= 0)
    };
};

/** Suma neto, IVA (por alícuotas) e IVA de la columna "Total IVA", separando las notas de crédito. */
function sumarComprobantes({ encabezados, filas }) {
    const c = columnas(encabezados);
    const n = (fila, i) => (i >= 0 && typeof numeroCsv(fila[i]) === 'number' ? numeroCsv(fila[i]) : 0);
    const vacio = () => ({ cantidad: 0, neto: 0, iva: 0, total: 0 });
    const r = { comunes: vacio(), nc: vacio(), ivaColumnaTotal: 0, ivaAlicuotas: 0, filasDistintas: 0 };
    for (const fila of filas) {
        const total = n(fila, c.total);
        const grupo = esNotaCredito(fila[c.tipo], total) ? r.nc : r.comunes;
        const ivaAli = c.alicuotas.reduce((acc, i) => acc + n(fila, i), 0);
        grupo.cantidad++;
        grupo.neto += n(fila, c.neto);
        grupo.iva += ivaAli;
        grupo.total += total;
        r.ivaAlicuotas += ivaAli;
        r.ivaColumnaTotal += n(fila, c.totalIva);
        if (c.totalIva >= 0 && Math.abs(ivaAli - n(fila, c.totalIva)) >= TOLERANCIA / 2) r.filasDistintas++;
    }
    for (const g of [r.comunes, r.nc]) for (const k of ['neto', 'iva', 'total']) g[k] = redondear(g[k]);
    r.ivaColumnaTotal = redondear(r.ivaColumnaTotal);
    r.ivaAlicuotas = redondear(r.ivaAlicuotas);
    return r;
}

// ===== Hojas =====

function titulo(hoja, texto, ancho) {
    hoja.addRow([texto]);
    estilos.estilizarTitulo(hoja.getCell(1, 1));
    hoja.getRow(1).height = 22;
    hoja.mergeCells(1, 1, 1, ancho);
    hoja.addRow([]);
}

function hojaComprobantes(wb, nombreHoja, { encabezados, filas }, cabecera) {
    const hoja = wb.addWorksheet(nombreHoja);
    const c = columnas(encabezados);
    // Se agrega "Comprobante" (nombre del tipo) al lado del código.
    const enc = [...encabezados];
    if (c.tipo >= 0) enc.splice(c.tipo + 1, 0, 'Comprobante');
    titulo(hoja, `${nombreHoja} - ${cabecera}`, Math.min(enc.length, 12));
    hoja.addRow(enc);
    const filaEnc = 3;

    if (!filas.length) {
        hoja.addRow(['Sin comprobantes en el período']);
        hoja.mergeCells(filaEnc + 1, 1, filaEnc + 1, Math.min(enc.length, 12));
    }
    for (const f of filas) {
        const valores = f.map((v, i) => {
            if (i === c.fecha) {
                const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
                return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : v;   // ExcelJS escribe en UTC
            }
            if (i === c.tipo) return Number(v) || v;
            const n = numeroCsv(v);
            return n === null ? null : n;   // número si se puede (montos y códigos), si no el texto
        });
        if (c.tipo >= 0) valores.splice(c.tipo + 1, 0, nombreTipo(f[c.tipo]));
        const fila = hoja.addRow(valores);
        if (c.fecha >= 0) fila.getCell(c.fecha + 1).numFmt = estilos.FMT_FECHA;
        if (c.tipo >= 0 && esNotaCredito(f[c.tipo], numeroCsv(f[c.total]) || 0)) {
            fila.getCell(c.tipo + 2).font = { color: { argb: estilos.COLORES.errorTexto }, bold: true };
        }
    }
    const ultimaDato = hoja.rowCount;
    estilos.estilizarTabla(hoja, { filaEncabezado: filaEnc });
    // Columnas que son códigos o números de documento: sin miles.
    enc.forEach((h, i) => {
        if (/punto de venta|n[uú]mero de comprobante|nro\. doc|tipo doc|tipo de comprobante/i.test(h)) {
            hoja.getColumn(i + 1).eachCell((celda, r) => { if (r > filaEnc && typeof celda.value === 'number') celda.numFmt = estilos.FMT_ENTERO; });
        }
    });

    // Totales al pie (solo de las columnas de montos).
    if (filas.length) {
        const pie = hoja.addRow([]);
        pie.getCell(1).value = `Totales (${filas.length} comprobantes)`;
        enc.forEach((h, i) => {
            if (!/importe|neto|iva|cr[eé]dito/i.test(h) || /tipo/i.test(h)) return;
            const col = hoja.getColumn(i + 1).letter;
            const celda = pie.getCell(i + 1);
            celda.value = { formula: `SUBTOTAL(9,${col}${filaEnc + 1}:${col}${ultimaDato})` };
            celda.numFmt = estilos.FMT_MONTO;
        });
        pie.eachCell({ includeEmpty: true }, celda => {
            celda.fill = estilos.FILL_RESALTADO;
            celda.font = { bold: true };
            celda.border = estilos.BORDE_FINO;
        });
    }
    estilos.autoajustarAnchos(hoja, enc.length, { maximo: 40 });
    // Son ~33 columnas: entrar todas en el ancho de una hoja las deja ilegibles. Horizontal, y
    // las columnas siguen en hojas aparte, con el encabezado repetido.
    hoja.pageSetup = { ...hoja.pageSetup, orientation: 'landscape', fitToPage: false, printTitlesRow: `${filaEnc}:${filaEnc}` };
}

function hojaResumen(wb, datos, sumas, cabecera, cliente) {
    const hoja = wb.addWorksheet('Resumen');
    titulo(hoja, `Libro IVA - ${cabecera}`, 5);

    const etiquetas = [
        ['Cliente', cliente.nombre || ''],
        ['CUIT', cliente.cuit],
        ['Período', cliente.periodoTexto],
        ['Presentación', cliente.secuenciaTexto],
        ['Código de presentación', datos.presentacion.codigo || '']
    ];
    for (const [k, v] of etiquetas) {
        const fila = hoja.addRow([k, v]);
        estilos.estilizarEtiqueta(fila.getCell(1));
        fila.getCell(2).alignment = { horizontal: 'left' };
    }
    hoja.addRow([]);

    const filaEnc = hoja.addRow(['Concepto', 'Comprobantes', 'Neto gravado', 'IVA', 'Importe total']).number;
    const agregar = (texto, g) => hoja.addRow([texto, g.cantidad, g.neto, g.iva, g.total]);
    agregar('Compras', sumas.compras.comunes);
    agregar('Notas de crédito de compras', sumas.compras.nc);
    agregar('Ventas', sumas.ventas.comunes);
    agregar('Notas de crédito de ventas', sumas.ventas.nc);
    const desde = filaEnc + 1, hasta = hoja.rowCount;
    estilos.estilizarEncabezado(hoja.getRow(filaEnc));
    estilos.formatearColumnas(hoja, ['Concepto', 'Comprobantes', 'Neto gravado', 'IVA', 'Importe total'], desde, hasta);
    for (let r = desde; r <= hasta; r++) hoja.getRow(r).getCell(2).numFmt = estilos.FMT_ENTERO;
    estilos.aplicarCebra(hoja, desde, hasta, 5);
    hoja.addRow([]);

    const d = datos.declarado;
    const filaEnc2 = hoja.addRow(['Según lo declarado en AFIP', '', '', 'Importe']).number;
    const decl = [
        ['Débito fiscal', d.debitoFiscal],
        ['Crédito fiscal', d.creditoFiscal],
        ['Diferencia (débito menos crédito)', redondear(d.debitoFiscal - d.creditoFiscal)]
    ];
    for (const [k, v] of decl) {
        const fila = hoja.addRow([k, '', '', v]);
        fila.getCell(4).numFmt = estilos.formatoMonto(v);
    }
    estilos.estilizarEncabezado(hoja.getRow(filaEnc2));
    estilos.aplicarCebra(hoja, filaEnc2 + 1, hoja.rowCount, 4);
    const ultima = hoja.getRow(hoja.rowCount);
    ultima.eachCell(c => { c.font = { bold: true }; });

    hoja.getColumn(1).width = 34;
    for (const col of [2, 3, 4, 5]) hoja.getColumn(col).width = 18;
    estilos.ajustarImpresion(hoja);
}

/** Filas del control: lo que suman los comprobantes contra lo que AFIP tiene declarado. */
function filasControl(datos, sumas) {
    const d = datos.declarado;
    const abs = Math.abs;
    const filas = [
        ['Compras: neto gravado', sumas.compras.comunes.neto, d.compras.neto],
        ['Compras: IVA (crédito fiscal)', sumas.compras.comunes.iva, d.compras.iva],
        ['Notas de crédito de compras: neto gravado', abs(sumas.compras.nc.neto), d.ncCompras.neto],
        ['Notas de crédito de compras: IVA', abs(sumas.compras.nc.iva), d.ncCompras.iva],
        ['Ventas: neto gravado', sumas.ventas.comunes.neto, d.ventas.neto],
        ['Ventas: IVA (débito fiscal)', sumas.ventas.comunes.iva, d.ventas.iva],
        ['Notas de crédito de ventas: neto gravado', abs(sumas.ventas.nc.neto), d.ncVentas.neto],
        ['Notas de crédito de ventas: IVA', abs(sumas.ventas.nc.iva), d.ncVentas.iva],
        // El débito fiscal total suma el IVA de ventas y el que se restituye por notas de crédito
        // de compras; el crédito, el IVA de compras y el de notas de crédito de ventas.
        ['Débito fiscal total', redondear(sumas.ventas.comunes.iva + abs(sumas.compras.nc.iva)), d.debitoFiscal],
        ['Crédito fiscal total', redondear(sumas.compras.comunes.iva + abs(sumas.ventas.nc.iva)), d.creditoFiscal]
    ];
    return filas.map(([concepto, comprobantes, declarado]) => {
        const diferencia = redondear(comprobantes - declarado);
        return { concepto, comprobantes: redondear(comprobantes), declarado: redondear(declarado), diferencia, ok: abs(diferencia) < TOLERANCIA };
    });
}

function hojaControl(wb, datos, sumas, cabecera) {
    const hoja = wb.addWorksheet('Control');
    titulo(hoja, `Control - ${cabecera}`, 5);
    const enc = ['Concepto', 'Según comprobantes', 'Declarado en AFIP', 'Diferencia', 'Estado'];
    const filaEnc = hoja.addRow(enc).number;
    const control = filasControl(datos, sumas);
    for (const f of control) {
        const fila = hoja.addRow([f.concepto, f.comprobantes, f.declarado, f.diferencia, f.ok ? 'OK' : 'No cierra']);
        estilos.marcarEstado(fila.getCell(5), f.ok ? 'ok' : 'error');
        if (!f.ok) estilos.marcarEstado(fila.getCell(4), 'error');
    }
    estilos.estilizarEncabezado(hoja.getRow(filaEnc));
    estilos.formatearColumnas(hoja, enc, filaEnc + 1, hoja.rowCount);
    estilos.aplicarCebra(hoja, filaEnc + 1, hoja.rowCount, 5);
    for (let r = filaEnc + 1; r <= hoja.rowCount; r++) hoja.getRow(r).getCell(5).alignment = { horizontal: 'center' };

    // Aviso aparte: la columna "Total IVA" del CSV contra la suma de las alícuotas, comprobante por comprobante.
    hoja.addRow([]);
    const filaEnc2 = hoja.addRow(['Columna "Total IVA" del archivo de AFIP', 'Suma de alícuotas', 'Columna Total IVA', 'Diferencia', 'Comprobantes distintos']).number;
    const avisos = [];
    for (const [texto, s] of [['Compras', sumas.compras], ['Ventas', sumas.ventas]]) {
        const dif = redondear(s.ivaColumnaTotal - s.ivaAlicuotas);
        const fila = hoja.addRow([texto, s.ivaAlicuotas, s.ivaColumnaTotal, dif, s.filasDistintas]);
        fila.getCell(5).numFmt = estilos.FMT_ENTERO;
        if (s.filasDistintas) {
            estilos.marcarEstado(fila.getCell(5), 'aviso');
            avisos.push(`${texto}: en ${s.filasDistintas} comprobante(s) la columna Total IVA no coincide con la suma de las alícuotas (diferencia total ${dif.toFixed(2).replace('.', ',')}). AFIP declara la suma de las alícuotas.`);
        }
    }
    estilos.estilizarEncabezado(hoja.getRow(filaEnc2));
    estilos.formatearColumnas(hoja, ['', 'Suma', 'Columna', 'Diferencia', ''], filaEnc2 + 1, hoja.rowCount);
    estilos.aplicarCebra(hoja, filaEnc2 + 1, hoja.rowCount, 5);
    for (const a of avisos) {
        const fila = hoja.addRow([a]);
        hoja.mergeCells(fila.number, 1, fila.number, 5);
        fila.getCell(1).alignment = { wrapText: true, vertical: 'top' };
        fila.height = 32;
        estilos.marcarEstado(fila.getCell(1), 'aviso', { destacar: false });
    }

    hoja.getColumn(1).width = 44;
    for (const col of [2, 3, 4]) hoja.getColumn(col).width = 20;
    hoja.getColumn(5).width = 22;
    estilos.ajustarImpresion(hoja);
    return control;
}

/**
 * Arma el Excel del libro a partir del zip del botón XML.
 * @param {Buffer} zip
 * @param {{cuit:string, nombre?:string, periodoAAAAMM:string, periodoTexto:string, secuenciaTexto:string, numeroSecuencia:number}} cliente
 * @returns {Promise<{buffer: Buffer, cierra: boolean, conceptosQueNoCierran: string[]}>}
 */
async function armarExcelLibroIva(zip, cliente) {
    const datos = leerZipLibro(zip);
    // El zip es de la presentación que está abierta en IVA Simple: confirmar que es la de la fila.
    if (datos.presentacion.periodo && cliente.periodoAAAAMM && datos.presentacion.periodo !== cliente.periodoAAAAMM) {
        throw new Error(`el zip es de otro período (${datos.presentacion.periodo})`);
    }
    if (datos.presentacion.secuencia && cliente.numeroSecuencia != null && datos.presentacion.secuencia !== cliente.numeroSecuencia) {
        throw new Error(`el zip es de otra presentación (secuencia ${datos.presentacion.secuencia})`);
    }

    const sumas = { compras: sumarComprobantes(datos.compras), ventas: sumarComprobantes(datos.ventas) };
    const cabecera = `${cliente.nombre ? `${cliente.nombre} - ` : ''}CUIT ${cliente.cuit} - ${cliente.periodoTexto} ${cliente.secuenciaTexto}`;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Escritorio Contable';
    hojaResumen(wb, datos, sumas, cabecera, cliente);
    hojaComprobantes(wb, 'Compras', datos.compras, cabecera);
    hojaComprobantes(wb, 'Ventas', datos.ventas, cabecera);
    const control = hojaControl(wb, datos, sumas, cabecera);

    const noCierran = control.filter(f => !f.ok).map(f => f.concepto);
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), cierra: noCierran.length === 0, conceptosQueNoCierran: noCierran };
}

module.exports = { armarExcelLibroIva, leerZipLibro, sumarComprobantes, filasControl, nombreTipo };
