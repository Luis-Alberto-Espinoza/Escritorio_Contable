// Tests del resolver (Tarea 4). Correr: node --test src/backend/cliente/resolverAcceso.test.js
// Cubre los casos El Roble / Marta del contrato (contrato_contribuyente_repo.md §2).

const test = require('node:test');
const assert = require('node:assert');
const { resolverAcceso, resolverAccesoCore, nombreDe } = require('./resolverAcceso.js');

// ── Datos de prueba (modelo plano) ─────────────────────────────────────────
const marta = {
    cuit: '27111111117', tipo: 'fisica', razonSocial: 'GOMEZ MARTA',
    nombre: 'Marta', apellido: 'Gomez',
    claveAFIP: 'martaAFIP', claveATM: 'martaATM',
    representanteAfipCuit: null
};
const elRoble = {
    cuit: '30222222229', tipo: 'juridica', razonSocial: 'EL ROBLE SAS',
    nombre: null, apellido: null,
    claveAFIP: null, claveATM: 'robleATM',
    representanteAfipCuit: '27111111117'
};

// Buscador fake que el repo inyectará de verdad en Tarea 3.
const universo = new Map([[marta.cuit, marta], [elRoble.cuit, elRoble]]);
const buscarPorCuit = (cuit) => universo.get(String(cuit)) || null;

// ── nombreDe ───────────────────────────────────────────────────────────────
test('nombreDe prefiere razón social (nombre canónico de AFIP)', () => {
    assert.strictEqual(nombreDe(marta), 'GOMEZ MARTA');   // razón social, no "Marta Gomez"
    assert.strictEqual(nombreDe(elRoble), 'EL ROBLE SAS');
    assert.strictEqual(nombreDe({ nombre: 'Juan', apellido: 'Perez' }), 'Juan Perez'); // sin razón social → nombre+apellido
    assert.strictEqual(nombreDe({ cuit: '20111' }), '20111'); // fallback al cuit
});

// ── Núcleo puro ──────────────────────────────────────────────────────────────
test('AFIP de El Roble → entra por Marta, objetivo El Roble, elige empresa', () => {
    const r = resolverAccesoCore(elRoble, 'afip', marta);
    assert.deepStrictEqual(r, {
        loginCuit: '27111111117', loginClave: 'martaAFIP',
        objetivoCuit: '30222222229', objetivoNombre: 'EL ROBLE SAS',
        requiereElegirEmpresa: true
    });
});

test('ATM de El Roble → entra directo, sin elegir empresa', () => {
    const r = resolverAccesoCore(elRoble, 'atm');
    assert.deepStrictEqual(r, {
        loginCuit: '30222222229', loginClave: 'robleATM',
        objetivoCuit: '30222222229', objetivoNombre: 'EL ROBLE SAS',
        requiereElegirEmpresa: false
    });
});

test('AFIP de Marta (opera por sí misma) → login == objetivo', () => {
    const r = resolverAccesoCore(marta, 'afip');
    assert.strictEqual(r.loginCuit, '27111111117');
    assert.strictEqual(r.objetivoCuit, '27111111117');
    assert.strictEqual(r.requiereElegirEmpresa, false);
});

test('El cruce: AFIP y ATM de El Roble tienen el MISMO objetivoCuit (misma carpeta)', () => {
    const afip = resolverAccesoCore(elRoble, 'afip', marta);
    const atm = resolverAccesoCore(elRoble, 'atm');
    assert.strictEqual(afip.objetivoCuit, atm.objetivoCuit);
});

// ── Bordes → null ────────────────────────────────────────────────────────────
test('AFIP sin representante encontrado (FK huérfana) → null', () => {
    assert.strictEqual(resolverAccesoCore(elRoble, 'afip', null), null);
});

test('AFIP sin clave propia ni representante → null', () => {
    const huerfano = { ...elRoble, representanteAfipCuit: null };
    assert.strictEqual(resolverAccesoCore(huerfano, 'afip'), null);
});

test('AFIP con representante sin clave AFIP → null', () => {
    const repSinClave = { ...marta, claveAFIP: null };
    assert.strictEqual(resolverAccesoCore(elRoble, 'afip', repSinClave), null);
});

test('ATM sin clave propia → null (ATM no tiene representación)', () => {
    const sinAtm = { ...elRoble, claveATM: null };
    assert.strictEqual(resolverAccesoCore(sinAtm, 'atm'), null);
});

test('objetivo null o canal desconocido → null', () => {
    assert.strictEqual(resolverAccesoCore(null, 'afip'), null);
    assert.strictEqual(resolverAccesoCore(elRoble, 'otro'), null);
});

// ── Orquestador async (con el buscador inyectado) ────────────────────────────
test('resolverAcceso async trae el representante solo cuando hace falta', async () => {
    const afip = await resolverAcceso('30222222229', 'afip', { buscarPorCuit });
    assert.strictEqual(afip.loginCuit, '27111111117'); // fue a buscar a Marta
    assert.strictEqual(afip.requiereElegirEmpresa, true);

    const atm = await resolverAcceso('30222222229', 'atm', { buscarPorCuit });
    assert.strictEqual(atm.loginCuit, '30222222229'); // no necesitó representante
});

test('resolverAcceso async con cuit inexistente → null', async () => {
    assert.strictEqual(await resolverAcceso('99999999999', 'afip', { buscarPorCuit }), null);
});
