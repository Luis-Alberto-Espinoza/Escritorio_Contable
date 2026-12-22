const test = require('node:test');
const assert = require('node:assert');
const { armarModelo } = require('./cargaManual.js');

const act = (extra = {}) => ({ codigo: '620900', alicuota: 3, base: 88777.66, ...extra });

test('arma el mismo modelo que los parsers', () => {
    const m = armarModelo({ actividades: [act(), act({ codigo: '492190', alicuota: 1, base: 0 })], saldoAFavorAnterior: 1500.5 }, '202605');
    assert.equal(m.manual, true);
    assert.equal(m.periodo, '202605');
    assert.equal(m.safAnterior, 1500.5);
    assert.deepEqual(m.actividades.map(a => [a.codigo, a.alicuota, a.base]), [['620900', 0.03, 88777.66], ['492190', 0.01, 0]]);
});

test('sin saldo anterior queda en 0', () => {
    assert.equal(armarModelo({ actividades: [act()] }, '202605').safAnterior, 0);
});

test('rechaza datos incompletos o inválidos', () => {
    assert.throws(() => armarModelo(null, '202605'), /al menos una actividad/);
    assert.throws(() => armarModelo({ actividades: [] }, '202605'), /al menos una actividad/);
    assert.throws(() => armarModelo({ actividades: [act({ codigo: '' })] }, '202605'), /código/);
    assert.throws(() => armarModelo({ actividades: [act({ alicuota: null })] }, '202605'), /alícuota/);
    assert.throws(() => armarModelo({ actividades: [act({ base: null })] }, '202605'), /base/);
    assert.throws(() => armarModelo({ actividades: [act({ base: -1 })] }, '202605'), /base/);
    assert.throws(() => armarModelo({ actividades: [act()], saldoAFavorAnterior: NaN }, '202605'), /saldo/);
});

test('no deja repetir la misma actividad con la misma alícuota', () => {
    assert.throws(() => armarModelo({ actividades: [act(), act({ base: 5 })] }, '202605'), /repetido/);
    assert.doesNotThrow(() => armarModelo({ actividades: [act(), act({ alicuota: 1.5 })] }, '202605'));
});
