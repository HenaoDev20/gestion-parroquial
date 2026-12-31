import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta de detalle matrimonial protege permisos, parroquia y documentos y evita caché', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.MATRIMONIO_CIFRADO_CLAVE = '';
    process.env.MATRIMONIO_HMAC_CLAVE = '';
    process.env.MATRIMONIO_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const { MatrimonioCrypto } = await import('../src/modules/cursillos/matrimonio/matrimonio.crypto.js');
    const original = pool.query;
    let rol = 'secretaria'; let consultas = 0; let crypto; let incompleto = false;
    pool.query = async (sql, params) => {
        if (sql.includes('FROM usuarios WHERE')) return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
        consultas++; assert.equal(params[0], 1);
        if (sql.includes('FROM cursillo_inscripciones')) {
            return { rows: params[1] === 9 ? [{ id: '9', radicado: 'TEST', fecha_probable_boda: '2027-03-01' }] : [] };
        }
        assert.ok(sql.includes('FROM matrimonio_contrayentes'));
        return { rows: (incompleto ? [1] : [1, 2]).map(posicion => ({ posicion, nombre_completo: 'Persona Prueba',
            version_clave: 'TEST', cedula_cifrada: crypto.cifrar(`0012345${posicion}`,
                `parroquia:1:inscripcion:9:contrayente:${posicion}:cedula`) })) };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/matrimonio/admin/inscripciones/';
        const headers = { Cookie: `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}` };
        const consultar = id => fetch(base + ruta + id, { headers });
        assert.equal((await fetch(base + ruta + '9')).status, 401);
        rol = 'feligrés'; assert.equal((await consultar('9')).status, 403);
        rol = 'secretaria';
        const sinClaves = await consultar('9');
        assert.equal(sinClaves.status, 503);
        assert.equal(sinClaves.headers.get('cache-control'), 'no-store');
        assert.equal(consultas, 0);
        process.env.MATRIMONIO_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.MATRIMONIO_HMAC_CLAVE = randomBytes(32).toString('hex');
        crypto = new MatrimonioCrypto();
        assert.equal((await consultar('incorrecto')).status, 400);
        assert.equal((await consultar('99')).status, 404);
        for (rol of ['secretaria', 'parroco']) {
            const response = await consultar('9?parroquiaId=999');
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('cache-control'), 'no-store');
            const json = await response.json();
            assert.deepEqual(json.data.contrayentes.map(p => p.cedula), ['00123451', '00123452']);
            assert.doesNotMatch(JSON.stringify(json), /cifrad|hmac|version_clave|Buffer/);
        }
        incompleto = true;
        const fallida = await consultar('9');
        assert.equal(fallida.status, 500);
        assert.equal((await fallida.json()).data, null);
        assert.equal((await fetch(base + '/api/public/cursillos/matrimonio/admin/inscripciones/9')).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve)); pool.query = original;
    }
});
