// Tests de las consultas de Retenciones ATM (qué se pide y en qué orden se recorre).
// Correr: node --test src/backend/atm/retenciones/tiposRetencion.test.js

const test = require('node:test');
const assert = require('node:assert');
const { normalizarConsultas, armarRecorrido, periodosDe, describirPeriodos, consultaHecha } = require('./tiposRetencion.js');

test('descarta tipos desconocidos, periodos mal escritos y repetidos', () => {
    const consultas = normalizarConsultas([
        { tipo: 'sircreb', periodo: '2026-01' },
        { tipo: 'sircreb', periodo: '2026-01' },
        { tipo: 'inventado', periodo: '2026-01' },
        { tipo: 'sirtac', periodo: '01/2026' },
        null
    ]);
    assert.deepStrictEqual(normalizarConsultas(undefined), []);
    assert.deepStrictEqual(consultas, [{ tipo: 'sircreb', periodo: '2026-01' }]);
});

test('el recorrido va en el orden del menú, con los periodos ordenados', () => {
    const recorrido = armarRecorrido([
        { tipo: 'sircupa', periodo: '2026-03' },
        { tipo: 'sirtac', periodo: '2026-02' },
        { tipo: 'sircupa', periodo: '2026-01' }
    ]);
    assert.deepStrictEqual(recorrido.map(p => [p.tipo.id, p.periodos]), [
        ['sirtac', ['2026-02']],
        ['sircupa', ['2026-01', '2026-03']]
    ]);
});

test('periodos y su descripción', () => {
    const consultas = [{ tipo: 'sircreb', periodo: '2026-03' }, { tipo: 'sirtac', periodo: '2026-01' }, { tipo: 'sirtac', periodo: '2026-03' }];
    assert.deepStrictEqual(periodosDe(consultas), ['2026-01', '2026-03']);
    assert.strictEqual(describirPeriodos(['2026-01']), '2026-01');
    assert.strictEqual(describirPeriodos(['2026-01', '2026-03']), '2026-01 a 2026-03 (2 periodos)');
});

test('qué cuenta como hecha y qué queda pendiente', () => {
    assert.strictEqual(consultaHecha({ success: true, registros: 3, files: ['a', 'b'] }), true);
    assert.strictEqual(consultaHecha({ success: true, registros: 0, files: [] }), true);
    assert.strictEqual(consultaHecha({ success: false, registros: 3, files: ['a'] }), false);
    assert.strictEqual(consultaHecha({ success: true, registros: 3, files: [] }), false);
    assert.strictEqual(consultaHecha({ success: true, registros: 3, files: ['a', 'b'], periodoArchivoInesperado: '2026-02' }), false);
    assert.strictEqual(consultaHecha({ success: false, error: true }), false);
    assert.strictEqual(consultaHecha(null), false);
});
