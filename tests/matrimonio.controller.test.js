import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioController } from '../src/modules/cursillos/matrimonio/matrimonio.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

const resultado = { id: '9', grupoId: 7, radicado: 'CUR-MAT-2026-00009', estado: 'PENDIENTE_APROBACION' };
function respuesta() {
    return { codigo: null, datos: null,
        status(codigo) { this.codigo = codigo; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller de Matrimonio delega con identidad de sesión y responde 201 con campos explícitos', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'feligrés' };
    const body = { grupoId: 7, parroquiaId: 999, usuarioId: 999, estado: 'APROBADA' };
    const controller = new MatrimonioController({ inscribir: async (...args) => {
        assert.deepEqual(args, [user, body]);
        return { ...resultado, contrayentes: [{ cedula: 'privado', correo: 'privado' }],
            cedula_cifrada: 'privado', cedula_hmac: 'privado', version_clave: 'TEST' };
    } });
    const res = respuesta();
    const { inscribir } = controller;
    assert.equal(await inscribir({ user, body, query: { parroquiaId: 999 } }, res), res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos, { success: true, data: resultado,
        message: 'Inscripción al cursillo de Matrimonio registrada', errors: [] });
});

test('Controller de Matrimonio espera el resultado del Service antes de responder', async () => {
    let resolver;
    const controller = new MatrimonioController({ inscribir: () => new Promise(resolve => { resolver = resolve; }) });
    const res = respuesta();
    const pendiente = controller.inscribir({ user: {}, body: {} }, res);
    assert.equal(res.codigo, null);
    assert.equal(res.datos, null);
    resolver(resultado);
    await pendiente;
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos.data, resultado);
});

test('errores de validación, permisos, disponibilidad o persistencia se propagan sin respuesta parcial', async () => {
    for (const status of [400, 401, 403, 404, 409, 500]) {
        let rechazar;
        const fallo = new AppError('Inscripción no confirmada', status);
        const controller = new MatrimonioController({ inscribir: () => new Promise((_resolve, reject) => { rechazar = reject; }) });
        const res = respuesta();
        const pendiente = controller.inscribir({ user: {}, body: {} }, res);
        assert.equal(res.codigo, null);
        rechazar(fallo);
        await assert.rejects(pendiente, error => error === fallo);
        assert.equal(res.codigo, null);
        assert.equal(res.datos, null);
    }
});
