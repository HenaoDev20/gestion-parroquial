import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MatrimonioCrypto } from '../src/modules/cursillos/matrimonio/matrimonio.crypto.js';
import { ConfirmacionCrypto } from '../src/modules/cursillos/confirmacion/confirmacion.crypto.js';

const configuracion = () => ({ claveCifrado: randomBytes(32).toString('hex'),
    claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
const contexto = 'parroquia:1:inscripcion:9:contrayente:1:cedula';

test('Matrimonio cifra y recupera cédulas conservando ceros y versión sin serializar claves', () => {
    const crypto = new MatrimonioCrypto(configuracion());
    for (const documento of ['001234', '0012345678']) {
        const sobre = crypto.cifrar(documento, contexto);
        assert.ok(Buffer.isBuffer(sobre));
        assert.equal(crypto.descifrar(sobre, contexto, crypto.versionClave), documento);
    }
    assert.equal(crypto.versionClave, 'TEST');
    assert.equal(JSON.stringify(crypto), '{}');
});

test('descifrado requiere el contexto de parroquia, inscripción, posición y submódulo original', () => {
    const config = configuracion(); const crypto = new MatrimonioCrypto(config);
    const sobre = crypto.cifrar('00123456', contexto);
    for (const cambio of [contexto.replace('parroquia:1', 'parroquia:2'),
        contexto.replace('inscripcion:9', 'inscripcion:8'), contexto.replace('contrayente:1', 'contrayente:2')]) {
        assert.throws(() => crypto.descifrar(sobre, cambio, config.versionClave));
    }
    assert.throws(() => crypto.descifrar(sobre, contexto, 'OTRA'));
    assert.throws(() => new ConfirmacionCrypto(config).descifrar(sobre, contexto, config.versionClave));
});

test('HMAC acepta cédulas de 6 a 10 dígitos y permite comparación con contexto común por parroquia', () => {
    const config = configuracion(); const crypto = new MatrimonioCrypto(config);
    const comun = 'parroquia:1:cedula';
    for (const documento of ['001234', '0012345678']) {
        const huella = crypto.huellaDocumento(documento, comun);
        assert.equal(huella.length, 32);
        assert.deepEqual(huella, crypto.huellaDocumento(documento, comun));
        assert.notDeepEqual(huella, crypto.huellaDocumento(documento, 'parroquia:2:cedula'));
    }
    assert.notDeepEqual(crypto.huellaDocumento('00123456', comun),
        new ConfirmacionCrypto(config).huellaDocumento('00123456', comun));
    for (const invalido of ['12345', '12345678901', '123.456', ' 001234 ', 123456, null]) {
        assert.throws(() => crypto.huellaDocumento(invalido, comun));
    }
});

test('configuración y contextos inválidos fallan sin incluir secretos en errores', () => {
    const config = configuracion();
    for (const cambio of [{ claveCifrado: '' }, { claveHmac: 'incorrecta' },
        { claveHmac: config.claveCifrado }, { versionClave: '' }]) {
        assert.throws(() => new MatrimonioCrypto({ ...config, ...cambio }), e =>
            !e.message.includes(config.claveCifrado) && !e.message.includes(config.claveHmac));
    }
    const crypto = new MatrimonioCrypto(config);
    assert.throws(() => crypto.cifrar('', contexto));
    assert.throws(() => crypto.cifrar('00123456', ''));
    assert.throws(() => crypto.huellaDocumento('00123456', ''));
});
