import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioService } from '../src/modules/cursillos/matrimonio/matrimonio.service.js';

const user = { id: 3, parroquiaId: '1', role: 'secretaria' };
function escenario() {
    const llamadas = []; const filas = [{ id: '9', nombre_contrayente_1: 'Ana Prueba', nombre_contrayente_2: 'Luis Prueba' }];
    const repo = { async listarInscripcionesAdministracion(...args) { llamadas.push(args); return filas; } };
    return { service: new MatrimonioService(null, repo, null), repo, llamadas, filas };
}

test('listado matrimonial valida parroquia de sesión y normaliza filtros sin requerir claves', async () => {
    const { service, llamadas, filas } = escenario();
    assert.equal(await service.listarInscripcionesAdministracion(user), filas);
    assert.deepEqual(llamadas[0], [1, { grupoId: null, estado: null, limite: 50, offset: 0 }]);
    await service.listarInscripcionesAdministracion({ ...user, role: 'parroco' }, {
        grupoId: '7', estado: ' pendiente_aprobacion ', limite: '20', offset: '40', parroquiaId: 999
    });
    assert.deepEqual(llamadas[1], [1, { grupoId: 7, estado: 'PENDIENTE_APROBACION', limite: 20, offset: 40 }]);
    for (const estado of ['PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA', 'RECHAZADA', 'CANCELADA']) {
        await service.listarInscripcionesAdministracion(user, { estado });
        assert.equal(llamadas.at(-1)[1].estado, estado);
    }
    await service.listarInscripcionesAdministracion(user, { grupoId: '', estado: '', limite: 100, offset: 0 });
    assert.deepEqual(llamadas.at(-1), [1, { grupoId: null, estado: null, limite: 100, offset: 0 }]);
});

test('sesión, rol y parroquia inválidos se rechazan antes de consultar el Repository', async () => {
    const { service, llamadas } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, role: 'otro' }, 403], [{ ...user, parroquiaId: 0 }, 401],
        [{ ...user, parroquiaId: true }, 401]]) {
        await assert.rejects(service.listarInscripcionesAdministracion(usuario), e => e.status === status);
    }
    assert.deepEqual(llamadas, []);
});

test('filtros y paginación inválidos no llegan al Repository', async () => {
    const { service, llamadas } = escenario();
    for (const filtros of [null, [], true, { grupoId: true }, { grupoId: '1e2' }, { grupoId: 0 },
        { estado: [] }, { estado: 'ABIERTO' }, { limite: 0 }, { limite: 101 }, { limite: '20x' },
        { offset: -1 }, { offset: 0.5 }, { offset: Number.MAX_SAFE_INTEGER + 1 }]) {
        await assert.rejects(service.listarInscripcionesAdministracion(user, filtros),
            e => e.status === 400 && e.code === 'VALIDATION_ERROR');
    }
    assert.deepEqual(llamadas, []);
});

test('resultados vacíos se conservan y fallos de lectura no exponen información interna', async () => {
    const { service, repo } = escenario();
    repo.listarInscripcionesAdministracion = async () => [];
    assert.deepEqual(await service.listarInscripcionesAdministracion(user), []);
    repo.listarInscripcionesAdministracion = async () => { throw new Error('SQL privado'); };
    await assert.rejects(service.listarInscripcionesAdministracion(user), e => e.status === 500
        && e.code === 'ENROLLMENT_LIST_FAILED' && !e.cause && !e.message.includes('SQL privado'));
});
