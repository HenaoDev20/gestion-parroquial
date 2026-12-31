import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta administrativa verifica sesión, roles y filtros sin necesitar claves de Bautismo', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.BAUTISMO_CIFRADO_CLAVE = '';
    process.env.BAUTISMO_HMAC_CLAVE = '';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const original = pool.query;
    let rol = 'secretaria';
    let consultas = 0;
    pool.query = async (sql, parametros) => {
        if (sql.includes('FROM usuarios WHERE')) {
            return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
        }
        consultas++;
        assert.ok(sql.includes('FROM cursillo_inscripciones'));
        assert.deepEqual(parametros, [1, 7, 'APROBADA', 20, 0]);
        return { rows: [{ id: '8', radicado: 'TEST', estado: 'APROBADA', grupo_id: '7' }] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => {
            server.once('listening', resolve); server.once('error', reject);
        });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/bautismo/admin/inscripciones';
        const cookie = `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol: 'secretaria' })}`;
        const headers = { Cookie: cookie };
        assert.equal((await fetch(base + ruta)).status, 401);
        rol = 'feligrés';
        assert.equal((await fetch(base + ruta, { headers })).status, 403);
        assert.equal(consultas, 0);
        rol = 'secretaria';
        assert.equal((await fetch(base + ruta + '?limite=101', { headers })).status, 400);
        assert.equal(consultas, 0);
        for (rol of ['secretaria', 'parroco']) {
            const response = await fetch(base + ruta + '?grupoId=7&estado=APROBADA&limite=20&offset=0&parroquiaId=999', { headers });
            assert.equal(response.status, 200);
            const json = await response.json();
            assert.equal(json.success, true);
            assert.equal(json.data[0].radicado, 'TEST');
        }
        assert.equal(consultas, 2);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = original;
    }
});
