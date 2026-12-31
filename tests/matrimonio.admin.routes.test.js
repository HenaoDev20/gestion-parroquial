import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta de listado matrimonial exige sesión y rol, valida filtros y consulta sin claves', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.MATRIMONIO_CIFRADO_CLAVE = '';
    process.env.MATRIMONIO_HMAC_CLAVE = '';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const original = pool.query;
    let rol = 'secretaria'; let consultas = 0;
    pool.query = async (sql, params) => {
        if (sql.includes('FROM usuarios WHERE')) return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
        consultas++;
        assert.deepEqual(params, [1, 7, 'PENDIENTE_APROBACION', 20, 0]);
        assert.ok(sql.includes("c.codigo = 'MATRIMONIO'"));
        return { rows: [{ id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION',
            nombre_contrayente_1: 'Ana Prueba', nombre_contrayente_2: 'Luis Prueba' }] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/matrimonio/admin/inscripciones';
        const headers = { Cookie: `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}` };
        assert.equal((await fetch(base + ruta)).status, 401);
        rol = 'feligrés';
        assert.equal((await fetch(base + ruta, { headers })).status, 403);
        rol = 'secretaria';
        assert.equal((await fetch(base + ruta + '?limite=101', { headers })).status, 400);
        assert.equal(consultas, 0);
        for (rol of ['secretaria', 'parroco']) {
            const respuesta = await fetch(base + ruta + '?grupoId=7&estado=PENDIENTE_APROBACION&limite=20&offset=0&parroquiaId=999', { headers });
            assert.equal(respuesta.status, 200);
            assert.equal(respuesta.headers.get('cache-control'), 'no-store');
            const json = await respuesta.json();
            assert.equal(json.data[0].nombre_contrayente_2, 'Luis Prueba');
            assert.doesNotMatch(JSON.stringify(json), /cifrad|hmac|version_clave/);
        }
        assert.equal(consultas, 2);
        assert.equal((await fetch(base + '/api/public/cursillos/matrimonio/admin/inscripciones')).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve)); pool.query = original;
    }
});
