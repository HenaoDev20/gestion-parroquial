import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoController } from '../src/modules/cursillos/bautismo/bautismo.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de detalle usa sesión e id de URL y devuelve solo campos permitidos sin caché', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    const detalle = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_DOCUMENTOS',
        grupoId: '7', grupoNombre: 'Grupo ficticio', correoContacto: 'prueba@example.com',
        creadoEn: '2026-12-01', actualizadoEn: '2026-12-01', nombreNino: 'Participante ficticio',
        sexo: 'F', nuip: '00123456789', fechaNacimiento: '2020-01-01', familiares: [{
            rol: 'MADRE', nombreCompleto: 'Familiar ficticio', cedula: '00123456',
            ciudadExpedicion: 'Ciudad', celular: '3000000000', estadoCivil: 'Soltera'
        }] };
    let respuesta; const headers = {};
    const controller = new BautismoController({ obtenerInscripcionAdministracion: async (...args) => {
        assert.deepEqual(args, [user, '9']);
        return { ...detalle, nuip_cifrado: 'interno', version_clave: 'TEST',
            familiares: [{ ...detalle.familiares[0], cedula_cifrada: 'interno' }] };
    } });
    const res = { set(nombre, valor) { headers[nombre] = valor; return this; },
        json(datos) { respuesta = datos; return this; } };
    const { obtenerInscripcionAdministracion } = controller;
    assert.equal(await obtenerInscripcionAdministracion({ user, params: { id: '9' },
        query: { parroquiaId: 999 }, body: { id: '999' } }, res), res);
    assert.equal(headers['Cache-Control'], 'no-store');
    assert.deepEqual(respuesta, { success: true, data: detalle,
        message: 'Detalle de inscripción al cursillo de Bautismo', errors: [] });
});

test('Controller de detalle espera el resultado y no envía respuestas parciales ante errores', async () => {
    let rechazar; let respondio = false;
    const fallo = new AppError('Formulario no recuperable', 500, 'ENROLLMENT_DETAIL_FAILED');
    const controller = new BautismoController({ obtenerInscripcionAdministracion: () =>
        new Promise((_resolve, reject) => { rechazar = reject; }) });
    const pendiente = controller.obtenerInscripcionAdministracion({ user: {}, params: { id: '9' } }, {
        set() {}, json() { respondio = true; }
    });
    assert.equal(respondio, false);
    rechazar(fallo);
    await assert.rejects(pendiente, error => error === fallo);
    assert.equal(respondio, false);
});

test('Controller de detalle conserva los errores de validación, permisos y registro ausente', async () => {
    for (const status of [400, 401, 403, 404, 503]) {
        const fallo = new AppError('Consulta rechazada', status);
        const controller = new BautismoController({ obtenerInscripcionAdministracion: async () => { throw fallo; } });
        await assert.rejects(controller.obtenerInscripcionAdministracion({ params: { id: '9' } }, {
            set() {}, json() { assert.fail('No debe responder éxito'); }
        }), error => error === fallo);
    }
});

test('listado administrativo usa sesión y filtros admitidos sin exponer campos adicionales', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    const filtros = { grupoId: '7', estado: 'APROBADA', limite: '20', offset: '0' };
    const fila = { id: '8', radicado: 'TEST', estado: 'APROBADA', grupo_id: '7',
        grupo_nombre: 'Grupo de prueba', nombre_nino: 'Participante ficticio',
        correo_contacto: 'prueba@example.com', creado_en: '2026-12-01', actualizado_en: '2026-12-01' };
    let respuesta;
    const controller = new BautismoController({ listarInscripcionesAdministracion: async (...args) => {
        assert.deepEqual(args, [user, filtros]);
        return [{ ...fila, nuip_cifrado: 'privado', nuip_hmac: 'privado', familiares: [] }];
    } });
    const res = { json(datos) { respuesta = datos; return this; } };
    const { listarInscripcionesAdministracion } = controller;
    assert.equal(await listarInscripcionesAdministracion({ user,
        query: { ...filtros, parroquiaId: '999', usuarioId: '999' } }, res), res);
    assert.deepEqual(respuesta, { success: true, data: [fila],
        message: 'Inscripciones de Bautismo para administración', errors: [] });
});

test('listado administrativo espera al Service y acepta resultados vacíos', async () => {
    let completar; let respuesta;
    const controller = new BautismoController({ listarInscripcionesAdministracion: () =>
        new Promise(resolve => { completar = resolve; }) });
    const pendiente = controller.listarInscripcionesAdministracion({ user: {}, query: {} }, {
        json(datos) { respuesta = datos; }
    });
    assert.equal(respuesta, undefined);
    completar([]);
    await pendiente;
    assert.deepEqual(respuesta.data, []);
    assert.equal(respuesta.success, true);
});

test('listado administrativo propaga errores al middleware sin responder éxito', async () => {
    for (const status of [400, 401, 403, 500]) {
        const fallo = new AppError('Consulta rechazada', status);
        const controller = new BautismoController({ listarInscripcionesAdministracion: async () => { throw fallo; } });
        await assert.rejects(controller.listarInscripcionesAdministracion({ query: {} }, {
            json() { assert.fail('No debe responder éxito'); }
        }), error => error === fallo);
    }
});

test('Controller usa identidad de sesión y responde 201 sin exponer datos del formulario', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'feligrés' };
    const body = { grupoId: 7, nombreNino: 'Ficticio', usuarioId: 999, parroquiaId: 999 };
    let argumentos; let status; let respuesta;
    const controller = new BautismoController({ inscribir: async (...args) => {
        argumentos = args;
        return { id: '8', grupoId: 7, radicado: 'CUR-BAU-2026-00008', estado: 'PENDIENTE_DOCUMENTOS',
            nombreNino: 'No exponer', nuip: 'No exponer', familiares: ['No exponer'] };
    } });
    const res = { status(codigo) { status = codigo; return this; }, json(datos) { respuesta = datos; return this; } };
    // Express pasa el método sin necesidad de enlazar this manualmente.
    const { inscribir } = controller;
    assert.equal(await inscribir({ user, body }, res), res);
    assert.deepEqual(argumentos, [user, body]);
    assert.equal(status, 201);
    assert.deepEqual(respuesta, {
        success: true,
        data: { id: '8', grupoId: 7, radicado: 'CUR-BAU-2026-00008', estado: 'PENDIENTE_DOCUMENTOS' },
        message: 'Inscripción al cursillo de Bautismo registrada', errors: []
    });
});

test('Controller espera al Service antes de anunciar éxito', async () => {
    let completar; let respondio = false;
    const controller = new BautismoController({ inscribir: () => new Promise(resolve => { completar = resolve; }) });
    const res = { status() { respondio = true; return this; }, json() { return this; } };
    const pendiente = controller.inscribir({ user: {}, body: {} }, res);
    assert.equal(respondio, false);
    completar({ id: '8', grupoId: 7, radicado: 'TEST', estado: 'PENDIENTE_DOCUMENTOS' });
    await pendiente;
    assert.equal(respondio, true);
});

test('Controller propaga errores del Service sin enviar una respuesta de éxito', async () => {
    for (const status of [400, 401, 404, 409, 500]) {
        const fallo = new AppError('Error de inscripción', status);
        const controller = new BautismoController({ inscribir: async () => { throw fallo; } });
        await assert.rejects(controller.inscribir({ user: {}, body: undefined }, {
            status() { assert.fail('No debe responder éxito'); }
        }), error => error === fallo);
    }
});
