// Tests del contribuyenteRepo (Tareas 3 y 5). Correr: npm test
// Prueban la lógica con un store EN MEMORIA (el binding al users.json es Tarea 6).

const test = require('node:test');
const assert = require('node:assert');
const { crearContribuyenteRepo, normalizarContribuyente } = require('./contribuyenteRepo.js');

// Store en memoria que imita el contrato cargar()/guardar(arr).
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
            claveAFIP: 'martaAFIP', estado_afip: 'validado',
            claveATM: 'martaATM', estado_atm: 'validado',
            representanteAfipCuit: null,
            puntosDeVenta: [{ numero: '00001' }]
        },
        {
            id: 2, cuit: '30222222229', tipo: 'juridica', razonSocial: 'EL ROBLE SAS',
            claveAFIP: null, estado_afip: 'no_aplica',
            claveATM: 'robleATM', estado_atm: 'validado',
            representanteAfipCuit: '27111111117',
            puntosDeVenta: [{ numero: '00001' }]
        }
    ];
}

// ── normalizador ─────────────────────────────────────────────────────────────
test('normalizarContribuyente: cuit a string, descarta campos desconocidos, defaults', () => {
    const n = normalizarContribuyente({
        cuit: 30222222229, razonSocial: ' EL ROBLE ', campoBasura: 'x', estado_afip: 'cualquiera'
    });
    assert.strictEqual(n.cuit, '30222222229');           // string
    assert.strictEqual(n.razonSocial, 'EL ROBLE');        // trim
    assert.strictEqual('campoBasura' in n, false);       // lista blanca: se descarta
    assert.strictEqual(n.estado_afip, 'no_aplica');      // estado inválido → default
    assert.strictEqual(n.tipo, 'juridica');              // sin nombre/apellido → jurídica
});

test('normalizador es idempotente', () => {
    const a = normalizarContribuyente(datosBase()[1]);
    const b = normalizarContribuyente(a);
    assert.deepStrictEqual(a, b);
});

// ── listar ───────────────────────────────────────────────────────────────────
test('listar(atm): El Roble puede operar (clave propia validada)', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const items = await repo.listar({ servicio: 'atm' });
    const roble = items.find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.puedeOperar, true);
    assert.strictEqual(roble.esRepresentado, true);       // entra a AFIP por Marta
    assert.strictEqual(roble.nombreMostrado, 'EL ROBLE SAS');
});

test('listar(facturacion): El Roble opera vía representante validado + tiene PDV', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const items = await repo.listar({ servicio: 'facturacion' });
    assert.strictEqual(items.find(i => i.cuit === '30222222229').puedeOperar, true);
});

test('listar(facturacion): si el representante NO está validado, El Roble no puede', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'pendiente';                  // Marta sin validar
    const repo = crearContribuyenteRepo(storeMemoria(datos));
    const roble = (await repo.listar({ servicio: 'facturacion' })).find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.puedeOperar, false);
    assert.match(roble.motivoNoOpera, /representante sin validar/);
});

test('listar(facturacion): sin PDV → no puede facturar', async () => {
    const datos = datosBase();
    datos[1].puntosDeVenta = [];
    const repo = crearContribuyenteRepo(storeMemoria(datos));
    const roble = (await repo.listar({ servicio: 'facturacion' })).find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.puedeOperar, false);
    assert.match(roble.motivoNoOpera, /puntos de venta/);
});

test('listar NUNCA devuelve claves', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const items = await repo.listar({ servicio: 'afip' });
    for (const it of items) {
        assert.strictEqual('claveAFIP' in it, false);
        assert.strictEqual('claveATM' in it, false);
    }
});

// ── resolverAcceso cableado ──────────────────────────────────────────────────
test('resolverAcceso del repo trae al representante real', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const afip = await repo.resolverAcceso('30222222229', 'afip');
    assert.strictEqual(afip.loginCuit, '27111111117');
    assert.strictEqual(afip.loginClave, 'martaAFIP');
    assert.strictEqual(afip.objetivoCuit, '30222222229');
    assert.strictEqual(afip.requiereElegirEmpresa, true);
});

// ── CRUD ─────────────────────────────────────────────────────────────────────
test('crear rechaza CUIT duplicado e inválido', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    await assert.rejects(() => repo.crear({ cuit: '27111111117', razonSocial: 'X' }), { code: 'CUIT_DUPLICADO' });
    await assert.rejects(() => repo.crear({ cuit: '123', razonSocial: 'X' }), { code: 'CUIT_INVALIDO' });
});

test('actualizar: cambiar claveAFIP resetea estado_afip a pendiente', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const upd = await repo.actualizar('27111111117', { claveAFIP: 'nueva' });
    assert.strictEqual(upd.estado_afip, 'pendiente');
});

test('borrar bloquea si representa a otros y reporta dependientes', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const r = await repo.borrar('27111111117');          // Marta representa a El Roble
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(r.dependientes, ['30222222229']);
});

test('borrar funciona si no representa a nadie', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    const r = await repo.borrar('30222222229');          // El Roble no representa a nadie
    assert.strictEqual(r.ok, true);
    assert.strictEqual(await repo.getByCuit('30222222229'), null);
});

// ── actualizar clave desde afuera de Clientes (lanzador) ─────────────────────
test('actualizarClave(afip) de un representado guarda en el REPRESENTANTE, no en él', async () => {
    const store = storeMemoria(datosBase());
    const repo = crearContribuyenteRepo(store);
    const info = await repo.actualizarClave('30222222229', 'afip', 'nuevaMarta');
    assert.strictEqual(info.esRepresentante, true);
    assert.strictEqual(info.titular.cuit, '27111111117');
    const [marta, roble] = store.dump();
    assert.strictEqual(marta.claveAFIP, 'nuevaMarta');
    assert.strictEqual(marta.estado_afip, 'pendiente');   // hasta que un login la confirme
    assert.strictEqual(roble.claveAFIP, null);              // invariante intacto
});

test('actualizarClave(atm) siempre es la propia', async () => {
    const store = storeMemoria(datosBase());
    const repo = crearContribuyenteRepo(store);
    const info = await repo.actualizarClave('30222222229', 'atm', 'nuevaRoble');
    assert.strictEqual(info.esRepresentante, false);
    assert.strictEqual(store.dump()[1].claveATM, 'nuevaRoble');
    assert.strictEqual(store.dump()[1].estado_atm, 'pendiente');
});

test('actualizarClave rechaza clave vacía', async () => {
    const repo = crearContribuyenteRepo(storeMemoria(datosBase()));
    await assert.rejects(repo.actualizarClave('27111111117', 'afip', '  '), { code: 'CLAVE_VACIA' });
});

test('listar(atm): clave sin validar → no opera pero tieneAcceso; invalida → motivo "incorrecta"', async () => {
    const datos = datosBase();
    datos[0].estado_atm = 'pendiente';
    datos[1].estado_atm = 'invalido';
    const items = await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'atm' });
    const [marta, roble] = items;
    assert.strictEqual(marta.puedeOperar, false);
    assert.strictEqual(marta.tieneAcceso, true);
    assert.match(roble.motivoNoOpera, /incorrecta/);
});

test('registrarVerificacion marca el estado del titular', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'pendiente';
    const store = storeMemoria(datos);
    const repo = crearContribuyenteRepo(store);
    await repo.registrarVerificacion('27111111117', 'afip', 'validado');
    assert.strictEqual(store.dump()[0].estado_afip, 'validado');
    assert.strictEqual(store.dump()[0].claveAFIP, 'martaAFIP');  // no toca la clave
});

test('listar(facturacion): clave sin validar + sin PDV → no se deja elegir (tieneAcceso false)', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'pendiente';
    datos[1].puntosDeVenta = [];
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'facturacion' }))
        .find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.tieneAcceso, false);
    assert.strictEqual(roble.problemaClave, true);
});

test('listar(facturacion): clave OK pero sin PDV → no es problema de clave', async () => {
    const datos = datosBase();
    datos[1].puntosDeVenta = [];
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'facturacion' }))
        .find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.problemaClave, false);
    assert.strictEqual(roble.sinPuntosDeVenta, true);   // → botón "Traer PDV"
});

test('listar(facturacion): sin PDV y nunca analizado → "sin traer", pdvRevisado false', async () => {
    const datos = datosBase();
    datos[1].puntosDeVenta = [];
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'facturacion' }))
        .find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.motivoNoOpera, 'puntos de venta sin traer');
    assert.strictEqual(roble.pdvRevisado, false);
});

test('listar(facturacion): analizado con 0 PDV → "AFIP no le tiene" con la fecha', async () => {
    const datos = datosBase();
    datos[1].puntosDeVenta = [];
    datos[1].puntosDeVentaActualizados = '2026-10-05T15:00:00.000Z';
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'facturacion' }))
        .find(i => i.cuit === '30222222229');
    assert.match(roble.motivoNoOpera, /^AFIP no le tiene puntos de venta \(revisado \d{2}\/\d{2}\/2026\)$/);
    assert.strictEqual(roble.pdvRevisado, true);
    assert.strictEqual(roble.sinPuntosDeVenta, true);   // el botón sigue (puede dar de alta uno después)
});

test('listar(facturacion): clave sin validar + sin PDV → el problema es la clave, no los PDV', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'pendiente';
    datos[1].puntosDeVenta = [];
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'facturacion' }))
        .find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.sinPuntosDeVenta, false);
});

test('listar(afip): sin PDV no importa fuera de facturación', async () => {
    const datos = datosBase();
    datos[1].puntosDeVenta = [];
    const roble = (await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'afip' }))
        .find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.sinPuntosDeVenta, false);
});

test('listar(afip): representante con clave incorrecta → el representado tiene claveIncorrecta', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'invalido';
    const items = await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'afip' });
    const roble = items.find(i => i.cuit === '30222222229');
    assert.strictEqual(roble.claveIncorrecta, true);
    assert.match(roble.motivoNoOpera, /representante incorrecta/);
});

test('listar(afip): clave pendiente → no es incorrecta', async () => {
    const datos = datosBase();
    datos[0].estado_afip = 'pendiente';
    const items = await crearContribuyenteRepo(storeMemoria(datos)).listar({ servicio: 'afip' });
    assert.strictEqual(items[0].claveIncorrecta, false);
});
