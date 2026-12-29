import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionController } from '../src/modules/cursillos/primera-comunion/primera-comunion.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de aprobación usa sesión e id de URL y devuelve solo resultado y auditoría', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    for (const yaAprobada of [false, true]) {
        const resultado = { id: '9', grupoId: '8', radicado: 'CUR-PC-2026-00009', estado: 'APROBADA',
            aprobadoPor: '3', aprobadoEn: new Date('2026-12-17T14:00:00Z'), yaAprobada };
        let respuesta; const headers = {};
        const controller = new PrimeraComunionController({ aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [user, '9']);
            return { ...resultado, documentoNino: 'privado', progenitores: [], version_clave: 'TEST' };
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
        assert.match(respuesta.message, yaAprobada ? /ya estaba aprobada/ : /Primera Comunión aprobada/);
        assert.doesNotMatch(JSON.stringify(respuesta), /privado|version_clave|correo enviado/);
    }
});

test('Controller espera al Service y propaga errores sin anunciar una aprobación exitosa', async () => {
    for (const status of [400, 401, 403, 404, 409, 500]) {
        let rechazar; let respondio = false;
        const fallo = new AppError('Aprobación no confirmada', status);
        const controller = new PrimeraComunionController({ aprobarInscripcion: () =>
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
