import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionController } from '../src/modules/cursillos/primera-comunion/primera-comunion.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

const resultado = { id: '9', grupoId: 7, radicado: 'CUR-PC-2026-00009', estado: 'PENDIENTE_APROBACION' };
function respuesta() {
    return { codigo: null, datos: null,
        status(codigo) { this.codigo = codigo; return this; },
        json(datos) { this.datos = datos; return this; } };
}

test('Controller de Primera Comunión usa sesión y responde 201 con selección explícita de campos', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'feligrés' };
    const body = { grupoId: 7, usuarioId: 999, parroquiaId: 999 };
    const controller = new PrimeraComunionController({ inscribir: async (...args) => {
        assert.deepEqual(args, [user, body]);
        return { ...resultado, documentoNino: 'privado', progenitores: [], documento_nino_hmac: 'privado' };
    } });
    const res = respuesta();
    const { inscribir } = controller;
    assert.equal(await inscribir({ user, body }, res), res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos, { success: true, data: resultado,
        message: 'Inscripción al cursillo de Primera Comunión registrada', errors: [] });
});

test('visitante toma parroquia exclusivamente de configuración y no usa sesión o identidad del Body', async () => {
    const body = { grupoId: 7, parroquiaId: 999, usuarioId: 999, correoContacto: 'prueba@example.com' };
    const controller = new PrimeraComunionController({ inscribirVisitante: async (...args) => {
        assert.deepEqual(args, [1, body]); return { ...resultado, correoContacto: 'privado' };
    } }, { obtenerParroquiaPublica: () => '1' });
    const res = respuesta();
    const { inscribirVisitante } = controller;
    await inscribirVisitante({ body, user: { parroquiaId: 999 }, query: { parroquiaId: 999 } }, res);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.datos.data, resultado);
});

test('parroquia pública inválida produce 503 antes de registrar y no anuncia éxito', async () => {
    for (const valor of [undefined, '', '0', '-1', '1e2', true, '9007199254740993']) {
        const controller = new PrimeraComunionController({ inscribirVisitante: () => assert.fail('No registrar') },
            { obtenerParroquiaPublica: () => valor });
        const res = respuesta();
        await assert.rejects(controller.inscribirVisitante({ body: {} }, res),
            e => e.status === 503 && e.code === 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        assert.equal(res.datos, null);
    }
});

test('ambos métodos esperan al Service y propagan errores sin devolver confirmaciones parciales', async () => {
    for (const metodo of ['inscribir', 'inscribirVisitante']) {
        for (const status of [400, 401, 404, 409, 500]) {
            let rechazar;
            const fallo = new AppError('Registro no confirmado', status);
            const controller = new PrimeraComunionController({ [metodo]: () =>
                new Promise((_resolve, reject) => { rechazar = reject; }) }, { obtenerParroquiaPublica: () => '1' });
            const res = respuesta();
            const pendiente = controller[metodo]({ user: {}, body: {} }, res);
            assert.equal(res.codigo, null);
            rechazar(fallo);
            await assert.rejects(pendiente, e => e === fallo);
            assert.equal(res.datos, null);
        }
    }
});
