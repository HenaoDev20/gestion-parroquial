import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BautismoService } from '../src/modules/cursillos/bautismo/bautismo.service.js';
import { BautismoCrypto } from '../src/modules/cursillos/bautismo/bautismo.crypto.js';

const user = { id: 3, parroquiaId: '1', role: 'secretaria' };
function escenario() {
    const crypto = new BautismoCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const cifrar = (valor, campo) => crypto.cifrar(valor, `bautismo:parroquia:1:inscripcion:9:${campo}`);
    const detalle = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_DOCUMENTOS',
        grupo_id: '7', grupo_nombre: 'Grupo ficticio', correo_contacto: 'prueba@example.com',
        nombre_nino: 'Participante ficticio', sexo: 'F', version_clave: 'TEST',
        nuip_cifrado: cifrar('00123456789', 'nuip'),
        fecha_nacimiento_cifrada: cifrar('2020-01-01', 'fechaNacimiento'),
        familiares: ['PADRE', 'MADRE', 'PADRINO', 'MADRINA'].map(rol => ({
            rol, nombre_completo: 'Familiar ficticio', cedula_cifrada: cifrar('00123456', `${rol}:cedula`),
            version_clave: 'TEST', ciudad_expedicion: null, celular: null, estado_civil: 'Soltero'
        })) };
    const llamadas = [];
    const service = new BautismoService(null, { obtenerInscripcionAdministracion: async (...args) => {
        llamadas.push(args); return detalle;
    } }, crypto);
    return { service, detalle, llamadas };
}

test('detalle descifra documentos y fecha con contextos de inscripción y rol, sin exponer campos internos', async () => {
    const { service, llamadas } = escenario();
    for (const role of ['secretaria', 'parroco']) {
        const resultado = await service.obtenerInscripcionAdministracion({ ...user, role }, '009');
        assert.equal(resultado.nuip, '00123456789');
        assert.equal(resultado.fechaNacimiento, '2020-01-01');
        assert.equal(resultado.grupoId, '7');
        assert.equal(resultado.familiares.length, 4);
        assert.ok(resultado.familiares.every(f => f.cedula === '00123456'));
        assert.doesNotMatch(JSON.stringify(resultado), /cifrad|hmac|version_clave|Buffer/);
    }
    assert.deepEqual(llamadas, [[1, 9], [1, 9]]);
});

test('detalle rechaza sesión, rol e identificadores inválidos antes del Repository', async () => {
    const { service, llamadas } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, parroquiaId: 0 }, 401]]) {
        await assert.rejects(service.obtenerInscripcionAdministracion(usuario, 9), e => e.status === status);
    }
    for (const id of [undefined, null, true, [], {}, 0, -1, 1.5, '1e2', '9x', Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.obtenerInscripcionAdministracion(user, id), e => e.status === 400);
    }
    assert.equal(llamadas.length, 0);
});

test('detalle inexistente devuelve 404 y configuración ausente devuelve 503', async () => {
    const ausente = new BautismoService(null, { obtenerInscripcionAdministracion: async () => null }, null);
    await assert.rejects(ausente.obtenerInscripcionAdministracion(user, 9), e => e.status === 404);
    const { service } = escenario();
    service.crypto = null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 503);
});

test('fallos de consulta, versión o autenticidad no devuelven datos parciales ni errores internos', async () => {
    for (const fallo of ['consulta', 'version', 'contexto', 'familiar']) {
        const { service, detalle } = escenario();
        if (fallo === 'consulta') service.bautismo.obtenerInscripcionAdministracion = async () => { throw new Error('dato privado'); };
        if (fallo === 'version') detalle.version_clave = 'OTRA';
        if (fallo === 'contexto') detalle.nuip_cifrado = detalle.fecha_nacimiento_cifrada;
        if (fallo === 'familiar') detalle.familiares[0].cedula_cifrada[20] ^= 1;
        await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => {
            assert.equal(e.status, 500);
            assert.equal(e.code, 'ENROLLMENT_DETAIL_FAILED');
            assert.equal(e.cause, undefined);
            assert.doesNotMatch(e.message, /dato privado|001234/);
            return true;
        });
    }
});
