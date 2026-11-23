// Tests de guardarDesdeLanzador (modo manual del lanzador). Correr: npm test

const test = require('node:test');
const assert = require('node:assert');
const { crearContribuyenteRepo } = require('./contribuyenteRepo.js');
const { estadoGuardado, guardarDesdeLanzador } = require('./guardarDesdeLanzador.js');

function storeMemoria(inicial) {
    let datos = inicial.map(x => ({ ...x }));
    return {
        cargar: () => datos.map(x => ({ ...x })),
        guardar: (arr) => { datos = arr.map(x => ({ ...x })); return true; },
        dump: () => datos
    };
}

function datosBase() {
    return [
        {
            id: 1, cuit: '27111111117', tipo: 'fisica', razonSocial: 'GOMEZ MARTA',
            nombre: 'Marta', apellido: 'Gomez',
            claveAFIP: 'vieja', estado_afip: 'invalido',
            claveATM: null, estado_atm: 'no_aplica',
            representanteAfipCuit: null
        },
        {
            id: 2, cuit: '30222222229', tipo: 'juridica', razonSocial: 'EL ROBLE SAS',
            claveAFIP: null, estado_afip: 'no_aplica',
            claveATM: 'robleATM', estado_atm: 'validado',
            representanteAfipCuit: '27111111117'
        }
    ];
}

test('estadoGuardado: CUIT nuevo → no existe', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    assert.deepStrictEqual(await estadoGuardado(repo, '20111111112', 'afip'), { existe: false });
});

test('estadoGuardado: representado en AFIP lo marca, en ATM no', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    assert.strictEqual((await estadoGuardado(repo, '30222222229', 'afip')).esRepresentado, true);
    assert.strictEqual((await estadoGuardado(repo, '30222222229', 'atm')).esRepresentado, false);
});

test('CUIT nuevo: crea con razón social y la clave validada', async () => {
    const store = storeMemoria(datosBase());
    const repo = crearContribuyenteRepo(store);
    const r = await guardarDesdeLanzador(repo, { cuit: '20111111112', canal: 'atm', clave: 'k', nombre: 'PEREZ JUAN' });
    assert.strictEqual(r.accion, 'creado');
    const nuevo = store.dump().find(c => c.cuit === '20111111112');
    assert.strictEqual(nuevo.razonSocial, 'PEREZ JUAN');
    assert.strictEqual(nuevo.claveATM, 'k');
    assert.strictEqual(nuevo.estado_atm, 'validado');
    assert.strictEqual(nuevo.claveAFIP, null);
});

test('CUIT nuevo sin nombre → NOMBRE_VACIO', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    await assert.rejects(guardarDesdeLanzador(repo, { cuit: '20111111112', canal: 'afip', clave: 'k', nombre: ' ' }),
        { code: 'NOMBRE_VACIO' });
});

test('CUIT existente: actualiza la clave y queda validada (no pendiente)', async () => {
    const store = storeMemoria(datosBase());
    const repo = crearContribuyenteRepo(store);
    const r = await guardarDesdeLanzador(repo, { cuit: '27111111117', canal: 'afip', clave: 'nueva' });
    assert.strictEqual(r.accion, 'actualizado');
    const marta = store.dump()[0];
    assert.strictEqual(marta.claveAFIP, 'nueva');
    assert.strictEqual(marta.estado_afip, 'validado');
});

test('representado en AFIP: no guarda nada (ni en él ni en el representante)', async () => {
    const store = storeMemoria(datosBase());
    const repo = crearContribuyenteRepo(store);
    await assert.rejects(guardarDesdeLanzador(repo, { cuit: '30222222229', canal: 'afip', clave: 'x' }),
        { code: 'ES_REPRESENTADO' });
    const [marta, roble] = store.dump();
    assert.strictEqual(marta.claveAFIP, 'vieja');
    assert.strictEqual(roble.claveAFIP, null);
});
