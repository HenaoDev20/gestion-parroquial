import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('consultas administrativas de Primera Comunión validan sesión, roles, filtros y descifrado', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.PRIMERA_COMUNION_CIFRADO_CLAVE = '';
    process.env.PRIMERA_COMUNION_HMAC_CLAVE = '';
    process.env.PRIMERA_COMUNION_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const { PrimeraComunionCrypto } = await import('../src/modules/cursillos/primera-comunion/primera-comunion.crypto.js');
    const original = pool.query;
    let rol = 'secretaria'; let consultas = 0; let crypto; let alterar = false;
    pool.query = async (sql, params) => {
        if (sql.includes('FROM usuarios WHERE')) return { rowCount: 1,
            rows: [{ id: 3, parroquia_id: 1, rol }] };
        consultas++;
        assert.equal(params[0], 1);
        if (sql.includes('LIMIT $4')) {
            assert.deepEqual(params, [1, 8, 'PENDIENTE_APROBACION', 20, 0]);
            return { rows: [{ id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', nombre_nino: 'Ana Prueba' }] };
        }
        assert.match(sql, /SELECT/);
        if (sql.includes('FROM cursillo_inscripciones')) {
            if (params[1] !== 9) return { rows: [] };
            return { rows: [{ id: '9', radicado: 'TEST', version_clave: 'TEST',
                documento_nino_cifrado: crypto.cifrar('00AB123456', 'parroquia:1:inscripcion:9:documentoNino'),
                fecha_nacimiento_cifrada: crypto.cifrar('2016-02-29', 'parroquia:1:inscripcion:9:fechaNacimiento') }] };
        }
        assert.ok(sql.includes('FROM primera_comunion_progenitores'));
        const sobre = crypto.cifrar('00123456', 'parroquia:1:inscripcion:9:MADRE:documento');
        if (alterar) sobre[20] ^= 1;
        return { rows: [{ rol: 'MADRE', nombre_completo: 'Familiar ficticio', documento_cifrado: sobre, version_clave: 'TEST' }] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/primera-comunion/admin/inscripciones';
        const filtros = '?grupoId=8&estado=PENDIENTE_APROBACION&limite=20&offset=0&parroquiaId=999';
        const headers = { Cookie: `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}` };
        for (const path of [ruta, ruta + '/9']) assert.equal((await fetch(base + path)).status, 401);
        rol = 'feligrés';
        for (const path of [ruta, ruta + '/9']) assert.equal((await fetch(base + path, { headers })).status, 403);
        assert.equal(consultas, 0);
        rol = 'secretaria';
        assert.equal((await fetch(base + ruta + '?limite=101', { headers })).status, 400);
        const noConfigurado = await fetch(base + ruta + '/9', { headers });
        assert.equal(noConfigurado.status, 503);
        assert.equal(noConfigurado.headers.get('cache-control'), 'no-store');
        assert.equal(consultas, 0);
        assert.equal((await fetch(base + ruta + filtros, { headers })).status, 200);
        process.env.PRIMERA_COMUNION_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.PRIMERA_COMUNION_HMAC_CLAVE = randomBytes(32).toString('hex');
        crypto = new PrimeraComunionCrypto();
        assert.equal((await fetch(base + ruta + '/incorrecto', { headers })).status, 400);
        assert.equal((await fetch(base + ruta + '/99', { headers })).status, 404);
        for (rol of ['secretaria', 'parroco']) {
            const detalle = await fetch(base + ruta + '/9?parroquiaId=999', { headers });
            assert.equal(detalle.status, 200);
            assert.equal(detalle.headers.get('cache-control'), 'no-store');
            const json = await detalle.json();
            assert.equal(json.data.documentoNino, '00AB123456');
            assert.equal(json.data.progenitores[0].documento, '00123456');
            assert.doesNotMatch(JSON.stringify(json), /cifrad|hmac|version_clave|Buffer/);
        }
        alterar = true;
        const fallo = await fetch(base + ruta + '/9', { headers });
        assert.equal(fallo.status, 500);
        assert.equal((await fallo.json()).data, null);
        assert.equal((await fetch(base + '/api/public/cursillos/primera-comunion/admin/inscripciones')).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = original;
    }
});
