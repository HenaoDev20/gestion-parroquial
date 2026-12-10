import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta de aprobación verifica origen y sesión, confirma transacción y permite repetición sin escritura', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.BAUTISMO_CIFRADO_CLAVE = '';
    process.env.BAUTISMO_HMAC_CLAVE = '';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const originalQuery = pool.query; const originalConnect = pool.connect;
    let rol = 'secretaria'; let conexiones = 0; let escrituras = 0; let fallo = false;
    let fila = { id: '9', grupo_id: '7', radicado: 'TEST', estado: 'PENDIENTE_APROBACION' };
    const eventos = [];
    pool.query = async sql => {
        if (sql.includes('cursillo_notificaciones')) return { rows: [] };
        assert.ok(sql.includes('FROM usuarios WHERE'));
        return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
    };
    pool.connect = async () => {
        conexiones++;
        let pendiente = null;
        return { query: async (sql, params) => {
            if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
                eventos.push(sql);
                if (sql === 'COMMIT' && pendiente) fila = pendiente;
                return {};
            }
            if (sql.includes('FOR UPDATE OF i')) {
                assert.equal(params[0], 1);
                return { rows: params[1] === 9 ? [fila] : [] };
            }
            if (sql.includes('INSERT INTO cursillo_notificaciones')) return { rows: [{ id: '5', estado: 'PENDIENTE' }] };
            assert.ok(sql.includes('UPDATE cursillo_inscripciones'));
            assert.deepEqual(params, [1, 9, 3]);
            if (fallo) throw new Error('SQL privado');
            escrituras++;
            pendiente = { ...fila, estado: 'APROBADA', aprobado_por: '3', aprobado_en: '2026-12-02T14:00:00Z' };
            return { rows: [pendiente] };
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}/api/cursillos/bautismo/admin/inscripciones/`;
        const Cookie = `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}`;
        const enviar = (id = '9', headers = { Cookie, Origin: 'http://localhost:3000' }) =>
            fetch(`${base}${id}/aprobar`, { method: 'PATCH', headers });
        assert.equal((await enviar('9', { Origin: 'http://localhost:3000' })).status, 401);
        assert.equal((await enviar('9', { Cookie, Origin: 'http://otro.example' })).status, 403);
        rol = 'feligrés';
        assert.equal((await enviar()).status, 403);
        assert.equal(conexiones, 0);
        rol = 'secretaria';
        assert.equal((await enviar('invalido')).status, 400);
        assert.equal(conexiones, 0);
        assert.equal((await enviar('99')).status, 404);
        const response = await enviar();
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const json = await response.json();
        assert.equal(json.data.estado, 'APROBADA');
        assert.equal(json.data.yaAprobada, false);
        assert.deepEqual(eventos.slice(-3), ['BEGIN', 'COMMIT', 'RELEASE']);
        rol = 'parroco';
        const repetida = await enviar();
        assert.equal(repetida.status, 200);
        assert.equal((await repetida.json()).data.yaAprobada, true);
        assert.equal(escrituras, 1);
        fila = { ...fila, estado: 'CANCELADA' };
        assert.equal((await enviar()).status, 409);
        assert.equal(escrituras, 1);
        fila = { id: '9', grupo_id: '7', radicado: 'TEST', estado: 'PENDIENTE_APROBACION' };
        fallo = true;
        const fallida = await enviar();
        assert.equal(fallida.status, 500);
        assert.equal((await fallida.json()).data, null);
        assert.equal(fila.estado, 'PENDIENTE_APROBACION');
        assert.deepEqual(eventos.slice(-3), ['BEGIN', 'ROLLBACK', 'RELEASE']);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = originalQuery; pool.connect = originalConnect;
    }
});
