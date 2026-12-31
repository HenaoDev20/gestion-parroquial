import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioNotificacionesRepository } from '../src/modules/cursillos/matrimonio/matrimonio.notificaciones.repository.js';

test('programación usa el client de aprobación y correos guardados sin duplicar personas', async () => {
    const filas = [{ id: 5, posicion: 1 }, { id: 6, posicion: 2 }];
    const repo = new MatrimonioNotificacionesRepository({ query() { assert.fail('No usar pool'); } });
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /p\.inscripcion_id = i\.id AND p\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /SELECT i\.parroquia_id, i\.id, p\.posicion, p\.correo/);
        assert.match(sql, /i\.estado = 'APROBADA'/);
        assert.match(sql, /c\.codigo = 'MATRIMONIO'/);
        assert.match(sql, /ON CONFLICT \(inscripcion_id, posicion, canal, proposito\) DO NOTHING/);
        return { rows: filas };
    } };
    assert.equal(await repo.crearConfirmaciones(client, 1, 9), filas);
});

test('consulta de notificaciones ordena personas y no carga destinatarios ni documentos', async () => {
    const repo = new MatrimonioNotificacionesRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /parroquia_id = \$1 AND inscripcion_id = \$2/);
        assert.match(sql, /ORDER BY posicion/);
        assert.doesNotMatch(sql, /correo_destinatario|cedula|hmac/);
        return { rows: [] };
    } });
    assert.deepEqual(await repo.obtenerConfirmaciones(1, 9), []);
});

test('reclamo atómico limita notificación, parroquia, aprobación y estados aptos para envío', async () => {
    const repo = new MatrimonioNotificacionesRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 5, 'token', false]);
        assert.match(sql, /n\.parroquia_id = \$1 AND n\.id = \$2/);
        assert.match(sql, /n\.estado = 'PENDIENTE' OR \(n\.estado = 'FALLIDA' AND \$4::boolean\)/);
        assert.match(sql, /i\.estado = 'APROBADA'/);
        assert.match(sql, /intento_token = \$3/);
        return { rows: [] };
    } });
    assert.equal(await repo.iniciarIntento(1, 5, 'token'), null);
});

test('resultado de intento exige token y estado ENVIANDO sin cambiar el otro destinatario', async () => {
    const repo = new MatrimonioNotificacionesRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 5, 'token', 'FALLIDA', null, 'SMTP_REJECTED']);
        assert.match(sql, /parroquia_id = \$1 AND id = \$2 AND intento_token = \$3/);
        assert.match(sql, /estado = 'ENVIANDO'/);
        return { rows: [{ id: 5, posicion: 1, estado: 'FALLIDA' }] };
    } });
    assert.equal((await repo.finalizarIntento(1, 5, 'token', { estado: 'FALLIDA', errorCodigo: 'SMTP_REJECTED' })).posicion, 1);
    await assert.rejects(repo.finalizarIntento(1, 5, 'token', { estado: 'OTRO' }), RangeError);
});

test('datos de correo usan destinatario fijado en la notificación y omiten datos de la pareja', async () => {
    const repo = new MatrimonioNotificacionesRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 5]);
        assert.match(sql, /n\.correo_destinatario AS correo/);
        assert.match(sql, /n\.parroquia_id = \$1 AND n\.id = \$2/);
        assert.match(sql, /c\.codigo = 'MATRIMONIO'/);
        assert.doesNotMatch(sql, /cedula|hmac|celular|nombre_completo/);
        return { rows: [] };
    } });
    assert.equal(await repo.obtenerDatosConfirmacion(1, 5), null);
});

test('fallos de persistencia se propagan sin inventar registros o resultados', async () => {
    const fallo = new Error('Fallo ficticio');
    const db = { query: async () => { throw fallo; } };
    const repo = new MatrimonioNotificacionesRepository(db);
    for (const operacion of [() => repo.crearConfirmaciones(db, 1, 9), () => repo.obtenerConfirmaciones(1, 9),
        () => repo.iniciarIntento(1, 5, 'token'), () => repo.finalizarIntento(1, 5, 'token', { estado: 'ENVIADA' }),
        () => repo.obtenerDatosConfirmacion(1, 5)]) {
        await assert.rejects(operacion(), e => e === fallo);
    }
});
