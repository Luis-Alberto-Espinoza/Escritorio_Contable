const { test } = require('node:test');
const assert = require('node:assert');
const { compararVersiones, mensajeError, yaEstaDescargada } = require('./actualizacion.js');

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

test('ya descargada: la última bajada es más nueva que esta y es la de GitHub', () => {
    const ultima = { version: '4.0.9' };
    assert.strictEqual(yaEstaDescargada({ ultima, actual: '4.0.8', enGithub: '4.0.9' }), true);
    // Sin GitHub (sin internet) igual se ofrece abrirla.
    assert.strictEqual(yaEstaDescargada({ ultima, actual: '4.0.8', enGithub: null }), true);
});

test('no ya descargada: salió otra más nueva, o la bajada no es más nueva que esta', () => {
    assert.strictEqual(yaEstaDescargada({ ultima: { version: '4.0.9' }, actual: '4.0.8', enGithub: '4.0.10' }), false);
    assert.strictEqual(yaEstaDescargada({ ultima: { version: '4.0.9' }, actual: '4.0.9', enGithub: '4.0.9' }), false);
    assert.strictEqual(yaEstaDescargada({ ultima: null, actual: '4.0.8', enGithub: '4.0.9' }), false);
});
