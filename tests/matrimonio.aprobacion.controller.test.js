import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioController } from '../src/modules/cursillos/matrimonio/matrimonio.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de aprobación matrimonial usa sesión e id de URL y devuelve solo resultado y auditoría', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    for (const yaAprobada of [false, true]) {
        const resultado = { id: '9', grupoId: '7', radicado: 'CUR-MAT-TEST', estado: 'APROBADA',
            aprobadoPor: '3', aprobadoEn: '2026-12-30T14:00:00Z', yaAprobada };
        const controller = new MatrimonioController({ aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [user, '9']); return { ...resultado, contrayentes: [], cedula: 'privado' };
        } });
        let respuesta; const headers = {};
        const { aprobarInscripcion } = controller;
        await aprobarInscripcion({ user, params: { id: '9' }, query: { parroquiaId: 999 },
            body: { estado: 'RECHAZADA', aprobadoPor: 999 } }, {
            set(k, v) { headers[k] = v; }, json(datos) { respuesta = datos; }
        });
        assert.deepEqual(respuesta.data, resultado);
        assert.equal(respuesta.success, true);
        assert.equal(headers['Cache-Control'], 'no-store');
        assert.match(respuesta.message, yaAprobada ? /ya estaba aprobada/ : /Matrimonio aprobada/);
        assert.doesNotMatch(JSON.stringify(respuesta), /privado|correo enviado/);
    }
});

test('Controller espera al Service y propaga errores sin anunciar aprobación', async () => {
    for (const status of [400, 401, 403, 404, 409, 500]) {
        let rechazar; let respondio = false;
        const fallo = new AppError('Aprobación no confirmada', status);
        const controller = new MatrimonioController({ aprobarInscripcion: () =>
            new Promise((_resolve, reject) => { rechazar = reject; }) });
        const pendiente = controller.aprobarInscripcion({ user: {}, params: { id: '9' } }, {
            set() {}, json() { respondio = true; }
        });
        assert.equal(respondio, false); rechazar(fallo);
        await assert.rejects(pendiente, e => e === fallo);
        assert.equal(respondio, false);
    }
});
