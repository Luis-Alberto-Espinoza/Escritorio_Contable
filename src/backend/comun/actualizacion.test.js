const { test } = require('node:test');
const assert = require('node:assert');
const { compararVersiones, mensajeError } = require('./actualizacion.js');

test('compara número por número, no como texto', () => {
    assert.strictEqual(compararVersiones('4.0.10', '4.0.9'), 1); // como texto daría al revés
    assert.strictEqual(compararVersiones('4.0.7', '4.0.8'), -1);
    assert.strictEqual(compararVersiones('5.0.0', '4.9.9'), 1);
});

test('el tag de GitHub trae "v" adelante: no cambia nada', () => {
    assert.strictEqual(compararVersiones('v4.0.8', '4.0.8'), 0);
});

test('versiones de distinto largo: lo que falta cuenta como 0', () => {
    assert.strictEqual(compararVersiones('4.1', '4.1.0'), 0);
    assert.strictEqual(compararVersiones('4.1.1', '4.1'), 1);
});

test('errores técnicos → mensaje claro para el usuario', () => {
    assert.match(mensajeError(new Error('net::ERR_NETWORK_CHANGED')), /conexión a internet/);
    assert.match(mensajeError(new Error('net::ERR_INTERNET_DISCONNECTED')), /conexión a internet/);
    assert.match(mensajeError(new Error('GitHub respondió 404')), /No se encontró/);
    assert.match(mensajeError(Object.assign(new Error('x'), { code: 'ENOSPC' })), /espacio/);
    assert.match(mensajeError(Object.assign(new Error('x'), { code: 'EACCES' })), /Elegí otra/);
    assert.strictEqual(mensajeError(new Error('raro')), 'No se pudo descargar. Volvé a intentarlo.');
});
