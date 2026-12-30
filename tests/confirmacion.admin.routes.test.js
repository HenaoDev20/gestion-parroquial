import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('consultas administrativas de Confirmación verifican sesión, roles, filtros y descifrado', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.CONFIRMACION_CIFRADO_CLAVE = '';
    process.env.CONFIRMACION_HMAC_CLAVE = '';
    process.env.CONFIRMACION_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const { ConfirmacionCrypto } = await import('../src/modules/cursillos/confirmacion/confirmacion.crypto.js');
    const original = pool.query;
    let rol = 'secretaria'; let consultas = 0; let crypto; let alterar = false;
    pool.query = async (sql, params) => {
        if (sql.includes('FROM usuarios WHERE')) return { rowCount: 1,
            rows: [{ id: 3, parroquia_id: 1, rol }] };
        consultas++;
        assert.equal(params[0], 1);
        if (sql.includes('LIMIT $4')) {
            assert.deepEqual(params, [1, 10, 'PENDIENTE_APROBACION', 20, 0]);
            return { rows: [{ id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', nombre_confirmando: 'Participante Prueba' }] };
        }
        if (sql.includes('FROM cursillo_inscripciones')) {
            if (params[1] !== 9) return { rows: [] };
            return { rows: [{ id: '9', radicado: 'TEST', version_clave: 'TEST',
                numero_documento_cifrado: crypto.cifrar('0012345678', 'parroquia:1:inscripcion:9:numeroDocumento'),
                fecha_bautismo_cifrada: crypto.cifrar('2012-02-29', 'parroquia:1:inscripcion:9:fechaBautismo') }] };
        }
        assert.ok(sql.includes('FROM confirmacion_padrinos'));
        const sobre = crypto.cifrar('00123456', 'parroquia:1:inscripcion:9:MADRINA:cedula');
        if (alterar) sobre[20] ^= 1;
        return { rows: [{ rol: 'MADRINA', nombre_completo: 'Familiar Prueba', cedula_cifrada: sobre, version_clave: 'TEST' }] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const ruta = '/api/cursillos/confirmacion/admin/inscripciones';
        const filtros = '?grupoId=10&estado=PENDIENTE_APROBACION&limite=20&offset=0&parroquiaId=999';
        const headers = { Cookie: `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}` };
        for (const path of [ruta, ruta + '/9']) assert.equal((await fetch(base + path)).status, 401);
        rol = 'feligrés';
        for (const path of [ruta, ruta + '/9']) assert.equal((await fetch(base + path, { headers })).status, 403);
        assert.equal(consultas, 0);
        rol = 'secretaria';
        assert.equal((await fetch(base + ruta + '?limite=101', { headers })).status, 400);
        const sinClaves = await fetch(base + ruta + '/9', { headers });
        assert.equal(sinClaves.status, 503);
        assert.equal(sinClaves.headers.get('cache-control'), 'no-store');
        assert.equal(consultas, 0);
        assert.equal((await fetch(base + ruta + filtros, { headers })).status, 200);
        process.env.CONFIRMACION_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.CONFIRMACION_HMAC_CLAVE = randomBytes(32).toString('hex');
        crypto = new ConfirmacionCrypto();
        assert.equal((await fetch(base + ruta + '/incorrecto', { headers })).status, 400);
        assert.equal((await fetch(base + ruta + '/99', { headers })).status, 404);
        for (rol of ['secretaria', 'parroco']) {
            const detalle = await fetch(base + ruta + '/9?parroquiaId=999', { headers });
            assert.equal(detalle.status, 200);
            assert.equal(detalle.headers.get('cache-control'), 'no-store');
            const json = await detalle.json();
            assert.equal(json.data.numeroDocumento, '0012345678');
            assert.equal(json.data.padrino.cedula, '00123456');
            assert.doesNotMatch(JSON.stringify(json), /cifrad|hmac|version_clave|Buffer/);
        }
        alterar = true;
        const fallo = await fetch(base + ruta + '/9', { headers });
        assert.equal(fallo.status, 500);
        assert.equal((await fallo.json()).data, null);
        assert.equal((await fetch(base + '/api/public/cursillos/confirmacion/admin/inscripciones')).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = original;
    }
});
