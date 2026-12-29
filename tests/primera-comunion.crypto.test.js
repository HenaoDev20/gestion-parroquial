import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PrimeraComunionCrypto } from '../src/modules/cursillos/primera-comunion/primera-comunion.crypto.js';
import { DatosCursillosCrypto } from '../src/modules/cursillos/shared/datos.crypto.js';

const configuracion = () => ({ claveCifrado: randomBytes(32).toString('hex'),
    claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
const contexto = 'parroquia:1:inscripcion:9:documentoNino';

test('Primera Comunión cifra identificaciones alfanuméricas, nacimiento y cédulas sin perder ceros', () => {
    const crypto = new PrimeraComunionCrypto(configuracion());
    for (const dato of ['00AB123456', '2016-02-29', '00123456']) {
        const uno = crypto.cifrar(dato, contexto);
        const dos = crypto.cifrar(dato, contexto);
        assert.notDeepEqual(uno, dos);
        assert.equal(crypto.descifrar(uno, contexto, crypto.versionClave), dato);
    }
    assert.equal(JSON.stringify(crypto), '{}');
});

test('contexto de inscripción, parroquia y campo, versión y clave protegen la integridad', () => {
    const config = configuracion(); const crypto = new PrimeraComunionCrypto(config);
    const sobre = crypto.cifrar('00AB123456', contexto);
    for (const cambio of [contexto.replace('parroquia:1', 'parroquia:2'),
        contexto.replace('inscripcion:9', 'inscripcion:8'), contexto.replace('documentoNino', 'MADRE:documento')]) {
        assert.throws(() => crypto.descifrar(sobre, cambio, config.versionClave));
    }
    for (const indice of [1, 13, sobre.length - 1]) {
        const alterado = Buffer.from(sobre); alterado[indice] ^= 1;
        assert.throws(() => crypto.descifrar(alterado, contexto, config.versionClave));
    }
    assert.throws(() => crypto.descifrar(sobre, contexto, 'OTRA'));
    const otro = new PrimeraComunionCrypto({ ...config, claveCifrado: randomBytes(32).toString('hex') });
    assert.throws(() => otro.descifrar(sobre, contexto, config.versionClave));
    for (const invalido of [null, 'texto', Buffer.alloc(2), Buffer.alloc(40)]) {
        assert.throws(() => crypto.descifrar(invalido, contexto, config.versionClave));
    }
});

test('HMAC alfanumérico es estable y queda separado del auxiliar genérico con las mismas claves', () => {
    const config = configuracion(); const crypto = new PrimeraComunionCrypto(config);
    const comun = new DatosCursillosCrypto(config);
    const huella = crypto.huellaDocumento('00AB123456', 'parroquia:1:documento');
    assert.equal(huella.length, 32);
    assert.deepEqual(huella, crypto.huellaDocumento('00AB123456', 'parroquia:1:documento'));
    assert.notDeepEqual(huella, crypto.huellaDocumento('00AB123456', 'parroquia:2:documento'));
    assert.notDeepEqual(huella, comun.huella('00AB123456', 'parroquia:1:documento'));
    assert.throws(() => comun.descifrar(crypto.cifrar('dato', contexto), contexto, config.versionClave));
    for (const invalido of ['00ab123456', 'AB-123456', '1234567', 12345678]) {
        assert.throws(() => crypto.huellaDocumento(invalido, contexto));
    }
});

test('configuración y contexto inválidos fallan sin revelar claves ni aceptar claves iguales', () => {
    const config = configuracion();
    for (const cambio of [{ claveCifrado: '' }, { claveHmac: 'incorrecta' },
        { claveHmac: config.claveCifrado }, { versionClave: '' }]) {
        assert.throws(() => new PrimeraComunionCrypto({ ...config, ...cambio }), e =>
            !e.message.includes(config.claveCifrado) && !e.message.includes(config.claveHmac));
    }
    const crypto = new PrimeraComunionCrypto(config);
    assert.throws(() => crypto.cifrar('dato', ''));
    assert.throws(() => crypto.cifrar('', contexto));
    assert.equal(JSON.stringify(new DatosCursillosCrypto(config)), '{}');
});
