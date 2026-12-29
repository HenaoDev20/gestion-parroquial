import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionController } from '../src/modules/cursillos/primera-comunion/primera-comunion.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
function respuesta() {
    return { headers: {}, datos: null,
        set(nombre, valor) { this.headers[nombre] = valor; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller de listado transmite sesión y filtros permitidos y excluye datos adicionales', async () => {
    const filtros = { grupoId: '8', estado: 'APROBADA', limite: '20', offset: '0' };
    const fila = { id: '9', radicado: 'TEST', estado: 'APROBADA', grupo_id: '8', grupo_nombre: 'Grupo ficticio',
        nombre_nino: 'Ana Prueba', correo_contacto: 'prueba@example.com', creado_en: '2026-12-17', actualizado_en: '2026-12-17' };
    const controller = new PrimeraComunionController({ listarInscripcionesAdministracion: async (...args) => {
        assert.deepEqual(args, [user, filtros]); return [{ ...fila, documento_nino_cifrado: 'privado', telefono_contacto: 'privado' }];
    } });
    const res = respuesta();
    const { listarInscripcionesAdministracion } = controller;
    assert.equal(await listarInscripcionesAdministracion({ user, query: { ...filtros, parroquiaId: 999 } }, res), res);
    assert.deepEqual(res.datos, { success: true, data: [fila],
        message: 'Inscripciones de Primera Comunión para administración', errors: [] });
});

test('listado sin resultados devuelve arreglo vacío', async () => {
    const controller = new PrimeraComunionController({ listarInscripcionesAdministracion: async () => [] });
    const res = respuesta();
    await controller.listarInscripcionesAdministracion({ user, query: {} }, res);
    assert.deepEqual(res.datos.data, []);
});

test('Controller de detalle usa id de URL y sesión, selecciona contrato y evita caché', async () => {
    const detalle = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', grupoId: '8', grupoNombre: 'Grupo ficticio',
        correoContacto: 'prueba@example.com', creadoEn: '2026-12-17', actualizadoEn: '2026-12-17', aprobadoPor: null, aprobadoEn: null,
        primerNombreNino: 'Ana', segundoNombreNino: null, primerApellidoNino: 'Prueba', segundoApellidoNino: null,
        sexoNino: 'F', documentoNino: '00AB123456', fechaNacimiento: '2016-02-29', parroquiaBautismo: 'Parroquia ficticia',
        ciudadDeptoBautismo: 'Ciudad', telefonoContacto: '3000000000', progenitores: [{ rol: 'MADRE',
            nombreCompleto: 'Familiar ficticio', documento: '00123456', expedicionDocumento: 'Ciudad' }] };
    const controller = new PrimeraComunionController({ obtenerInscripcionAdministracion: async (...args) => {
        assert.deepEqual(args, [user, '9']);
        return { ...detalle, version_clave: 'privado', documento_nino_cifrado: 'privado',
            progenitores: [{ ...detalle.progenitores[0], documento_cifrado: 'privado' }] };
    } });
    const res = respuesta();
    const { obtenerInscripcionAdministracion } = controller;
    assert.equal(await obtenerInscripcionAdministracion({ user, params: { id: '9' },
        query: { parroquiaId: 999 }, body: { id: 999 } }, res), res);
    assert.deepEqual(res.datos, { success: true, data: detalle,
        message: 'Detalle de inscripción al cursillo de Primera Comunión', errors: [] });
    assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('consultas esperan al Service y propagan errores sin respuestas parciales', async () => {
    for (const metodo of ['listarInscripcionesAdministracion', 'obtenerInscripcionAdministracion']) {
        for (const status of [400, 401, 403, 404, 500, 503]) {
            let rechazar;
            const fallo = new AppError('Consulta fallida', status);
            const controller = new PrimeraComunionController({ [metodo]: () =>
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
