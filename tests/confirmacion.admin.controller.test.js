import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionController } from '../src/modules/cursillos/confirmacion/confirmacion.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
function respuesta() {
    return { headers: {}, datos: null,
        set(nombre, valor) { this.headers[nombre] = valor; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller de listado usa sesión y filtros permitidos y excluye campos sensibles adicionales', async () => {
    const filtros = { grupoId: '10', estado: 'PENDIENTE_APROBACION', limite: '20', offset: '0' };
    const fila = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', grupo_id: '10', grupo_nombre: 'Grupo ficticio',
        nombre_confirmando: 'Participante Prueba', correo_contacto: 'prueba@example.com', creado_en: '2026-12-29', actualizado_en: '2026-12-29' };
    const controller = new ConfirmacionController({ listarInscripcionesAdministracion: async (...args) => {
        assert.deepEqual(args, [user, filtros]);
        return [{ ...fila, numero_documento_cifrado: 'privado', celular_contacto: 'privado' }];
    } });
    const res = respuesta();
    const { listarInscripcionesAdministracion } = controller;
    assert.equal(await listarInscripcionesAdministracion({ user, query: { ...filtros, parroquiaId: 999 } }, res), res);
    assert.deepEqual(res.datos, { success: true, data: [fila],
        message: 'Inscripciones de Confirmación para administración', errors: [] });
});

test('listado sin coincidencias responde con arreglo vacío', async () => {
    const controller = new ConfirmacionController({ listarInscripcionesAdministracion: async () => [] });
    const res = respuesta();
    await controller.listarInscripcionesAdministracion({ user, query: {} }, res);
    assert.deepEqual(res.datos.data, []);
});

test('detalle usa sesión e id de URL, evita caché y selecciona campos del confirmando y padrino', async () => {
    const detalle = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', grupoId: '10', grupoNombre: 'Grupo ficticio',
        correoContacto: 'prueba@example.com', creadoEn: '2026-12-29', actualizadoEn: '2026-12-29', aprobadoPor: null, aprobadoEn: null,
        nombreConfirmando: 'Participante Prueba', tipoDocumento: 'TI', numeroDocumento: '0012345678', edadDeclarada: 15,
        fechaBautismo: '2012-02-29', parroquiaBautismo: 'Parroquia ficticia', celularContacto: '3000000000',
        padrino: { rol: 'MADRINA', nombreCompleto: 'Familiar Prueba', cedula: '00123456', ciudadExpedicion: 'Ciudad ficticia' } };
    const controller = new ConfirmacionController({ obtenerInscripcionAdministracion: async (...args) => {
        assert.deepEqual(args, [user, '9']);
        return { ...detalle, version_clave: 'privado', numero_documento_cifrado: 'privado',
            padrino: { ...detalle.padrino, cedula_cifrada: 'privado' } };
    } });
    const res = respuesta();
    const { obtenerInscripcionAdministracion } = controller;
    assert.equal(await obtenerInscripcionAdministracion({ user, params: { id: '9' },
        query: { parroquiaId: 999 }, body: { id: 999 } }, res), res);
    assert.deepEqual(res.datos, { success: true, data: detalle,
        message: 'Detalle de inscripción al cursillo de Confirmación', errors: [] });
    assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('consultas esperan al Service y propagan errores sin respuestas parciales', async () => {
    for (const metodo of ['listarInscripcionesAdministracion', 'obtenerInscripcionAdministracion']) {
        for (const status of [400, 401, 403, 404, 500, 503]) {
            let rechazar;
            const fallo = new AppError('Consulta fallida', status);
            const controller = new ConfirmacionController({ [metodo]: () =>
                new Promise((_resolve, reject) => { rechazar = reject; }) });
            const res = respuesta();
            const pendiente = controller[metodo]({ user, query: {}, params: { id: '9' } }, res);
            assert.equal(res.datos, null);
            rechazar(fallo);
            await assert.rejects(pendiente, e => e === fallo);
            assert.equal(res.datos, null);
        }
    }
});
