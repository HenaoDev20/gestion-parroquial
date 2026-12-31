import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioPublicController } from '../src/modules/cursillos/matrimonio/matrimonio.public.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

function respuesta() {
    return { codigo: null, datos: null,
        status(codigo) { this.codigo = codigo; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller público consulta oferta y grupos sin enviar identidad ni filtros del visitante', async () => {
    for (const [metodo, datos, message] of [
        ['oferta', { codigo: 'MATRIMONIO', nombre: 'Matrimonio' }, 'Cursillo de Matrimonio'],
        ['grupos', [{ id: 7, nombre: 'Grupo de prueba' }], 'Grupos abiertos de Matrimonio'],
        ['grupos', [], 'Grupos abiertos de Matrimonio']
    ]) {
        const controller = new MatrimonioPublicController({ [metodo]: async (...args) => {
            assert.deepEqual(args, []); return datos;
        } });
        const res = respuesta(); const manejar = controller[metodo];
        assert.equal(await manejar({ query: { parroquiaId: 999 }, user: { parroquiaId: 999 } }, res), res);
        assert.deepEqual(res.datos, { success: true, data: datos, message, errors: [] });
    }
});

test('inscripción pública envía solo el Body al Service y devuelve 201 sin datos personales o internos', async () => {
    const body = { grupoId: 7, contrayentes: [], parroquiaId: 999, usuarioId: 999 };
    const resultado = { id: '9', grupoId: 7, radicado: 'CUR-MAT-TEST', estado: 'PENDIENTE_APROBACION' };
    const controller = new MatrimonioPublicController({ inscribir: async (...args) => {
        assert.deepEqual(args, [body]); return { ...resultado, contrayentes: [{ cedula: 'privado' }],
            correo: 'privado', cedula_hmac: 'privado', cedula_cifrada: 'privado' };
    } });
    const res = respuesta(); const { inscribir } = controller;
    await inscribir({ body, user: { id: 999 }, query: { parroquiaId: 999 } }, res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos, { success: true, data: resultado,
        message: 'Inscripción al cursillo de Matrimonio registrada', errors: [] });
});

test('operaciones públicas esperan al Service y propagan errores sin responder parcialmente', async () => {
    for (const metodo of ['oferta', 'grupos', 'inscribir']) {
        for (const status of [400, 404, 409, 500, 503]) {
            let rechazar; const fallo = new AppError('Operación no confirmada', status);
            const controller = new MatrimonioPublicController({ [metodo]: () =>
                new Promise((_resolve, reject) => { rechazar = reject; }) });
            const res = respuesta();
            const pendiente = controller[metodo]({ body: {} }, res);
            assert.equal(res.codigo, null); assert.equal(res.datos, null);
            rechazar(fallo);
            await assert.rejects(pendiente, error => error === fallo);
            assert.equal(res.codigo, null); assert.equal(res.datos, null);
        }
    }
});
