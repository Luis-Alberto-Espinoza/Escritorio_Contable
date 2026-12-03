const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { elegirCarpetaDatos, NOMBRE_CARPETA } = require('./rutasDatos.js');

const USERDATA = path.join('/C', 'AppData', 'EscritorioContable');
const PROGRAMA = path.join('/C', 'Programas', 'EscritorioContable 4.0.9');
const ARRIBA = path.join('/C', 'Programas');
const siempre = () => true;

test('1. la carpeta elegida a mano gana', () => {
    const r = elegirCarpetaDatos({ override: '/X', dirExe: PROGRAMA, userData: USERDATA, escribible: siempre });
    assert.strictEqual(r, '/X');
});

test('2. sin elegida: un nivel más arriba del exe', () => {
    const r = elegirCarpetaDatos({ override: null, dirExe: PROGRAMA, userData: USERDATA, escribible: siempre });
    assert.strictEqual(r, path.join(ARRIBA, NOMBRE_CARPETA));
});

test('2. exe en la raíz del disco: al mismo nivel', () => {
    const raiz = path.parse(process.cwd()).root;
    const r = elegirCarpetaDatos({ override: null, dirExe: raiz, userData: USERDATA, escribible: siempre });
    assert.strictEqual(r, path.join(raiz, NOMBRE_CARPETA));
});

test('3. arriba no se puede escribir: AppData', () => {
    const r = elegirCarpetaDatos({ override: null, dirExe: PROGRAMA, userData: USERDATA, escribible: (d) => d !== ARRIBA });
    assert.strictEqual(r, path.join(USERDATA, NOMBRE_CARPETA));
});

test('3. desarrollo o Linux (sin exe de Windows): AppData', () => {
    const r = elegirCarpetaDatos({ override: null, dirExe: null, userData: USERDATA, escribible: siempre });
    assert.strictEqual(r, path.join(USERDATA, NOMBRE_CARPETA));
});

test('elegida pero sin permiso: se ignora y sigue la regla 2', () => {
    const r = elegirCarpetaDatos({ override: '/X', dirExe: PROGRAMA, userData: USERDATA, escribible: (d) => d !== '/X' });
    assert.strictEqual(r, path.join(ARRIBA, NOMBRE_CARPETA));
});
