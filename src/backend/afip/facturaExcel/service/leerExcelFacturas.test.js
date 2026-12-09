// node --test src/backend/afip/facturaExcel/service/leerExcelFacturas.test.js
const test = require('node:test');
const assert = require('node:assert');
const ExcelJS = require('exceljs');
const { leerExcelFacturas, fechaDe, numeroDe } = require('./leerExcelFacturas.js');
const { generarModeloExcel } = require('./modeloExcel.js');

const CUIT_OK = '20123456786';      // dígito verificador correcto
const CUIT_MALO = '20123456789';

const TITULOS_FACTURAS = ['N°', 'Fecha', 'Comprobante', 'Actividad', 'Desde', 'Hasta', 'Vto. pago', 'N° doc.', 'Condición IVA',
    'Contado', 'Cta. Cte.', 'Cheque', 'Transf.', 'Otra', 'Otro electr.', 'Nombre'];
const VENTAS = ['Contado', 'Cta. Cte.', 'Cheque', 'Transf.', 'Otra', 'Otro electr.'];

// Una fila de Facturas completa y válida (Factura B de servicio a consumidor final,
// cuenta corriente); los cambios pisan lo que haga falta. venta: { 'Contado': 'x', ... }.
function factura(cambios = {}) {
    const f = {
        numero: 1, fecha: '15/10/2026', comprobante: 'Factura B', actividad: 'Servicio',
        desde: '01/10/2026', hasta: '31/10/2026', vtoPago: '20/11/2026', documento: '', condicionIva: 'Consumidor Final',
        venta: { 'Cta. Cte.': 'x' }, nombre: '', ...cambios,
    };
    return [f.numero, f.fecha, f.comprobante, f.actividad, f.desde, f.hasta, f.vtoPago, f.documento, f.condicionIva,
        ...VENTAS.map(v => f.venta[v] || ''), f.nombre];
}

// Arma un Excel con las filas dadas (encabezados como en el modelo).
function libro(facturas, lineas, { sinAlicuota = false } = {}) {
    const l = new ExcelJS.Workbook();
    const hf = l.addWorksheet('Facturas');
    hf.addRow(TITULOS_FACTURAS.map(t => (t === 'Nombre' ? t : `${t} *`)));   // con asterisco a mano: igual las encuentra
    facturas.forEach(f => hf.addRow(f));
    const hl = l.addWorksheet('Líneas');
    hl.addRow(['N° factura', 'Descripción', 'Cantidad', 'Unidad', 'Precio unitario', ...(sinAlicuota ? [] : ['Alícuota IVA'])]);
    lineas.forEach(x => hl.addRow(x));
    return l;
}

test('una factura completa arma el grupo que entiende el motor', () => {
    const r = leerExcelFacturas(libro(
        [factura({ comprobante: 'Factura A', documento: CUIT_OK, condicionIva: 'IVA Responsable Inscripto', venta: { 'Contado': 'x', 'Transf.': 'X' }, nombre: 'Juan' })],
        [[1, 'Honorarios', 2, 'unidades', '1.500,50', '10,5%'], [1, 'Viáticos', 1, 'Unidades', 300, '21%']]
    ), { tipoEmisor: 'B' });
    assert.deepStrictEqual(r.errores, []);
    assert.strictEqual(r.facturas.length, 1);
    const f = r.facturas[0];
    assert.strictEqual(f.total, 3301);
    const dc = f.grupo.datosComunes;
    assert.strictEqual(dc.tipoComprobante, '10');
    assert.strictEqual(dc.fechaComprobante, '15/10/2026');
    assert.strictEqual(dc.fechaVtoPago, '20/11/2026');
    assert.deepStrictEqual(dc.receptor, {
        tipoDocumento: 80, numeroDocumento: CUIT_OK, condicionIVA: 1,
        condicionesVenta: ['Contado', 'Transferencia Bancaria'], nombreCliente: 'Juan',
    });
    assert.deepStrictEqual(f.grupo.facturas[0].lineasDetalle, [
        { descripcion: 'Honorarios', unidadMedida: 'unidades', cantidad: 2, precioUnitario: 1500.5, alicuotaIVA: 4 },
        { descripcion: 'Viáticos', unidadMedida: 'unidades', cantidad: 1, precioUnitario: 300, alicuotaIVA: 5 },
    ]);
});

test('sin documento = consumidor final; los C no llevan alícuota', () => {
    const r = leerExcelFacturas(libro([factura({ comprobante: 'Factura C' })], [[1, 'Venta', 1, 'unidades', 100]], { sinAlicuota: true }),
        { tipoEmisor: 'C' });
    assert.deepStrictEqual(r.errores, []);
    const dc = r.facturas[0].grupo.datosComunes;
    assert.strictEqual(dc.tipoComprobante, '2');
    assert.strictEqual(dc.receptor.numeroDocumento, '');
    assert.deepStrictEqual(dc.receptor.condicionesVenta, ['Cuenta Corriente']);
    assert.strictEqual(r.facturas[0].receptor, 'Consumidor final');
    assert.strictEqual(r.facturas[0].grupo.facturas[0].lineasDetalle[0].alicuotaIVA, undefined);
});

test('obligatorias vacías dan error, no se completan solas', () => {
    const r = leerExcelFacturas(libro(
        [factura({ fecha: '', comprobante: '', actividad: '', condicionIva: '', venta: {} })],
        [[1, 'Algo', '', '', 10, '']]
    ), { tipoEmisor: 'B' });
    assert.deepStrictEqual(r.errores, [
        'Facturas, fila 2: falta la fecha.',
        'Facturas, fila 2: falta el comprobante.',
        'Facturas, fila 2: falta la actividad (Servicio o Producto).',
        'Facturas, fila 2: falta la condición IVA.',
        'Facturas, fila 2: marcá con x al menos una condición de venta (Contado, Cta. Cte., Cheque, Transf., Otra, Otro electr.).',
        'Líneas, fila 2: falta la cantidad.',
        'Líneas, fila 2: falta la unidad.',
        'Líneas, fila 2: falta la alícuota IVA.',
    ]);
});

test('Desde / Hasta / Vto. pago: obligatorias en servicios, no en productos', () => {
    const lineas = [[1, 'Algo', 1, 'unidades', 10, '21%'], [2, 'Algo', 1, 'unidades', 10, '21%']];
    const r = leerExcelFacturas(libro([
        factura({ desde: '', hasta: '', vtoPago: '' }),
        factura({ numero: 2, actividad: 'Producto', desde: '', hasta: '', vtoPago: '' }),
    ], lineas), { tipoEmisor: 'B' });
    assert.deepStrictEqual(r.errores, [
        'Facturas, fila 2: falta "Desde" (los servicios lo piden).',
        'Facturas, fila 2: falta "Hasta" (los servicios lo piden).',
        'Facturas, fila 2: falta "Vto. pago" (los servicios lo piden).',
    ]);
    assert.strictEqual(r.facturas[0].grupo.datosComunes.fechaDesde, '15/10/2026');   // producto: la de la factura
});

test('DNI por largo; fechas y alícuotas como las guarda Excel', () => {
    const r = leerExcelFacturas(libro(
        [factura({ fecha: new Date(Date.UTC(2026, 9, 5)), actividad: 'Producto', documento: '30123456' })],
        [[1, 'Cosa', 1, 'Kilogramos', 50, 0.21]]
    ), { tipoEmisor: 'B' });
    assert.deepStrictEqual(r.errores, []);
    const dc = r.facturas[0].grupo.datosComunes;
    assert.strictEqual(dc.fechaComprobante, '05/10/2026');
    assert.strictEqual(dc.receptor.tipoDocumento, 96);
    assert.strictEqual(r.facturas[0].grupo.facturas[0].lineasDetalle[0].unidadMedida, 'kilogramos');
    assert.strictEqual(r.facturas[0].grupo.facturas[0].lineasDetalle[0].alicuotaIVA, 5);
});

test('cada error dice hoja y fila', () => {
    const r = leerExcelFacturas(libro(
        [
            factura({ fecha: '31/02/2026', comprobante: 'Factura Z', actividad: 'Otra', documento: CUIT_MALO, venta: { 'Contado': 'si' } }),
            factura({ numero: 2, comprobante: 'Factura A' }),
            factura({ numero: 2 }),
            factura({ numero: 3, condicionIva: 'Responsable Monotributo' }),
            factura({ numero: 4 }),
        ],
        [[1, '', 0, 'bolsas', 'abc', '99%'], [9, 'Huérfana', 1, 'unidades', 10, '21%']]
    ), { tipoEmisor: 'B' });
    const e = r.errores.join('\n');
    assert.match(e, /Facturas, fila 2: la fecha "31\/02\/2026" no se entiende/);
    assert.match(e, /Facturas, fila 2: el comprobante "Factura Z" no se puede emitir/);
    assert.match(e, /Facturas, fila 2: la actividad "Otra"/);
    assert.match(e, /Facturas, fila 2: el CUIT 20123456789 no es válido/);
    assert.match(e, /Facturas, fila 2: en "Contado" va una x o nada \(dice "si"\)/);
    assert.match(e, /Facturas, fila 3: Factura A necesita el CUIT del receptor/);
    assert.match(e, /Facturas, fila 3: Factura A no se puede hacer a un Consumidor Final/);
    assert.match(e, /Facturas, fila 4: el N° 2 está repetido \(también en la fila 3\)/);
    assert.match(e, /Facturas, fila 5: sin N° de doc\. el receptor tiene que ser Consumidor Final/);
    assert.match(e, /Líneas, fila 2: falta la descripción/);
    assert.match(e, /Líneas, fila 2: la cantidad "0"/);
    assert.match(e, /Líneas, fila 2: la unidad "bolsas" no existe/);
    assert.match(e, /Líneas, fila 2: el precio "abc"/);
    assert.match(e, /Líneas, fila 2: la alícuota "99%" no existe/);
    assert.match(e, /Líneas, fila 3: la factura N° 9 no está en la hoja "Facturas"/);
    assert.match(e, /Factura N° 4 \(fila 6\): no tiene líneas/);
});

test('lo que AFIP rechaza: B a RI/Monotributo y recibos', () => {
    const r = leerExcelFacturas(libro(
        [
            factura({ documento: CUIT_OK, condicionIva: 'Responsable Monotributo' }),
            factura({ numero: 2, documento: CUIT_OK, condicionIva: 'IVA Responsable Inscripto' }),
            factura({ numero: 3, comprobante: 'Recibo B' }),
            factura({ numero: 4, comprobante: 'Factura A', documento: CUIT_OK, condicionIva: 'Responsable Monotributo' }),
        ],
        [1, 2, 3, 4].map(n => [n, 'Algo', 1, 'unidades', 10, '21%'])
    ), { tipoEmisor: 'B' });
    const e = r.errores.join('\n');
    assert.match(e, /Facturas, fila 2: Factura B no se puede hacer a "Responsable Monotributo"/);
    assert.match(e, /Facturas, fila 3: Factura B no se puede hacer a "IVA Responsable Inscripto"/);
    assert.match(e, /Facturas, fila 4: el comprobante "Recibo B" no se puede emitir/);
    assert.strictEqual(r.errores.length, 3);   // la A al monotributista está bien
});

test('emisor sin tipo, hojas o columnas que faltan', () => {
    assert.match(leerExcelFacturas(libro([], []), { tipoEmisor: null }).errores[0], /no tiene tipo de contribuyente/);
    const sinLineas = new ExcelJS.Workbook();
    sinLineas.addWorksheet('Facturas').addRow(TITULOS_FACTURAS);
    assert.match(leerExcelFacturas(sinLineas, { tipoEmisor: 'C' }).errores.join(), /Falta la hoja "Líneas"/);
    const sinColumna = new ExcelJS.Workbook();
    sinColumna.addWorksheet('Facturas').addRow(TITULOS_FACTURAS.filter(t => t !== 'N° doc.' && t !== 'Cheque'));
    sinColumna.addWorksheet('Lineas').addRow(['N° factura', 'Descripcion', 'Cantidad', 'Unidad', 'Precio unitario']);   // sin acentos: igual la encuentra
    assert.deepStrictEqual(leerExcelFacturas(sinColumna, { tipoEmisor: 'C' }).errores, ['Hoja "Facturas": falta la columna "N° doc.", "Cheque".']);
});

test('el modelo sin tocar no factura: al ejemplo le faltan descripción y precio', async () => {
    for (const tipo of ['B', 'C']) {
        const l = new ExcelJS.Workbook();
        await l.xlsx.load(await generarModeloExcel(tipo, new Date(2026, 11, 7)));
        assert.deepStrictEqual(leerExcelFacturas(l, { tipoEmisor: tipo }).errores,
            ['Líneas, fila 2: falta la descripción.', 'Líneas, fila 2: falta el precio unitario.']);
    }
});

test('el ejemplo del modelo, con descripción y precio, se lee con sus valores escritos', async () => {
    for (const tipo of ['B', 'C']) {
        const l = new ExcelJS.Workbook();
        await l.xlsx.load(await generarModeloExcel(tipo, new Date(2026, 11, 7)));
        const hoja = l.getWorksheet('Líneas');
        hoja.getCell('B2').value = 'Honorarios';
        hoja.getCell('E2').value = 1000;
        const r = leerExcelFacturas(l, { tipoEmisor: tipo });
        assert.deepStrictEqual(r.errores, []);
        assert.strictEqual(r.facturas[0].fila, 6);   // arriba van la referencia de colores, el grupo y los títulos
        const { datosComunes, facturas } = r.facturas[0].grupo;
        assert.strictEqual(datosComunes.fechaComprobante, '07/12/2026');
        assert.strictEqual(datosComunes.fechaVtoPago, '07/12/2026');
        assert.strictEqual(r.facturas[0].comprobante, tipo === 'B' ? 'Factura B' : 'Factura C');
        assert.strictEqual(datosComunes.tipoActividad, 'Servicio');
        assert.strictEqual(datosComunes.receptor.condicionIVA, 5);
        assert.deepStrictEqual(datosComunes.receptor.condicionesVenta, ['Cuenta Corriente']);
        const linea = { descripcion: 'Honorarios', unidadMedida: 'unidades', cantidad: 1, precioUnitario: 1000 };
        if (tipo === 'B') linea.alicuotaIVA = 5;
        assert.deepStrictEqual(facturas[0].lineasDetalle, [linea]);
    }
});

test('una factura puede mezclar alícuotas, también Exento y No gravado', () => {
    const r = leerExcelFacturas(libro([factura()], [
        [1, 'Pan', 1, 'unidades', 100, '10,5%'],
        [1, 'Gaseosa', 1, 'unidades', 100, '21%'],
        [1, 'Libro', 1, 'unidades', 100, 'Exento'],
        [1, 'Seguro', 1, 'unidades', 100, 'no gravado'],
    ]), { tipoEmisor: 'B' });
    assert.deepStrictEqual(r.errores, []);
    assert.deepStrictEqual(r.facturas[0].grupo.facturas[0].lineasDetalle.map(l => l.alicuotaIVA), [4, 5, 2, 1]);
});

test('fechaDe y numeroDe', () => {
    assert.strictEqual(fechaDe('2026-10-05'), '05/10/2026');
    assert.strictEqual(fechaDe('5/1/2026'), '05/01/2026');
    assert.strictEqual(fechaDe(46300), '05/10/2026');       // serial de Excel
    assert.strictEqual(fechaDe('hoy'), null);
    assert.strictEqual(numeroDe('$ 150.000,50'), 150000.5);
    assert.strictEqual(numeroDe('1500.5'), 1500.5);
    assert.strictEqual(numeroDe(''), '');
});
