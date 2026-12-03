import test from 'node:test';
import assert from 'node:assert/strict';
import { CursillosService } from '../src/modules/cursillos/cursillos.service.js';

const admin = { id: 3, parroquiaId: '1', role: 'secretaria' };
const body = () => ({
    nombre: '  Grupo editado  ',
    fechaInicio: '2028-02-29',
    fechaFin: '2028-02-29',
    cupoMaximo: 25
});

test('edición exige sesión y rol administrativo antes de consultar', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.editarGrupo(null, 'BAUTISMO', 7, body()), e => e.status === 401);
    for (const role of ['feligrés', 'administrador', undefined]) {
        await assert.rejects(service.editarGrupo({ ...admin, role }, 'BAUTISMO', 7, body()),
            e => e.status === 403);
    }
});

test('edición normaliza datos, conserva estado y no acepta cambios de pertenencia', async () => {
    for (const role of ['secretaria', 'parroco']) {
        for (const estado of ['BORRADOR', 'ABIERTO', 'CERRADO']) {
            const llamadas = [];
            const service = new CursillosService({
                buscarGrupoAdministracion: async (...args) => {
                    llamadas.push(args);
                    return { estado, cursillo_activo: false };
                },
                actualizarGrupo: async (...args) => {
                    llamadas.push(args);
                    return { id: '7', estado, nombre: args[4].nombre };
                }
            });
            const resultado = await service.editarGrupo({ ...admin, role }, ' bautismo ', '7', {
                ...body(), parroquiaId: 999, cursilloId: 999, estado: 'FINALIZADO',
                estadoEsperado: 'OTRO', creado_en: '2030-01-01'
            });
            assert.deepEqual(llamadas, [[1, 'BAUTISMO', 7], [1, 'BAUTISMO', 7, estado, {
                nombre: 'Grupo editado', descripcion: null,
                fechaInicio: '2028-02-29', fechaFin: '2028-02-29',
                horaInicio: null, horaFin: null, diasSemana: null,
                aula: null, responsableNombre: null, cupoMaximo: 25
            }]]);
            assert.equal(resultado.estado, estado);
        }
    }
});

test('edición rechaza identificadores, parroquia y código inválidos antes de consultar', async () => {
    const service = new CursillosService({});
    for (const id of [null, true, [], {}, '', '1e0', 0, -1, 1.5, '9007199254740993']) {
        await assert.rejects(service.editarGrupo(admin, 'BAUTISMO', id, body()), e => e.status === 400);
    }
    await assert.rejects(service.editarGrupo({ ...admin, parroquiaId: true }, 'BAUTISMO', 7, body()),
        e => e.status === 400);
    await assert.rejects(service.editarGrupo(admin, 'OTRO', 7, body()), e => e.status === 400);
});

test('edición exige datos completos y reutiliza validaciones de calendario, horario y capacidad', async () => {
    const service = new CursillosService({});
    const invalidos = [undefined, null, [], {},
        { ...body(), nombre: ' ' },
        { ...body(), fechaInicio: '2027-02-29' },
        { ...body(), fechaFin: '2028-01-01' },
        { ...body(), horaInicio: '09:00' },
        { ...body(), horaInicio: '12:00', horaFin: '10:00' },
        { ...body(), cupoMaximo: 0 },
        { ...body(), cupoMaximo: '25' },
        { ...body(), aula: 'x'.repeat(101) }
    ];
    for (const datos of invalidos) {
        await assert.rejects(service.editarGrupo(admin, 'BAUTISMO', 7, datos), e => e.status === 400);
    }
});

test('edición devuelve 404 para grupo ausente y bloquea finalizados antes de escribir', async () => {
    const ausente = new CursillosService({ buscarGrupoAdministracion: async () => null });
    await assert.rejects(ausente.editarGrupo(admin, 'BAUTISMO', 7, body()),
        e => e.status === 404 && e.code === 'NOT_FOUND');
    const finalizado = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'FINALIZADO' })
    });
    await assert.rejects(finalizado.editarGrupo(admin, 'BAUTISMO', 7, body()),
        e => e.status === 409 && e.code === 'INVALID_STATE');
});

test('edición informa conflicto sin reintentar cuando no se actualiza ninguna fila', async () => {
    let intentos = 0;
    const service = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'BORRADOR' }),
        actualizarGrupo: async () => { intentos++; return null; }
    });
    await assert.rejects(service.editarGrupo(admin, 'BAUTISMO', 7, body()),
        e => e.status === 409 && e.code === 'GROUP_EDIT_CONFLICT');
    assert.equal(intentos, 1);
});

test('edición propaga fallos de lectura y escritura', async () => {
    const fallo = new Error('Error de base de datos');
    const lectura = new CursillosService({ buscarGrupoAdministracion: async () => { throw fallo; } });
    const escritura = new CursillosService({
        buscarGrupoAdministracion: async () => ({ estado: 'BORRADOR' }),
        actualizarGrupo: async () => { throw fallo; }
    });
    for (const service of [lectura, escritura]) {
        await assert.rejects(service.editarGrupo(admin, 'BAUTISMO', 7, body()), e => e === fallo);
    }
});
