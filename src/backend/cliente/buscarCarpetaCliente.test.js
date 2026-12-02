// Tests de buscarCarpetaCliente. Correr: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buscarCarpetaCliente } = require('./buscarCarpetaCliente.js');

function descargasDePrueba() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'carpetaCliente-'));
}

function crear(base, ...partes) {
    const ruta = path.join(base, 'gestor_afip_atm', ...partes);
    fs.mkdirSync(ruta, { recursive: true });
    return ruta;
}

test('sin gestor_afip_atm → null y no crea nada', () => {
    const base = descargasDePrueba();
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'afip'), null);
    assert.strictEqual(fs.existsSync(path.join(base, 'gestor_afip_atm')), false);
});

test('encuentra archivos_afip por CUIT, sin importar el nombre', () => {
    const base = descargasDePrueba();
    const esperada = crear(base, '20111111112_Gomez_Marta', 'archivos_afip');
    assert.strictEqual(buscarCarpetaCliente(base, '20-11111111-2', 'afip'), esperada);
});

test('cliente con solo AFIP → ATM da null y no crea archivos_atm', () => {
    const base = descargasDePrueba();
    crear(base, '20111111112_Gomez', 'archivos_afip');
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'atm'), null);
    assert.strictEqual(fs.existsSync(path.join(base, 'gestor_afip_atm', '20111111112_Gomez', 'archivos_atm')), false);
});

test('no confunde un CUIT que empieza igual', () => {
    const base = descargasDePrueba();
    crear(base, '201111111129_Otro', 'archivos_afip');
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'afip'), null);
});

test('2 carpetas del mismo CUIT → la que tiene la subcarpeta; si las dos, la más reciente', () => {
    const base = descargasDePrueba();
    crear(base, '20111111112_Viejo');                       // sin archivos_afip
    const vieja = crear(base, '20111111112_Gomez', 'archivos_afip');
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'afip'), vieja);

    const nueva = crear(base, '20111111112_GOMEZ_MARTA', 'archivos_afip');
    const antes = new Date(Date.now() - 60000);
    fs.utimesSync(vieja, antes, antes);
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'afip'), nueva);
});

test('origen desconocido → null', () => {
    const base = descargasDePrueba();
    crear(base, '20111111112_Gomez', 'archivos_afip');
    assert.strictEqual(buscarCarpetaCliente(base, '20111111112', 'otro'), null);
});
