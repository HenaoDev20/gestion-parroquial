import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoService } from '../src/modules/cursillos/bautismo/bautismo.service.js';

const usuario = { id: 3, parroquiaId: '1', role: 'secretaria' };
function escenario() {
    const llamadas = [];
    const filas = [{ id: '12', radicado: 'CUR-BAU-2026-00012' }];
    const service = new BautismoService({}, {
        listarInscripcionesAdministracion: async (...args) => { llamadas.push(args); return filas; }
    }, {});
    return { service, llamadas, filas };
}

test('listado administrativo usa la parroquia de sesión y valores predeterminados', async () => {
    const { service, llamadas, filas } = escenario();
    assert.equal(await service.listarInscripcionesAdministracion(usuario, { parroquiaId: 99 }), filas);
    assert.deepEqual(llamadas, [[1, { grupoId: null, estado: null, limite: 50, offset: 0 }]]);
});

test('párroco puede filtrar por grupo, estado y página', async () => {
    const { service, llamadas } = escenario();
    await service.listarInscripcionesAdministracion({ ...usuario, role: 'parroco' }, {
        grupoId: '7', estado: ' aprobada ', limite: '20', offset: '40'
    });
    assert.deepEqual(llamadas, [[1, { grupoId: 7, estado: 'APROBADA', limite: 20, offset: 40 }]]);
});

test('rechaza sesión ausente, rol sin permiso y parroquia inválida antes del repository', async () => {
    const { service, llamadas } = escenario();
    for (const [user, status] of [[null, 401], [{ ...usuario, role: 'feligrés' }, 403],
        [{ ...usuario, parroquiaId: 0 }, 401]]) {
        await assert.rejects(service.listarInscripcionesAdministracion(user), error => error.status === status);
    }
    assert.equal(llamadas.length, 0);
});

test('rechaza filtros y paginación inválidos sin consultar datos', async () => {
    const { service, llamadas } = escenario();
    for (const filtros of [null, [], { grupoId: true }, { grupoId: '1e2' }, { grupoId: 0 },
        { estado: ['APROBADA'] }, { estado: 'ABIERTO' }, { limite: 101 }, { limite: 0 },
        { offset: -1 }, { offset: 0.5 }, { offset: Number.MAX_SAFE_INTEGER + 1 }]) {
        await assert.rejects(service.listarInscripcionesAdministracion(usuario, filtros),
            error => error.status === 400 && error.code === 'VALIDATION_ERROR');
    }
    assert.equal(llamadas.length, 0);
});

test('permite consultar todos los estados de inscripción y filtros opcionales vacíos', async () => {
    const { service, llamadas } = escenario();
    for (const estado of ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA', 'RECHAZADA', 'CANCELADA', '']) {
        await service.listarInscripcionesAdministracion(usuario, { grupoId: '', estado });
        assert.equal(llamadas.at(-1)[1].estado, estado || null);
    }
});
