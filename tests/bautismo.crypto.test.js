import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BautismoCrypto } from '../src/modules/cursillos/bautismo/bautismo.crypto.js';

const configuracion = () => ({
    claveCifrado: randomBytes(32).toString('hex'),
    claveHmac: randomBytes(32).toString('hex'), versionClave: 'test-v1'
});

test('AES-GCM recupera texto y genera sobres diferentes para el mismo valor', () => {
    const crypto = new BautismoCrypto(configuracion());
    const texto = '00123456789';
    const contexto = 'bautismo:parroquia:1:nuip';
    const primero = crypto.cifrar(texto, contexto);
    const segundo = crypto.cifrar(texto, contexto);
    assert.notDeepEqual(primero, segundo);
    assert.equal(crypto.descifrar(primero, contexto, crypto.versionClave), texto);
    assert.equal(crypto.descifrar(crypto.cifrar('José', contexto), contexto, crypto.versionClave), 'José');
});

test('AES-GCM rechaza manipulación, otro contexto, otra clave y versión no disponible', () => {
    const config = configuracion();
    const crypto = new BautismoCrypto(config);
    const contexto = 'bautismo:parroquia:1:nuip';
    const sobre = crypto.cifrar('00123456789', contexto);
    for (const indice of [1, 13, sobre.length - 1]) {
        const alterado = Buffer.from(sobre);
        alterado[indice] ^= 1;
        assert.throws(() => crypto.descifrar(alterado, contexto, crypto.versionClave), /autenticar/);
    }
    assert.throws(() => crypto.descifrar(sobre, 'bautismo:parroquia:2:nuip', crypto.versionClave), /autenticar/);
    const otro = new BautismoCrypto({ ...config, claveCifrado: randomBytes(32).toString('hex') });
    assert.throws(() => otro.descifrar(sobre, contexto, crypto.versionClave), /autenticar/);
    assert.throws(() => crypto.descifrar(sobre, contexto, 'otra'), /Versión/);
    for (const invalido of [null, 'texto', Buffer.alloc(2), Buffer.alloc(40)]) {
        assert.throws(() => crypto.descifrar(invalido, contexto, crypto.versionClave), /Formato/);
    }
});

test('HMAC es estable, conserva ceros y se separa por contexto', () => {
    const crypto = new BautismoCrypto(configuracion());
    const huella = crypto.huellaNuip('00123456789', 'parroquia:1');
    assert.equal(huella.length, 32);
    assert.deepEqual(huella, crypto.huellaNuip('00123456789', 'parroquia:1'));
    assert.notDeepEqual(huella, crypto.huellaNuip('00123456789', 'parroquia:2'));
    assert.notDeepEqual(huella, crypto.huellaNuip('00123456788', 'parroquia:1'));
    assert.throws(() => crypto.huellaNuip(1234567890, 'parroquia:1'), /NUIP/);
});

test('configuración inválida falla sin revelar las claves ni permitir claves compartidas', () => {
    const config = configuracion();
    for (const cambio of [{ claveCifrado: '' }, { claveHmac: 'no-es-hex' },
        { versionClave: '' }, { claveHmac: config.claveCifrado }]) {
        assert.throws(() => new BautismoCrypto({ ...config, ...cambio }), error =>
            !error.message.includes(config.claveCifrado) && !error.message.includes(config.claveHmac));
    }
    const crypto = new BautismoCrypto(config);
    assert.throws(() => crypto.cifrar('', 'campo'), /obligatorio/);
    assert.throws(() => crypto.cifrar('dato', ''), /obligatorio/);
    assert.equal(JSON.stringify(crypto), '{}');
});
