import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoController } from '../src/modules/cursillos/bautismo/bautismo.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de aprobación usa sesión e id de URL y selecciona la respuesta sin anunciar WhatsApp', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    for (const yaAprobada of [false, true]) {
        const resultado = { id: '9', grupoId: '7', radicado: 'TEST', estado: 'APROBADA',
            aprobadoPor: '3', aprobadoEn: new Date('2026-12-02T14:00:00Z'), yaAprobada };
        let respuesta; const headers = {};
        const controller = new BautismoController({ aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [user, '9']);
            return { ...resultado, nuip: 'privado', familiares: [], version_clave: 'TEST' };
        } });
        const res = { set(nombre, valor) { headers[nombre] = valor; return this; },
            json(datos) { respuesta = datos; return this; } };
        const { aprobarInscripcion } = controller;
        assert.equal(await aprobarInscripcion({ user, params: { id: '9' },
            body: { aprobadoPor: 999, parroquiaId: 999, estado: 'RECHAZADA' } }, res), res);
        assert.deepEqual(respuesta.data, resultado);
        assert.equal(respuesta.success, true);
        assert.deepEqual(respuesta.errors, []);
        assert.equal(headers['Cache-Control'], 'no-store');
        assert.match(respuesta.message, yaAprobada ? /ya estaba aprobada/ : /Bautismo aprobada/);
        assert.doesNotMatch(JSON.stringify(respuesta), /WhatsApp|privado|version_clave/);
    }
});

test('Controller de aprobación espera al Service y propaga sus errores sin responder éxito', async () => {
    for (const status of [400, 401, 403, 404, 409, 500]) {
        let rechazar; let respondio = false;
        const error = new AppError('Aprobación no confirmada', status);
        const controller = new BautismoController({ aprobarInscripcion: () =>
            new Promise((_resolve, reject) => { rechazar = reject; }) });
        const pendiente = controller.aprobarInscripcion({ user: {}, params: { id: '9' } }, {
            set() {}, json() { respondio = true; }
        });
        assert.equal(respondio, false);
        rechazar(error);
        await assert.rejects(pendiente, e => e === error);
        assert.equal(respondio, false);
    }
});
