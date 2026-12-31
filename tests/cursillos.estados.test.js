import test from 'node:test';
import assert from 'node:assert/strict';
import { CursillosService } from '../src/modules/cursillos/cursillos.service.js';

const admin = { id: 3, parroquiaId: '1', role: 'secretaria' };

test('cambio de estado exige sesión y permisos antes de acceder al repositorio', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.cambiarEstadoGrupo(null, 'BAUTISMO', 7, 'ABIERTO'),
        error => error.status === 401);
    for (const role of ['feligrés', undefined, 'administrador']) {
        await assert.rejects(service.cambiarEstadoGrupo({ ...admin, role }, 'BAUTISMO', 7, 'ABIERTO'),
            error => error.status === 403);
    }
});

test('cambio de estado rechaza identificadores y destinos inválidos antes de consultar', async () => {
    const service = new CursillosService({});
    for (const id of [null, true, [], {}, '', '1e0', 0, -1, 1.5, '9007199254740993']) {
        await assert.rejects(service.cambiarEstadoGrupo(admin, 'BAUTISMO', id, 'ABIERTO'),
            error => error.status === 400);
    }
    for (const estado of [null, [], {}, '', 'CANCELADO', 'toString', '__proto__']) {
        await assert.rejects(service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, estado),
            error => error.status === 400);
    }
    await assert.rejects(service.cambiarEstadoGrupo(admin, 'OTRO', 7, 'ABIERTO'),
        error => error.status === 400);
    await assert.rejects(service.cambiarEstadoGrupo({ ...admin, parroquiaId: true }, 'BAUTISMO', 7, 'ABIERTO'),
        error => error.status === 400);
});

test('matriz de transiciones permite avance y cierre, pero impide retrocesos y reapertura final', async () => {
    const estados = ['BORRADOR', 'ABIERTO', 'CERRADO', 'FINALIZADO'];
    const permitidas = new Set([
        'BORRADOR:ABIERTO', 'ABIERTO:CERRADO', 'ABIERTO:FINALIZADO',
        'CERRADO:ABIERTO', 'CERRADO:FINALIZADO'
    ]);
    for (const anterior of estados) {
        for (const siguiente of estados) {
            let escrituras = 0;
            const service = new CursillosService({
                buscarGrupoAdministracion: async () => ({ estado: anterior, cursillo_activo: true }),
                actualizarEstadoGrupo: async () => { escrituras++; return { estado: siguiente }; }
            });
            if (permitidas.has(`${anterior}:${siguiente}`)) {
                const resultado = await service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, siguiente);
                assert.equal(resultado.estado, siguiente);
                assert.equal(escrituras, 1);
            } else {
                await assert.rejects(service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, siguiente),
                    error => error.status === 409 && error.code === 'INVALID_STATE');
                assert.equal(escrituras, 0);
            }
        }
    }
});

test('cambio de estado normaliza entradas y usa identidad y estado leídos del servidor', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const llamadas = [];
        const service = new CursillosService({
            buscarGrupoAdministracion: async (...args) => {
                llamadas.push(args);
                return { estado: 'BORRADOR', cursillo_activo: true };
            },
            actualizarEstadoGrupo: async (...args) => {
                llamadas.push(args);
                return { id: '7', estado: 'ABIERTO' };
            }
        });
        await service.cambiarEstadoGrupo({ ...admin, role }, ' bautismo ', '7', ' abierto ');
        assert.deepEqual(llamadas, [[1, 'BAUTISMO', 7], [1, 'BAUTISMO', 7, 'BORRADOR', 'ABIERTO']]);
    }
});

test('grupo ausente o ajeno devuelve 404 y catálogo inactivo impide abrir', async () => {
    const inexistente = new CursillosService({ buscarGrupoAdministracion: async () => null });
    await assert.rejects(inexistente.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, 'ABIERTO'),
        error => error.status === 404 && error.code === 'NOT_FOUND');
    const inactivo = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'BORRADOR', cursillo_activo: false })
    });
    await assert.rejects(inactivo.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, 'ABIERTO'),
        error => error.status === 409 && error.code === 'CURSILLO_INACTIVO');
});

test('permite cerrar un grupo abierto aunque su catálogo haya sido desactivado', async () => {
    const service = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'ABIERTO', cursillo_activo: false }),
        actualizarEstadoGrupo: async () => ({ estado: 'CERRADO' })
    });
    assert.equal((await service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, 'CERRADO')).estado, 'CERRADO');
});

test('actualización sin filas informa conflicto y no reintenta ni sobrescribe', async () => {
    let intentos = 0;
    const service = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'BORRADOR', cursillo_activo: true }),
        actualizarEstadoGrupo: async () => { intentos++; return null; }
    });
    await assert.rejects(service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, 'ABIERTO'),
        error => error.status === 409 && error.code === 'GROUP_STATE_CONFLICT');
    assert.equal(intentos, 1);
});

test('errores de lectura y escritura se propagan sin presentarlos como éxito', async () => {
    const fallo = new Error('PostgreSQL no disponible');
    const lectura = new CursillosService({ buscarGrupoAdministracion: async () => { throw fallo; } });
    const escritura = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'BORRADOR', cursillo_activo: true }),
        actualizarEstadoGrupo: async () => { throw fallo; }
    });
    for (const service of [lectura, escritura]) {
        await assert.rejects(service.cambiarEstadoGrupo(admin, 'BAUTISMO', 7, 'ABIERTO'),
            error => error === fallo);
    }
});
