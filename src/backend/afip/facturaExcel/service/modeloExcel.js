// facturaExcel/service/modeloExcel.js
// El Excel para completar: hojas "Facturas" y "Líneas" con sus encabezados,
// listas desplegables (de una hoja oculta "Listas") y una hoja "Ayuda".
// Trae la factura N° 1 de ejemplo con los valores de siempre ya escritos, sin
// descripción ni precio: si nadie la completa, el lector da error y no se emite.
// Encabezados por requisito (columnas.js): rojo = obligatoria, naranja = según el caso,
// violeta = opcional. Una celda obligatoria vacía se pinta sola (formato condicional)
// apenas se empieza a llenar la fila.
//
// Facturas arriba de todo:  filas 1 a 4 = qué significa cada color (en la columna A),
//                           fila 4 = también el grupo "Condición de venta", fila 5 = títulos,
//                           datos desde la fila 6. Quedan fijas las filas 1 a 5 y la
//                           columna A, así la explicación se ve aunque te muevas.
// Líneas: títulos en la fila 1 y datos desde la 2 (todas sus columnas son obligatorias).

const ExcelJS = require('exceljs');
const {
    COMPROBANTES, ACTIVIDADES, CONDICIONES_IVA, CONSUMIDOR_FINAL, UNIDADES, ALICUOTAS, ALICUOTA_DEFECTO,
} = require('./catalogo.js');
const {
    HOJA_FACTURAS, HOJA_LINEAS, COLUMNAS_FACTURAS, COLUMNAS_VENTA, columnasLineas, SIEMPRE, SEGUN, OPCIONAL,
} = require('./columnas.js');

const FILAS_CON_LISTA = 500;
const COLOR = { [SIEMPRE]: 'FFB3261E', [SEGUN]: 'FFC55A11', [OPCIONAL]: 'FF4B3B8F' };   // rojo, naranja, violeta
const ROJO_CLARO = 'FFFFC7CE';      // celda obligatoria que falta
const GRIS = 'FFD9D9D9';            // celda que no se usa (fechas de servicio en un producto)
const MARCA_VENTA = 'x';
const BLANCO = { argb: 'FFFFFFFF' };

const esVenta = (c) => COLUMNAS_VENTA.includes(c);

const pintar = (celda, color) => { celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } }; };

// Letra de columna de una clave ("comprobante" → "C").
const letra = (columnas, clave) => String.fromCharCode(65 + columnas.findIndex(c => c.clave === clave));
const ultimaLetra = (columnas) => String.fromCharCode(64 + columnas.length);

// Una hoja del modelo: dónde están los títulos y desde qué fila van los datos.
function crearHoja(libro, nombre, columnas, filaTitulos) {
    const hoja = libro.addWorksheet(nombre);
    hoja.columns = columnas.map(c => ({ key: c.clave, width: c.ancho }));
    const h = { hoja, columnas, filaTitulos, primera: filaTitulos + 1 };
    h.rango = (clave) => `${letra(columnas, clave)}${h.primera}:${letra(columnas, clave)}${FILAS_CON_LISTA}`;
    h.celda = (clave) => `$${letra(columnas, clave)}${h.primera}`;   // fórmula escrita para la primera fila de datos
    // La fila ya tiene algo escrito: las filas sin usar no se pintan.
    h.usada = `COUNTA($A${h.primera}:$${ultimaLetra(columnas)}${h.primera})>0`;
    return h;
}

function encabezados(h) {
    const fila = h.hoja.getRow(h.filaTitulos);
    fila.height = 30;   // los títulos largos pasan a 2 renglones en vez de ensanchar la columna
    h.columnas.forEach((c, i) => {
        const celda = fila.getCell(i + 1);
        celda.value = c.titulo;   // sin asterisco: lo dice el color (el usuario lo prefirió así)
        celda.font = { bold: true, color: BLANCO };
        pintar(celda, COLOR[c.requisito]);
        celda.alignment = { wrapText: true, vertical: 'middle', horizontal: esVenta(c) ? 'center' : undefined };
    });
}

// Facturas: qué significa cada color, en la columna A (angosta y fija), y el grupo
// "Condición de venta" sobre sus seis columnas.
function explicacionYGrupos(h) {
    [
        [COLOR[SIEMPRE], 'Obligatoria'], [COLOR[SEGUN], 'Según el caso'], [COLOR[OPCIONAL], 'Opcional'],
        [GRIS, 'No se usa'],   // fechas de servicio en un producto
    ].forEach(([color, texto], i) => {
        const celda = h.hoja.getCell(`A${i + 1}`);
        celda.value = texto;
        celda.font = { bold: true, size: 8, color: color === GRIS ? { argb: 'FF333333' } : BLANCO };
        pintar(celda, color);
        celda.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    });
    h.hoja.getRow(2).height = 22;   // "Según el caso" va en 2 renglones

    const primera = letra(h.columnas, COLUMNAS_VENTA[0].clave);
    const ultima = letra(h.columnas, COLUMNAS_VENTA[COLUMNAS_VENTA.length - 1].clave);
    const filaGrupo = h.filaTitulos - 1;
    h.hoja.mergeCells(`${primera}${filaGrupo}:${ultima}${filaGrupo}`);
    const grupo = h.hoja.getCell(`${primera}${filaGrupo}`);
    grupo.value = 'Condición de venta  (marcá con x, una o varias)';
    grupo.font = { bold: true, color: BLANCO };
    pintar(grupo, COLOR[SIEMPRE]);
    grupo.alignment = { horizontal: 'center', vertical: 'middle' };

    h.hoja.views = [{ state: 'frozen', xSplit: 1, ySplit: h.filaTitulos }];
}

function lista(h, clave, rangoListas, ayuda) {
    h.hoja.dataValidations.add(h.rango(clave), {
        type: 'list', allowBlank: true, formulae: [rangoListas],
        showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Valor no esperado', error: ayuda,
    });
}

// Pinta las celdas del rango donde la fórmula da verdadero (formato condicional:
// la fórmula se escribe para la primera fila de datos y Excel la corre fila por fila).
function pintarSi(h, rango, formula, color = ROJO_CLARO) {
    h.hoja.addConditionalFormatting({
        ref: rango,
        rules: [{
            type: 'expression',
            formulae: [formula],
            style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: color } } },
        }],
    });
}

// Las "siempre" se pintan si están vacías en una fila usada (menos las de venta,
// que van como grupo: alcanza con una marcada).
function marcarSiempre(h) {
    for (const c of h.columnas.filter(x => x.requisito === SIEMPRE && !esVenta(x))) {
        pintarSi(h, h.rango(c.clave), `AND(${h.usada},${h.celda(c.clave)}="")`);
    }
}

// Las "según el caso" de Facturas, con la misma regla que el lector.
function marcarSegunCaso(h) {
    const actividad = h.celda('actividad');
    for (const clave of ['desde', 'hasta', 'vtoPago']) {
        pintarSi(h, h.rango(clave), `AND(${h.usada},${actividad}="Servicio",${h.celda(clave)}="")`);
        pintarSi(h, h.rango(clave), `${actividad}="Producto"`, GRIS);   // en los productos no se usan
    }
    // N° doc.: lo piden las "A" y cualquier receptor que no sea Consumidor Final.
    const iva = h.celda('condicionIva');
    pintarSi(h, h.rango('documento'),
        `AND(${h.usada},${h.celda('documento')}="",OR(RIGHT(${h.celda('comprobante')},2)=" A",AND(${iva}<>"",${iva}<>"Consumidor Final")))`);
}

// Condición de venta: lista de solo "x" en cada columna y, si ninguna está marcada,
// se pintan todas.
function columnasDeVenta(h) {
    const primera = letra(h.columnas, COLUMNAS_VENTA[0].clave);
    const ultima = letra(h.columnas, COLUMNAS_VENTA[COLUMNAS_VENTA.length - 1].clave);
    const rango = `${primera}${h.primera}:${ultima}${FILAS_CON_LISTA}`;
    h.hoja.dataValidations.add(rango, {
        type: 'list', allowBlank: true, formulae: [`"${MARCA_VENTA}"`],
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Condición de venta',
        error: 'Marcá con x o dejá vacío.',
    });
    pintarSi(h, rango, `AND(${h.usada},COUNTA($${primera}${h.primera}:$${ultima}${h.primera})=0)`);
}

// Formato de las celdas de datos (no de la columna entera: pisaría la explicación y los títulos).
function formatoDatos(h, claves, estilo) {
    for (const clave of claves) {
        const col = letra(h.columnas, clave);
        for (let n = h.primera; n <= FILAS_CON_LISTA; n++) Object.assign(h.hoja.getCell(`${col}${n}`), estilo);
    }
}

// Fecha de hoy a medianoche UTC, que es como la lee fechaDe.
const fechaDeHoy = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

/**
 * @param {'B'|'C'} tipoEmisor  define qué comprobantes ofrece y si va la alícuota
 * @param {Date} [hoy]  fecha que se escribe en la factura de ejemplo
 * @returns {Promise<Buffer>}
 */
async function generarModeloExcel(tipoEmisor, hoy = new Date()) {
    const libro = new ExcelJS.Workbook();
    const facturas = crearHoja(libro, HOJA_FACTURAS, COLUMNAS_FACTURAS, 5);
    const lineas = crearHoja(libro, HOJA_LINEAS, columnasLineas(tipoEmisor), 1);
    const ayuda = libro.addWorksheet('Ayuda');
    const listas = libro.addWorksheet('Listas', { state: 'hidden' });

    encabezados(facturas);
    explicacionYGrupos(facturas);
    encabezados(lineas);
    lineas.hoja.views = [{ state: 'frozen', ySplit: 1 }];

    // Hoja oculta con las opciones: una columna por lista.
    const opciones = [
        ['Comprobante', (COMPROBANTES[tipoEmisor] || []).map(c => c.texto)],
        ['Actividad', ACTIVIDADES],
        ['Condición IVA', CONDICIONES_IVA.map(c => c.texto)],
        ['Unidad', UNIDADES],
        ['Alícuota IVA', ALICUOTAS.map(a => a.texto)],
    ];
    const rango = {};
    opciones.forEach(([titulo, valores], i) => {
        const col = String.fromCharCode(65 + i);
        listas.getCell(`${col}1`).value = titulo;
        valores.forEach((v, j) => { listas.getCell(`${col}${j + 2}`).value = v; });
        rango[titulo] = `Listas!$${col}$2:$${col}$${valores.length + 1}`;
    });

    lista(facturas, 'comprobante', rango['Comprobante'], 'Elegí un comprobante de la lista.');
    lista(facturas, 'actividad', rango['Actividad'], 'Servicio o Producto.');
    lista(facturas, 'condicionIva', rango['Condición IVA'], 'Elegí una condición de la lista.');
    lista(lineas, 'unidad', rango['Unidad'], 'Elegí una unidad de la lista.');
    if (tipoEmisor === 'B') lista(lineas, 'alicuota', rango['Alícuota IVA'], 'Elegí una alícuota de la lista.');
    formatoDatos(facturas, ['fecha', 'desde', 'hasta', 'vtoPago'], { numFmt: 'dd/mm/yyyy' });
    formatoDatos(facturas, ['documento'], { numFmt: '@' });   // que no lo pase a 2,01E+10
    formatoDatos(facturas, COLUMNAS_VENTA.map(c => c.clave), { alignment: { horizontal: 'center' } });

    // Factura de ejemplo con los valores de siempre a la vista.
    const fecha = fechaDeHoy(hoy);
    const ejemplo = {
        numero: 1,
        fecha, desde: fecha, hasta: fecha, vtoPago: fecha,
        comprobante: (COMPROBANTES[tipoEmisor] || [])[0]?.texto || '',
        actividad: 'Servicio',
        condicionIva: CONDICIONES_IVA.find(c => c.codigo === CONSUMIDOR_FINAL).texto,
        ventaCuentaCorriente: MARCA_VENTA,
    };
    const ejemploLinea = {
        factura: 1, cantidad: 1, unidad: 'unidades',
        ...(tipoEmisor === 'B' ? { alicuota: ALICUOTAS.find(a => a.codigo === ALICUOTA_DEFECTO).texto } : {}),
    };
    for (const [h, valores] of [[facturas, ejemplo], [lineas, ejemploLinea]]) {
        const fila = h.hoja.getRow(h.primera);
        for (const [clave, v] of Object.entries(valores)) fila.getCell(letra(h.columnas, clave)).value = v;
    }

    // Lo que falta, en rojo, mientras se completa el archivo.
    marcarSiempre(facturas);
    marcarSegunCaso(facturas);
    columnasDeVenta(facturas);
    marcarSiempre(lineas);

    ayuda.getColumn(1).width = 110;
    [
        'Cómo completar este Excel',
        '',
        'Colores de los encabezados (arriba a la izquierda de "Facturas" está la referencia):',
        '  Rojo: obligatoria en todas las filas.',
        '  Naranja: obligatoria según el caso (se explica abajo).',
        '  Violeta: opcional.',
        'Si falta algo obligatorio en una fila que empezaste, la celda se pinta de rojo claro.',
        'Gris: en esa fila la celda no se usa (por ejemplo, las fechas de servicio en un producto).',
        'La factura N° 1 viene de ejemplo con los valores de siempre: completale la descripción y el precio en "Líneas",',
        'cambiá lo que haga falta y copiá las filas hacia abajo para más facturas. La fecha es la del día en que bajaste el modelo.',
        '',
        `Hoja "${HOJA_FACTURAS}": una fila por factura.`,
        '  N°: 1, 2, 3… (sin repetir). Une cada factura con sus renglones de la hoja "Líneas".',
        '  Fecha: dd/mm/aaaa.',
        '  Comprobante, Actividad y Condición IVA: de la lista.'
            + (tipoEmisor === 'B' ? ' En los "B" no va IVA Responsable Inscripto ni Monotributo: a esos se les hace Factura A.' : ''),
        '  Desde / Hasta / Vto. pago: obligatorias si la actividad es Servicio. Con Producto se ponen grises: no hacen falta.',
        '  N° doc.: CUIT (11 dígitos) o DNI (7 u 8). Obligatorio en las "A" (CUIT) y si el receptor no es Consumidor Final.',
        '     Vacío = consumidor final sin identificar.',
        '  Condición de venta: una columna por opción.',
        `     ${COLUMNAS_VENTA.map(c => (c.titulo === c.venta ? c.titulo : `${c.titulo} = ${c.venta}`)).join('; ')}.`,
        '     Marcá con x la que corresponde; podés marcar varias. Al menos una.',
        '  Nombre: opcional (nombra la carpeta del PDF).',
        '',
        `Hoja "${HOJA_LINEAS}": una fila por renglón de la factura. Todas las columnas son obligatorias.`,
        '  N° factura: el N° de la hoja "Facturas". Una factura con 3 renglones = 3 filas con el mismo N°.',
        '  Cantidad y Precio unitario: mayores a 0, con centavos si hace falta.',
        tipoEmisor === 'B' ? '  Unidad y Alícuota IVA: de la lista.' : '  Unidad: de la lista.',
        '',
        'El cliente que emite y el punto de venta se eligen en la app, no van en el Excel.',
    ].forEach((t, i) => {
        const c = ayuda.getCell(`A${i + 1}`);
        c.value = t;
        if (i === 0) c.font = { bold: true, size: 14 };
    });

    return libro.xlsx.writeBuffer();
}

module.exports = { generarModeloExcel };
