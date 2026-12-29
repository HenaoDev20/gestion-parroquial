import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PrimeraComunionService } from '../src/modules/cursillos/primera-comunion/primera-comunion.service.js';
import { PrimeraComunionCrypto } from '../src/modules/cursillos/primera-comunion/primera-comunion.crypto.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario() {
    const llamadas = [];
    const crypto = new PrimeraComunionCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const cifrar = (dato, campo) => crypto.cifrar(dato, `parroquia:1:inscripcion:9:${campo}`);
    const detalle = { id: '9', grupo_id: '8', grupo_nombre: 'Grupo ficticio', radicado: 'TEST', estado: 'PENDIENTE_APROBACION',
        primer_nombre_nino: 'Ana', segundo_nombre_nino: null, primer_apellido_nino: 'Prueba', segundo_apellido_nino: null,
        sexo_nino: 'F', version_clave: 'TEST', documento_nino_cifrado: cifrar('00AB123456', 'documentoNino'),
        fecha_nacimiento_cifrada: cifrar('2016-02-29', 'fechaNacimiento'), parroquia_bautismo: 'Parroquia ficticia',
        ciudad_depto_bautismo: 'Ciudad', telefono_contacto: '3000000000',
        progenitores: ['PADRE', 'MADRE'].map(rol => ({ rol, nombre_completo: 'Familiar ficticio',
            documento_cifrado: cifrar('00123456', `${rol}:documento`), version_clave: 'TEST', expedicion_documento: 'Ciudad' })) };
    const filas = [{ id: '9', nombre_nino: 'Ana Prueba' }];
    const repo = {
        listarInscripcionesAdministracion: async (...args) => { llamadas.push(args); return filas; },
        obtenerInscripcionAdministracion: async (...args) => { llamadas.push(args); return detalle; }
    };
    return { service: new PrimeraComunionService(null, repo, crypto), repo, llamadas, detalle, filas };
}

test('listado administrativo valida filtros y usa exclusivamente la parroquia de sesión', async () => {
    const { service, llamadas, filas } = escenario();
    assert.equal(await service.listarInscripcionesAdministracion(user, { parroquiaId: 999 }), filas);
    assert.deepEqual(llamadas[0], [1, { grupoId: null, estado: null, limite: 50, offset: 0 }]);
    await service.listarInscripcionesAdministracion({ ...user, role: 'parroco' }, {
        grupoId: '8', estado: ' pendiente_aprobacion ', limite: '20', offset: '40'
    });
    assert.deepEqual(llamadas[1], [1, { grupoId: 8, estado: 'PENDIENTE_APROBACION', limite: 20, offset: 40 }]);
    for (const estado of ['PENDIENTE_DOCUMENTOS','EN_REVISION','APROBADA','RECHAZADA','CANCELADA']) {
        await service.listarInscripcionesAdministracion(user, { estado });
        assert.equal(llamadas.at(-1)[1].estado, estado);
    }
});

test('ambas consultas rechazan sesiones o roles inválidos antes del Repository', async () => {
    const { service, llamadas } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403], [{ ...user, parroquiaId: 0 }, 401]]) {
        await assert.rejects(service.listarInscripcionesAdministracion(usuario), e => e.status === status);
        await assert.rejects(service.obtenerInscripcionAdministracion(usuario, 9), e => e.status === status);
    }
    assert.deepEqual(llamadas, []);
});

test('filtros, paginación e identificadores inválidos se rechazan sin consultas', async () => {
    const { service, llamadas } = escenario();
    for (const filtros of [null, [], { grupoId: true }, { grupoId: '1e2' }, { grupoId: 0 },
        { estado: [] }, { estado: 'ABIERTO' }, { limite: 0 }, { limite: 101 }, { offset: -1 }, { offset: 0.5 }]) {
        await assert.rejects(service.listarInscripcionesAdministracion(user, filtros), e => e.status === 400);
    }
    for (const id of [null, undefined, true, [], {}, 0, -1, 0.5, '9x', Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.obtenerInscripcionAdministracion(user, id), e => e.status === 400);
    }
    assert.deepEqual(llamadas, []);
});

test('detalle descifra identificaciones y nacimiento con contextos de alta sin exponer campos internos', async () => {
    const { service, llamadas } = escenario();
    for (const role of ['secretaria', 'parroco']) {
        const resultado = await service.obtenerInscripcionAdministracion({ ...user, role }, '009');
        assert.equal(resultado.documentoNino, '00AB123456');
        assert.equal(resultado.fechaNacimiento, '2016-02-29');
        assert.equal(resultado.primerNombreNino, 'Ana');
        assert.equal(resultado.telefonoContacto, '3000000000');
        assert.ok(resultado.progenitores.every(p => p.documento === '00123456'));
        assert.doesNotMatch(JSON.stringify(resultado), /cifrad|hmac|version_clave|Buffer/);
    }
    assert.deepEqual(llamadas, [[1, 9], [1, 9]]);
});

test('detalle inexistente da 404 y configuración ausente da 503', async () => {
    const { service, repo } = escenario();
    service.crypto = null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 503);
    repo.obtenerInscripcionAdministracion = async () => null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e => e.status === 404);
});

test('errores SQL y datos manipulados no exponen información ni producen detalle parcial', async () => {
    for (const tipo of ['consulta', 'version', 'contexto', 'progenitor']) {
        const { service, repo, detalle } = escenario();
        if (tipo === 'consulta') repo.obtenerInscripcionAdministracion = async () => { throw new Error('SQL privado'); };
        if (tipo === 'version') detalle.version_clave = 'OTRA';
        if (tipo === 'contexto') detalle.documento_nino_cifrado = detalle.fecha_nacimiento_cifrada;
        if (tipo === 'progenitor') detalle.progenitores[1].documento_cifrado[20] ^= 1;
        await assert.rejects(service.obtenerInscripcionAdministracion(user, 9), e =>
            e.status === 500 && e.code === 'ENROLLMENT_DETAIL_FAILED' && !e.cause && !e.message.includes('privado'));
    }
    const { service, repo } = escenario();
    repo.listarInscripcionesAdministracion = async () => { throw new Error('SQL privado'); };
    await assert.rejects(service.listarInscripcionesAdministracion(user), e => e.code === 'ENROLLMENT_LIST_FAILED');
});
