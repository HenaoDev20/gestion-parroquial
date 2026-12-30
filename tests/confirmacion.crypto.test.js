import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ConfirmacionCrypto } from '../src/modules/cursillos/confirmacion/confirmacion.crypto.js';
import { PrimeraComunionCrypto } from '../src/modules/cursillos/primera-comunion/primera-comunion.crypto.js';

const configuracion = () => ({ claveCifrado: randomBytes(32).toString('hex'),
    claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
const contexto = 'parroquia:1:inscripcion:9:numeroDocumento';

test('Confirmación recupera documentos y fecha sin perder ceros ni repetir sobres', () => {
    const crypto = new ConfirmacionCrypto(configuracion());
    for (const valor of ['0012345678', '2012-02-29', '00123456']) {
        const primero = crypto.cifrar(valor, contexto);
        const segundo = crypto.cifrar(valor, contexto);
        assert.notDeepEqual(primero, segundo);
        assert.equal(crypto.descifrar(primero, contexto, crypto.versionClave), valor);
    }
    assert.equal(JSON.stringify(crypto), '{}');
});

test('descifrado exige el contexto original, versión y clave y valida el sobre', () => {
    const config = configuracion(); const crypto = new ConfirmacionCrypto(config);
    const sobre = crypto.cifrar('0012345678', contexto);
    for (const cambio of [contexto.replace('parroquia:1', 'parroquia:2'),
        contexto.replace('inscripcion:9', 'inscripcion:8'), contexto.replace('numeroDocumento', 'PADRINO:cedula')]) {
        assert.throws(() => crypto.descifrar(sobre, cambio, config.versionClave));
    }
    const otro = new ConfirmacionCrypto({ ...config, claveCifrado: randomBytes(32).toString('hex') });
    assert.throws(() => otro.descifrar(sobre, contexto, config.versionClave));
    assert.throws(() => crypto.descifrar(sobre, contexto, 'OTRA'));
    const modificado = Buffer.from(sobre); modificado[modificado.length - 1] ^= 1;
    assert.throws(() => crypto.descifrar(modificado, contexto, config.versionClave));
    for (const invalido of [null, 'texto', Buffer.alloc(2), Buffer.alloc(40)]) {
        assert.throws(() => crypto.descifrar(invalido, contexto, config.versionClave));
    }
});

test('huella documental estable conserva ceros y se separa por parroquia y submódulo', () => {
    const config = configuracion(); const crypto = new ConfirmacionCrypto(config);
    const otroCursillo = new PrimeraComunionCrypto(config);
    const huella = crypto.huellaDocumento('0012345678', 'parroquia:1:documento');
    assert.equal(huella.length, 32);
    assert.deepEqual(huella, crypto.huellaDocumento('0012345678', 'parroquia:1:documento'));
    assert.notDeepEqual(huella, crypto.huellaDocumento('0012345678', 'parroquia:2:documento'));
    assert.notDeepEqual(huella, otroCursillo.huellaDocumento('0012345678', 'parroquia:1:documento'));
    assert.throws(() => otroCursillo.descifrar(crypto.cifrar('dato', contexto), contexto, config.versionClave));
    for (const invalido of ['123456', '12345678901', 'ABC123456', '001.2345', 12345678]) {
        assert.throws(() => crypto.huellaDocumento(invalido, contexto));
    }
});

test('configuración inválida y valores vacíos fallan sin exponer secretos', () => {
    const config = configuracion();
    for (const cambio of [{ claveCifrado: '' }, { claveHmac: 'incorrecta' },
        { claveHmac: config.claveCifrado }, { versionClave: '' }]) {
        assert.throws(() => new ConfirmacionCrypto({ ...config, ...cambio }), e =>
            !e.message.includes(config.claveCifrado) && !e.message.includes(config.claveHmac));
    }
    const crypto = new ConfirmacionCrypto(config);
    assert.throws(() => crypto.cifrar('dato', ''));
    assert.throws(() => crypto.cifrar('', contexto));
    assert.throws(() => crypto.huellaDocumento('0012345678', ''));
});
