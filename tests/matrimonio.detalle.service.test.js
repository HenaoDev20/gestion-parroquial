import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MatrimonioService } from '../src/modules/cursillos/matrimonio/matrimonio.service.js';
import { MatrimonioCrypto } from '../src/modules/cursillos/matrimonio/matrimonio.crypto.js';

const user = { id: 3, parroquiaId: '1', role: 'secretaria' };
function escenario() {
    const crypto = new MatrimonioCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const llamadas = [];
    const detalle = { id: '9', grupo_id: '7', grupo_nombre: 'Grupo ficticio', radicado: 'TEST', estado: 'PENDIENTE_APROBACION',
        correo_contacto: 'uno@example.com', fecha_probable_boda: '2027-03-01', parroquia_boda: 'Parroquia ficticia',
        contrayentes: [1, 2].map(posicion => ({ posicion, nombre_completo: 'Persona Prueba', celular: '3000000000',
            correo: `${posicion}@example.com`, version_clave: 'TEST',
            cedula_cifrada: crypto.cifrar(`0012345${posicion}`, `parroquia:1:inscripcion:9:contrayente:${posicion}:cedula`) })) };
    const repo = { async obtenerInscripcionAdministracion(...args) { llamadas.push(args); return detalle; } };
    return { service: new MatrimonioService(null, repo, crypto), detalle, repo, llamadas };
}

test('detalle matrimonial descifra ambas cédulas y selecciona datos sin sobres, huellas ni claves', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { service, detalle, llamadas } = escenario();
        detalle.contrayentes.reverse();
        const resultado = await service.obtenerInscripcionAdministracion({ ...user, role }, '009');
        assert.deepEqual(llamadas, [[1, 9]]);
        assert.deepEqual(resultado.contrayentes.map(p => p.posicion), [1, 2]);
        assert.deepEqual(resultado.contrayentes.map(p => p.cedula), ['00123451', '00123452']);
        assert.equal(resultado.fechaProbableBoda, '2027-03-01');
        assert.doesNotMatch(JSON.stringify(resultado), /cifrad|hmac|version_clave|Buffer/);
        assert.equal(detalle.contrayentes[0].posicion, 2);
    }
});

test('sesión, permisos, parroquia e identificador se validan antes de consultar', async () => {
    const { service, llamadas } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, parroquiaId: 0 }, 401]]) {
        await assert.rejects(service.obtenerInscripcionAdministracion(usuario, 9), e => e.status === status);
    }
    for (const id of [null, undefined, true, [], {}, 0, -1, 0.5, '9x', Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.obtenerInscripcionAdministracion(user, id), e => e.status === 400);
    }
    assert.deepEqual(llamadas, []);
});

test('detalle ausente devuelve 404 y descifrado sin configuración devuelve 503', async () => {
    const { service, repo } = escenario(); service.crypto = null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 503 && e.code === 'MATRIMONIO_NOT_CONFIGURED');
    repo.obtenerInscripcionAdministracion = async () => null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 404);
});

test('fallos de lectura, formularios incompletos o versión y contexto incorrectos no devuelven datos parciales', async () => {
    for (const tipo of ['consulta', 'sinPersonas', 'unaPersona', 'repetidos', 'tresPersonas', 'version', 'contexto']) {
        const { service, detalle, repo } = escenario();
        if (tipo === 'consulta') repo.obtenerInscripcionAdministracion = async () => { throw new Error('SQL privado'); };
        if (tipo === 'sinPersonas') detalle.contrayentes = null;
        if (tipo === 'unaPersona') detalle.contrayentes.pop();
        if (tipo === 'repetidos') detalle.contrayentes[1].posicion = 1;
        if (tipo === 'tresPersonas') detalle.contrayentes.push(detalle.contrayentes[0]);
        if (tipo === 'version') detalle.contrayentes[1].version_clave = 'OTRA';
        if (tipo === 'contexto') detalle.contrayentes[1].cedula_cifrada = detalle.contrayentes[0].cedula_cifrada;
        await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 500
            && e.code === 'ENROLLMENT_DETAIL_FAILED' && !e.cause && !e.message.includes('SQL privado'));
    }
});
