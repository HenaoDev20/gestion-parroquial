import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta de aprobación de Matrimonio protege acceso y transacción sin sobrescribir auditoría', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.MATRIMONIO_CIFRADO_CLAVE = '';
    process.env.MATRIMONIO_HMAC_CLAVE = '';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const originalQuery = pool.query; const originalConnect = pool.connect;
    let rol = 'secretaria'; let conexiones = 0; let escrituras = 0; let fallo = false;
    let fila = { id: '9', grupo_id: '10', radicado: 'CUR-MAT-2026-00009', estado: 'PENDIENTE_APROBACION' };
    const eventos = [];
    pool.query = async sql => {
        if (sql.includes('FROM matrimonio_notificaciones')) return { rows: [] };
        assert.ok(sql.includes('FROM usuarios WHERE'));
        return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
    };
    pool.connect = async () => {
        conexiones++; let pendiente = null;
        return { query: async (sql, params) => {
            if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
                eventos.push(sql);
                if (sql === 'COMMIT' && pendiente) fila = pendiente;
                return {};
            }
            if (sql.includes('INSERT INTO matrimonio_notificaciones')) {
                assert.deepEqual(params, [1, 9]);
                return { rows: [{ id: 5, posicion: 1 }, { id: 6, posicion: 2 }] };
            }
            assert.ok(sql.includes("c.codigo = 'MATRIMONIO'"));
            if (sql.includes('FOR UPDATE OF i')) {
                assert.equal(params[0], 1);
                return { rows: params[1] === 9 ? [fila] : [] };
            }
            assert.ok(sql.includes('UPDATE cursillo_inscripciones'));
            assert.deepEqual(params, [1, 9, 3]);
            if (fallo) throw new Error('SQL privado');
            escrituras++;
            pendiente = { ...fila, estado: 'APROBADA', aprobado_por: '3', aprobado_en: '2026-12-29T14:00:00Z' };
            return { rows: [pendiente] };
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/matrimonio/admin/inscripciones/';
        const Cookie = `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}`;
        const enviar = (id = '9', headers = { Cookie, Origin: 'http://localhost:3000' }) =>
            fetch(`${base}${ruta}${id}/aprobar`, { method: 'PATCH', headers });
        assert.equal((await enviar('9', { Origin: 'http://localhost:3000' })).status, 401);
        assert.equal((await enviar('9', { Cookie, Origin: 'http://otro.example' })).status, 403);
        rol = 'feligrés';
        assert.equal((await enviar()).status, 403);
        assert.equal(conexiones, 0);
        rol = 'secretaria';
        assert.equal((await enviar('incorrecto')).status, 400);
        assert.equal(conexiones, 0);
        assert.equal((await enviar('99')).status, 404);
        const response = await enviar();
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const json = await response.json();
        assert.equal(json.data.estado, 'APROBADA');
        assert.equal(json.data.yaAprobada, false);
        assert.deepEqual(json.data.correos, [{ posicion: 1, estado: 'NO_PROGRAMADA' }, { posicion: 2, estado: 'NO_PROGRAMADA' }]);
        assert.deepEqual(eventos.slice(-3), ['BEGIN', 'COMMIT', 'RELEASE']);
        rol = 'parroco';
        const repetida = await enviar();
        assert.equal(repetida.status, 200);
        const repeticion = await repetida.json();
        assert.equal(repeticion.data.yaAprobada, true);
        assert.equal(repeticion.data.aprobadoEn, json.data.aprobadoEn);
        assert.equal(escrituras, 1);
        fila = { ...fila, estado: 'CANCELADA' };
        assert.equal((await enviar()).status, 409);
        assert.equal(escrituras, 1);
        fila = { id: '9', grupo_id: '10', radicado: 'TEST', estado: 'PENDIENTE_APROBACION' };
        fallo = true;
        const fallida = await enviar();
        assert.equal(fallida.status, 500);
        assert.equal((await fallida.json()).data, null);
        assert.equal(fila.estado, 'PENDIENTE_APROBACION');
        assert.deepEqual(eventos.slice(-3), ['BEGIN', 'ROLLBACK', 'RELEASE']);
        assert.equal((await fetch(`${base}/api/public/cursillos/matrimonio/admin/inscripciones/9/aprobar`, {
            method: 'PATCH', headers: { Origin: 'http://localhost:3000' }
        })).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = originalQuery; pool.connect = originalConnect;
    }
});
