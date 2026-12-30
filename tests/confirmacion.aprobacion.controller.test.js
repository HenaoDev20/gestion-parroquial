import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionController } from '../src/modules/cursillos/confirmacion/confirmacion.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de aprobación usa sesión e id de URL y responde solo con resultado y auditoría', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    for (const yaAprobada of [false, true]) {
        const resultado = { id: '9', grupoId: '10', radicado: 'CUR-CONF-2026-00009', estado: 'APROBADA',
            aprobadoPor: '3', aprobadoEn: new Date('2026-12-29T14:00:00Z'), yaAprobada };
        let respuesta; const headers = {};
        const controller = new ConfirmacionController({ aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [user, '9']);
            return { ...resultado, numeroDocumento: 'privado', padrino: {}, version_clave: 'TEST' };
        } });
        const res = { set(nombre, valor) { headers[nombre] = valor; return this; },
            json(datos) { respuesta = datos; return this; } };
        const { aprobarInscripcion } = controller;
        assert.equal(await aprobarInscripcion({ user, params: { id: '9' },
            body: { aprobadoPor: 999, estado: 'RECHAZADA' }, query: { parroquiaId: 999 } }, res), res);
        assert.deepEqual(respuesta.data, resultado);
        assert.equal(respuesta.success, true);
        assert.deepEqual(respuesta.errors, []);
        assert.equal(headers['Cache-Control'], 'no-store');
        assert.match(respuesta.message, yaAprobada ? /ya estaba aprobada/ : /Confirmación aprobada/);
        assert.doesNotMatch(JSON.stringify(respuesta), /privado|version_clave|correo enviado/);
    }
});

test('Controller de aprobación espera al Service y propaga errores sin responder éxito', async () => {
    for (const status of [400, 401, 403, 404, 409, 500]) {
        let rechazar; let respondio = false;
        const fallo = new AppError('Aprobación no confirmada', status);
        const controller = new ConfirmacionController({ aprobarInscripcion: () =>
            new Promise((_resolve, reject) => { rechazar = reject; }) });
        const pendiente = controller.aprobarInscripcion({ user: {}, params: { id: '9' } }, {
            set() {}, json() { respondio = true; }
        });
        assert.equal(respondio, false);
        rechazar(fallo);
        await assert.rejects(pendiente, e => e === fallo);
        assert.equal(respondio, false);
    }
});

test('Controller conserva aprobación y comunica el estado del correo sin anunciar entrega', async () => {
    for (const estado of ['ENVIADA', 'FALLIDA', 'INCIERTA', 'CONSULTAR', 'NO_PROGRAMADA']) {
        let respuesta;
        const controller = new ConfirmacionController({ aprobarInscripcion: async () => ({
            id: '9', grupoId: '10', radicado: 'TEST', estado: 'APROBADA',
            aprobadoPor: '3', aprobadoEn: '2026-12-29T14:00:00Z', yaAprobada: false,
            correo: { estado }
        }) });
        await controller.aprobarInscripcion({ user: {}, params: { id: '9' } }, {
            set() {}, json(datos) { respuesta = datos; }
        });
        assert.equal(respuesta.success, true);
        assert.equal(respuesta.data.estado, 'APROBADA');
        assert.deepEqual(respuesta.data.correo, { estado });
        assert.doesNotMatch(respuesta.message, /entregado|correo enviado/i);
    }
});
