import test from 'node:test';
import assert from 'node:assert/strict';
import { CursillosService } from '../src/modules/cursillos/cursillos.service.js';

const admin = { id: 3, parroquiaId: '1', role: 'secretaria' };
const datosValidos = () => ({
    nombre: '  Grupo A  ',
    fechaInicio: '2028-02-29',
    fechaFin: '2028-03-01',
    horaInicio: '09:00',
    horaFin: '11:00',
    cupoMaximo: 20
});

test('consulta administrativa exige sesión y rol autorizado antes de consultar', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.listarGruposAdministracion(null, 'BAUTISMO'),
        error => error.status === 401 && error.code === 'UNAUTHORIZED');
    for (const role of ['feligrés', 'administrador', undefined]) {
        await assert.rejects(service.listarGruposAdministracion({ ...admin, role }, 'BAUTISMO'),
            error => error.status === 403 && error.code === 'FORBIDDEN');
    }
});

test('consulta administrativa usa la parroquia de sesión y conserva todos los estados', async () => {
    const grupos = ['BORRADOR', 'ABIERTO', 'CERRADO', 'FINALIZADO']
        .map(estado => ({ estado, cursillo_activo: false }));
    const llamadas = [];
    const service = new CursillosService({
        listarGruposAdministracion: async (...args) => {
            llamadas.push(args);
            return grupos;
        }
    });
    for (const role of ['secretaria', 'parroco']) {
        assert.deepEqual(await service.listarGruposAdministracion({ ...admin, role }, ' bautismo '), grupos);
    }
    assert.deepEqual(llamadas, [[1, 'BAUTISMO'], [1, 'BAUTISMO']]);
});

test('consulta administrativa rechaza parroquia o código inválido antes de consultar', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.listarGruposAdministracion({ ...admin, parroquiaId: true }, 'BAUTISMO'),
        error => error.status === 400);
    await assert.rejects(service.listarGruposAdministracion(admin, 'OTRO'),
        error => error.status === 400);
});

test('consulta administrativa conserva resultados vacíos y propaga fallos', async () => {
    const service = new CursillosService({ listarGruposAdministracion: async () => [] });
    assert.deepEqual(await service.listarGruposAdministracion(admin, 'BAUTISMO'), []);
    const fallo = new Error('Base no disponible');
    const fallido = new CursillosService({ listarGruposAdministracion: async () => { throw fallo; } });
    await assert.rejects(fallido.listarGruposAdministracion(admin, 'BAUTISMO'),
        error => error === fallo);
});

test('crear grupo normaliza datos e impide sobrescribir parroquia, cursillo y estado', async () => {
    let recibidos;
    const service = new CursillosService({
        crearGrupo: async (...args) => {
            recibidos = args;
            return { id: '7', estado: 'BORRADOR' };
        }
    });
    const resultado = await service.crearGrupo(admin, ' bautismo ', {
        ...datosValidos(), parroquiaId: 999, cursilloId: 999, estado: 'ABIERTO'
    });
    assert.deepEqual(recibidos, [1, 'BAUTISMO', {
        nombre: 'Grupo A', descripcion: null,
        fechaInicio: '2028-02-29', fechaFin: '2028-03-01',
        horaInicio: '09:00:00', horaFin: '11:00:00',
        diasSemana: null, aula: null, responsableNombre: null, cupoMaximo: 20
    }]);
    assert.equal(resultado.estado, 'BORRADOR');
});

test('crear grupo rechaza sesión ausente y roles no administrativos antes de persistir', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.crearGrupo(null, 'BAUTISMO', datosValidos()),
        error => error.status === 401);
    for (const role of ['feligrés', 'administrador', undefined]) {
        await assert.rejects(service.crearGrupo({ ...admin, role }, 'BAUTISMO', datosValidos()),
            error => error.status === 403);
    }
});

test('crear grupo valida cuerpo, fechas reales, horarios, capacidad y límites sin consultar SQL', async () => {
    const service = new CursillosService({});
    const invalidos = [null, [], 'texto',
        { nombre: ' ' }, { nombre: 'a'.repeat(101) },
        { fechaInicio: '2027-02-29' }, { fechaInicio: '2028-04-31' },
        { fechaInicio: '0000-01-01' }, { fechaInicio: '2028-2-01' },
        { fechaFin: '2028-01-01' },
        { horaFin: null }, { horaInicio: '24:00' },
        { horaFin: '09:00' }, { horaFin: '08:59:59' },
        { cupoMaximo: 0 }, { cupoMaximo: -1 }, { cupoMaximo: 1.5 },
        { cupoMaximo: '20' }, { cupoMaximo: true }, { cupoMaximo: 2147483648 },
        { aula: 'x'.repeat(101) }, { responsableNombre: [] },
        { diasSemana: 'x'.repeat(71) }
    ];
    for (const caso of invalidos) {
        const body = caso && typeof caso === 'object' && !Array.isArray(caso)
            ? { ...datosValidos(), ...caso } : caso;
        await assert.rejects(service.crearGrupo(admin, 'BAUTISMO', body),
            error => error.status === 400, JSON.stringify(caso));
    }
});

test('crear grupo permite horario omitido, fechas iguales y rol párroco', async () => {
    const service = new CursillosService({
        crearGrupo: async (_parroquia, _codigo, datos) => datos
    });
    const datos = await service.crearGrupo({ ...admin, role: 'parroco' }, 'MATRIMONIO', {
        ...datosValidos(), fechaFin: '2028-02-29', horaInicio: '', horaFin: ''
    });
    assert.equal(datos.horaInicio, null);
    assert.equal(datos.horaFin, null);
});

test('crear grupo diferencia catálogo no disponible de fallos de persistencia', async () => {
    const service = new CursillosService({ crearGrupo: async () => null });
    await assert.rejects(service.crearGrupo(admin, 'BAUTISMO', datosValidos()),
        error => error.status === 404 && error.code === 'NOT_FOUND');
    const fallo = new Error('Base no disponible');
    const fallido = new CursillosService({ crearGrupo: async () => { throw fallo; } });
    await assert.rejects(fallido.crearGrupo(admin, 'BAUTISMO', datosValidos()),
        error => error === fallo);
});

test('crear grupo valida parroquia y código antes de acceder al repositorio', async () => {
    const service = new CursillosService({});
    await assert.rejects(service.crearGrupo({ ...admin, parroquiaId: true }, 'BAUTISMO', datosValidos()),
        error => error.status === 400);
    await assert.rejects(service.crearGrupo(admin, 'OTRO', datosValidos()),
        error => error.status === 400);
});
