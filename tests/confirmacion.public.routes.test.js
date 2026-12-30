import test from 'node:test';
import assert from 'node:assert/strict';

test('oferta y grupos públicos de Confirmación usan parroquia configurada sin sesión ni claves del formulario', async () => {
    process.env.PUBLIC_PARROQUIA_ID = '2';
    process.env.CONFIRMACION_CIFRADO_CLAVE = '';
    process.env.CONFIRMACION_HMAC_CLAVE = '';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const originalQuery = pool.query;
    const originalConnect = pool.connect;
    const consultas = [];
    let disponible = true; let conGrupos = true;
    const oferta = { id: 3, codigo: 'CONFIRMACION', nombre: 'Confirmación', descripcion: 'Preparación' };
    const grupo = { id: 10, nombre: 'Grupo de prueba', estado: 'ABIERTO', cupo_maximo: 20 };
    pool.connect = () => assert.fail('No abrir transacciones de inscripción');
    pool.query = async (sql, params) => {
        consultas.push(params);
        assert.equal(params[0], 2);
        if (sql.includes('FROM cursillo_grupos g')) {
            assert.deepEqual(params, [2, 'CONFIRMACION']);
            assert.ok(sql.includes("g.estado = 'ABIERTO'"));
            assert.ok(sql.includes('c.activo = TRUE'));
            return { rows: conGrupos ? [grupo] : [] };
        }
        assert.ok(sql.includes('FROM cursillos'));
        assert.ok(sql.includes('activo = TRUE'));
        return { rows: disponible ? [{ codigo: 'BAUTISMO' }, oferta] : [] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}/api/public/cursillos/confirmacion`;
        const response = await fetch(`${base}?parroquiaId=999`);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('set-cookie'), null);
        assert.deepEqual(await response.json(), { success: true, data: oferta, message: 'Cursillo de Confirmación', errors: [] });
        const grupos = await fetch(`${base}/grupos?parroquiaId=999`);
        assert.equal(grupos.status, 200);
        assert.deepEqual((await grupos.json()).data, [grupo]);
        conGrupos = false;
        assert.deepEqual((await (await fetch(`${base}/grupos`)).json()).data, []);
        disponible = false;
        assert.equal((await fetch(base)).status, 404);
        process.env.PUBLIC_PARROQUIA_ID = '';
        const cantidad = consultas.length;
        for (const ruta of ['', '/grupos']) {
            const invalida = await fetch(base + ruta);
            assert.equal(invalida.status, 503);
            assert.equal((await invalida.json()).errors[0].code, 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        }
        assert.equal(consultas.length, cantidad);
        assert.equal((await fetch(`${base}/admin/inscripciones`)).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = originalQuery; pool.connect = originalConnect;
    }
});
