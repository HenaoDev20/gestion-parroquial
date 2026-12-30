import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionController } from '../src/modules/cursillos/confirmacion/confirmacion.controller.js';
import { ConfirmacionPublicController } from '../src/modules/cursillos/confirmacion/confirmacion.public.controller.js';
import { ConfirmacionPublicService } from '../src/modules/cursillos/confirmacion/confirmacion.public.service.js';
import { AppError } from '../src/shared/errors/AppError.js';

const resultado = { id: '9', grupoId: 7, radicado: 'CUR-CONF-2026-00009', estado: 'PENDIENTE_APROBACION' };
function respuesta() {
    return { codigo: null, datos: null,
        status(codigo) { this.codigo = codigo; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller de Confirmación usa sesión y devuelve 201 sin exponer campos adicionales', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'feligrés' };
    const body = { grupoId: 7, usuarioId: 999, parroquiaId: 999 };
    const controller = new ConfirmacionController({ inscribir: async (...args) => {
        assert.deepEqual(args, [user, body]);
        return { ...resultado, numeroDocumento: 'privado', padrino: {}, numero_documento_hmac: 'privado' };
    } });
    const res = respuesta();
    const { inscribir } = controller;
    assert.equal(await inscribir({ user, body }, res), res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos, { success: true, data: resultado,
        message: 'Inscripción al cursillo de Confirmación registrada', errors: [] });
});

test('visitante usa únicamente la parroquia configurada y no crea identidad desde el formulario', async () => {
    const body = { grupoId: 7, parroquiaId: 999, usuarioId: 999, correoContacto: 'prueba@example.com' };
    const service = new ConfirmacionPublicService(() => ({ inscribirVisitante: async (...args) => {
        assert.deepEqual(args, [1, body]); return { ...resultado, correoContacto: 'privado' };
    } }), () => '1');
    const controller = new ConfirmacionPublicController(service);
    const res = respuesta();
    const { inscribir } = controller;
    await inscribir({ body, user: { parroquiaId: 999 }, query: { parroquiaId: 999 } }, res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos.data, resultado);
});

test('parroquia pública inválida produce 503 antes de registrar', async () => {
    for (const valor of [undefined, '', '0', '-1', '1e2', true, '9007199254740993']) {
        const service = new ConfirmacionPublicService(
            () => ({ inscribirVisitante: () => assert.fail('No registrar') }), () => valor);
        const controller = new ConfirmacionPublicController(service);
        const res = respuesta();
        await assert.rejects(controller.inscribir({ body: {} }, res),
            e => e.status === 503 && e.code === 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        assert.equal(res.datos, null);
    }
});

test('ambas inscripciones esperan al Service y propagan errores sin respuestas parciales', async () => {
    for (const Controller of [ConfirmacionController, ConfirmacionPublicController]) {
        for (const status of [400, 401, 404, 409, 500]) {
            let rechazar;
            const fallo = new AppError('Registro no confirmado', status);
            const controller = new Controller({ inscribir: () =>
                new Promise((_resolve, reject) => { rechazar = reject; }) });
            const res = respuesta();
            const pendiente = controller.inscribir({ user: {}, body: {} }, res);
            assert.equal(res.codigo, null);
            rechazar(fallo);
            await assert.rejects(pendiente, e => e === fallo);
            assert.equal(res.datos, null);
        }
    }
});
