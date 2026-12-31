import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificacionesCursillosRepository } from '../src/modules/cursillos/shared/notificaciones.repository.js';

test('confirmación se crea con el client de aprobación, exige APROBADA y conserva duplicados', async () => {
    const repo = new NotificacionesCursillosRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '5', estado: 'PENDIENTE' };
    let contador = 0;
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND i\.estado = 'APROBADA'/);
        assert.match(sql, /ON CONFLICT \(inscripcion_id, canal, proposito\) DO NOTHING/);
        return { rows: contador++ === 0 ? [fila] : [] };
    } };
    assert.equal(await repo.crearConfirmacion(client, 1, 9), fila);
    assert.equal(await repo.crearConfirmacion(client, 1, 9), null);
});

test('reclamo de intento es atómico y solo reintenta fallidos con opción explícita', async () => {
    let llamadas = 0;
    const repo = new NotificacionesCursillosRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 5, 'token', llamadas++ > 0]);
        assert.match(sql, /n\.estado = 'PENDIENTE' OR \(n\.estado = 'FALLIDA' AND \$4::boolean\)/);
        assert.match(sql, /n\.parroquia_id = \$1 AND n\.id = \$2/);
        assert.match(sql, /i\.estado = 'APROBADA'/);
        assert.match(sql, /intentos = n\.intentos \+ 1/);
        return { rows: [] };
    } });
    assert.equal(await repo.iniciarIntento(1, 5, 'token'), null);
    assert.equal(await repo.iniciarIntento(1, 5, 'token', { reintento: true }), null);
});

test('resultado requiere token y estado ENVIANDO; admite solo resultados terminales del intento', async () => {
    const repo = new NotificacionesCursillosRepository({ query: async (sql, params) => {
        assert.deepEqual(params.slice(0, 3), [1, 5, 'token']);
        assert.match(sql, /parroquia_id = \$1 AND id = \$2 AND intento_token = \$3/);
        assert.match(sql, /AND estado = 'ENVIANDO'/);
        return { rows: [] };
    } });
    for (const estado of ['ENVIADA', 'FALLIDA', 'INCIERTA']) {
        assert.equal(await repo.finalizarIntento(1, 5, 'token', { estado }), null);
    }
    await assert.rejects(repo.finalizarIntento(1, 5, 'token', { estado: 'PENDIENTE' }), RangeError);
});

test('lecturas limitan parroquia y datos del correo sin cargar documentos personales', async () => {
    const consultas = [];
    const repo = new NotificacionesCursillosRepository({ query: async (sql, params) => {
        consultas.push(sql);
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /parroquia_id = \$1/);
        return { rows: [] };
    } });
    assert.equal(await repo.obtenerConfirmacion(1, 9), null);
    assert.equal(await repo.obtenerDatosConfirmacion(1, 9), null);
    assert.match(consultas[1], /i\.estado = 'APROBADA'/);
    assert.doesNotMatch(consultas.join(' '), /bautismo_detalles|bautismo_familiares|cifrad|password|nuip/);
});

test('fallos SQL se propagan al Service para manejar resultado incierto sin simular éxito', async () => {
    const fallo = new Error('Error SQL');
    const db = { query: async () => { throw fallo; } };
    const repo = new NotificacionesCursillosRepository(db);
    for (const operacion of [() => repo.crearConfirmacion(db, 1, 9), () => repo.obtenerConfirmacion(1, 9),
        () => repo.obtenerDatosConfirmacion(1, 9), () => repo.iniciarIntento(1, 5, 'token'),
        () => repo.finalizarIntento(1, 5, 'token', { estado: 'FALLIDA' })]) {
        await assert.rejects(operacion(), e => e === fallo);
    }
});
