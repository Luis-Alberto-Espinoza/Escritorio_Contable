// facturaExcel/service/columnas.js
// Las dos hojas del Excel y sus columnas: las usan el modelo (para escribir los
// encabezados) y el lector (para encontrarlas por nombre, en cualquier orden).

const HOJA_FACTURAS = 'Facturas';
const HOJA_LINEAS = 'Líneas';

// requisito de cada columna (el modelo la pinta y el lector la exige):
//   'siempre'  obligatoria en toda fila: encabezado rojo.
//   'segun'    obligatoria según el caso (ver el lector): naranja.
//   'opcional' puede quedar vacía: encabezado violeta.
// Si alguien le agrega un asterisco al título, igual se encuentra: normalizarTitulo lo descarta.
const SIEMPRE = 'siempre';
const SEGUN = 'segun';
const OPCIONAL = 'opcional';

// Condición de venta: una columna por opción, se marca con "x" (se pueden marcar varias).
// venta = texto exacto que espera el motor (CONDICIONES_VENTA del catálogo).
const COLUMNAS_VENTA = [
    { clave: 'ventaContado', titulo: 'Contado', venta: 'Contado' },
    { clave: 'ventaCuentaCorriente', titulo: 'Cta. Cte.', venta: 'Cuenta Corriente' },
    { clave: 'ventaCheque', titulo: 'Cheque', venta: 'Cheque' },
    { clave: 'ventaTransferencia', titulo: 'Transf.', venta: 'Transferencia Bancaria' },
    { clave: 'ventaOtra', titulo: 'Otra', venta: 'Otra' },
    { clave: 'ventaElectronico', titulo: 'Otro electr.', venta: 'Otros medios de pago electrónico' },
].map(c => ({ ...c, ancho: 9, requisito: SIEMPRE }));

const COLUMNAS_FACTURAS = [
    { clave: 'numero', titulo: 'N°', ancho: 9, requisito: SIEMPRE },   // ancho justo para la referencia de colores
    { clave: 'fecha', titulo: 'Fecha', ancho: 11, requisito: SIEMPRE },
    { clave: 'comprobante', titulo: 'Comprobante', ancho: 14, requisito: SIEMPRE },
    { clave: 'actividad', titulo: 'Actividad', ancho: 10, requisito: SIEMPRE },
    { clave: 'desde', titulo: 'Desde', ancho: 11, requisito: SEGUN },
    { clave: 'hasta', titulo: 'Hasta', ancho: 11, requisito: SEGUN },
    { clave: 'vtoPago', titulo: 'Vto. pago', ancho: 11, requisito: SEGUN },
    { clave: 'documento', titulo: 'N° doc.', ancho: 13, requisito: SEGUN },
    { clave: 'condicionIva', titulo: 'Condición IVA', ancho: 18, requisito: SIEMPRE },
    ...COLUMNAS_VENTA,
    { clave: 'nombre', titulo: 'Nombre', ancho: 18, requisito: OPCIONAL },
];

const COLUMNAS_LINEAS = [
    { clave: 'factura', titulo: 'N° factura', ancho: 9, requisito: SIEMPRE },
    { clave: 'descripcion', titulo: 'Descripción', ancho: 34, requisito: SIEMPRE },
    { clave: 'cantidad', titulo: 'Cantidad', ancho: 9, requisito: SIEMPRE },
    { clave: 'unidad', titulo: 'Unidad', ancho: 12, requisito: SIEMPRE },
    { clave: 'precio', titulo: 'Precio unitario', ancho: 12, requisito: SIEMPRE },
    { clave: 'alicuota', titulo: 'Alícuota IVA', ancho: 9, requisito: SIEMPRE },   // solo emisor B
];

// Columnas de Líneas según el emisor: los C (monotributo) no llevan alícuota.
const columnasLineas = (tipoEmisor) => (tipoEmisor === 'B' ? COLUMNAS_LINEAS : COLUMNAS_LINEAS.filter(c => c.clave !== 'alicuota'));

// "N° doc." / "n doc" / "Nº DOC" → "ndoc": así un encabezado escrito a mano igual se reconoce.
function normalizarTitulo(texto) {
    return String(texto || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]/g, '');
}

module.exports = {
    HOJA_FACTURAS, HOJA_LINEAS, COLUMNAS_FACTURAS, COLUMNAS_LINEAS, COLUMNAS_VENTA, columnasLineas,
    SIEMPRE, SEGUN, OPCIONAL, normalizarTitulo,
};
