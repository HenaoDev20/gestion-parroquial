import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta de detalle aplica sesión, permisos, ámbito, descifrado y errores sin modificar datos', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.BAUTISMO_CIFRADO_CLAVE = '';
    process.env.BAUTISMO_HMAC_CLAVE = '';
    process.env.BAUTISMO_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const { BautismoCrypto } = await import('../src/modules/cursillos/bautismo/bautismo.crypto.js');
    const original = pool.query;
    let rol = 'secretaria'; let consultas = 0; let alterar = false;
    let crypto;
    pool.query = async (sql, params) => {
        assert.match(sql.trim(), /^SELECT/);
        if (sql.includes('FROM usuarios WHERE')) return { rowCount: 1,
            rows: [{ id: 3, parroquia_id: 1, rol }] };
        consultas++;
        assert.equal(params[0], 1);
        const cifrar = (valor, campo) => crypto.cifrar(valor, `bautismo:parroquia:1:inscripcion:9:${campo}`);
        if (sql.includes('FROM cursillo_inscripciones')) {
            if (params[1] !== 9) return { rows: [] };
            return { rows: [{ id: '9', grupo_id: '7', radicado: 'TEST', nombre_nino: 'Participante ficticio',
                sexo: 'F', version_clave: 'TEST', nuip_cifrado: cifrar('00123456789', 'nuip'),
                fecha_nacimiento_cifrada: cifrar('2020-01-01', 'fechaNacimiento') }] };
        }
        assert.ok(sql.includes('FROM bautismo_familiares'));
        const sobre = cifrar('00123456', 'MADRE:cedula');
        if (alterar) sobre[20] ^= 1;
        return { rows: [{ rol: 'MADRE', nombre_completo: 'Familiar ficticio', cedula_cifrada: sobre,
            version_clave: 'TEST' }] };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}/api/cursillos/bautismo/admin/inscripciones/`;
        const headers = { Cookie: `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}` };
        assert.equal((await fetch(base + '9')).status, 401);
        rol = 'feligrés';
        assert.equal((await fetch(base + '9', { headers })).status, 403);
        rol = 'secretaria';
        const sinClaves = await fetch(base + '9', { headers });
        assert.equal(sinClaves.status, 503);
        assert.equal(sinClaves.headers.get('cache-control'), 'no-store');
        assert.equal(consultas, 0);
        process.env.BAUTISMO_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.BAUTISMO_HMAC_CLAVE = randomBytes(32).toString('hex');
        crypto = new BautismoCrypto();
        assert.equal((await fetch(base + 'incorrecto', { headers })).status, 400);
        assert.equal(consultas, 0);
        assert.equal((await fetch(base + '99', { headers })).status, 404);
        for (rol of ['secretaria', 'parroco']) {
            const response = await fetch(base + '9?parroquiaId=999', { headers });
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('cache-control'), 'no-store');
            const json = await response.json();
            assert.equal(json.data.nuip, '00123456789');
            assert.equal(json.data.familiares[0].cedula, '00123456');
            assert.doesNotMatch(JSON.stringify(json), /cifrad|hmac|version_clave|Buffer/);
        }
        alterar = true;
        const fallido = await fetch(base + '9', { headers });
        assert.equal(fallido.status, 500);
        assert.equal((await fallido.json()).data, null);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = original;
    }
});
