import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('ruta privada de Matrimonio valida sesión, origen y configuración; guarda la pareja en una transacción', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.MATRIMONIO_CIFRADO_CLAVE = '';
    process.env.MATRIMONIO_HMAC_CLAVE = '';
    process.env.MATRIMONIO_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const originalQuery = pool.query; const originalConnect = pool.connect;
    let rol = 'feligrés'; let conexiones = 0; let fallo = false;
    const eventos = []; const personas = []; let alta;
    pool.query = async sql => {
        assert.ok(sql.includes('FROM usuarios WHERE'));
        return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol }] };
    };
    pool.connect = async () => {
        conexiones++;
        return { async query(sql, params) {
            if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) { eventos.push(sql); return {}; }
            if (sql.includes('FOR UPDATE OF g')) {
                assert.deepEqual(params, [1, 7, 'MATRIMONIO']);
                return { rows: [{ estado: 'ABIERTO', cursillo_activo: true, cupo_maximo: 20 }] };
            }
            if (sql.includes('g.fecha_fin::text')) return { rows: [{ fecha_fin: '2027-02-20' }] };
            if (sql.includes('SELECT 1')) return { rowCount: 0, rows: [] };
            if (sql.includes('COUNT')) return { rows: [{ cantidad: 19 }] };
            if (sql.includes('nextval')) return { rows: [{ id: '9' }] };
            if (sql.includes('INSERT INTO cursillo_inscripciones')) {
                alta = params;
                return { rows: [{ id: params[0], grupo_id: params[2], radicado: params[4], estado: 'PENDIENTE_APROBACION' }] };
            }
            if (sql.includes('INSERT INTO matrimonio_detalles')) return { rows: [{ inscripcion_id: '9' }] };
            if (sql.includes('INSERT INTO matrimonio_contrayentes')) {
                assert.ok(Buffer.isBuffer(params[4])); assert.ok(Buffer.isBuffer(params[5]));
                if (fallo && params[2] === 2) throw new Error('SQL privado');
                personas.push(params);
                return { rows: [{ inscripcion_id: '9', posicion: params[2] }] };
            }
            assert.fail('SQL inesperado');
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const Cookie = `parroquia_session=${createSession({ id: 3, parroquia_id: 1, rol })}`;
        const body = { grupoId: '7', fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia',
            parroquiaId: 999, usuarioId: 999, estado: 'APROBADA', contrayentes: [
                { nombreCompleto: 'Ana Prueba', cedula: '00123456', celular: '3000000000', correo: 'ana@example.com' },
                { nombreCompleto: 'Luis Prueba', cedula: '00123457', celular: '3110000000', correo: 'luis@example.com' }
            ] };
        const enviar = (headers = { Cookie, Origin: 'http://localhost:3000' }, datos = body) =>
            fetch(`${base}/api/cursillos/matrimonio/inscripciones`, { method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(datos) });
        assert.equal((await enviar({ Origin: 'http://localhost:3000' })).status, 401);
        assert.equal((await enviar({ Cookie, Origin: 'http://otro.example' })).status, 403);
        rol = 'otro'; assert.equal((await enviar()).status, 403);
        rol = 'feligrés';
        const sinConfig = await enviar();
        assert.equal(sinConfig.status, 503);
        assert.equal((await sinConfig.json()).errors[0].code, 'MATRIMONIO_NOT_CONFIGURED');
        assert.equal(conexiones, 0);
        process.env.MATRIMONIO_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.MATRIMONIO_HMAC_CLAVE = randomBytes(32).toString('hex');
        assert.equal((await enviar(undefined, { ...body, contrayentes: [] })).status, 400);
        assert.equal(conexiones, 0);
        const response = await enviar();
        assert.equal(response.status, 201);
        const json = await response.json();
        assert.equal(json.data.estado, 'PENDIENTE_APROBACION');
        assert.match(json.data.radicado, /^CUR-MAT-/);
        assert.doesNotMatch(JSON.stringify(json), /001234|example.com|cedula|contrayentes/);
        assert.deepEqual([alta[1], alta[3], alta[5]], [1, 3, 'ana@example.com']);
        assert.deepEqual(personas.map(p => p[2]), [1, 2]);
        assert.deepEqual(eventos, ['BEGIN', 'COMMIT', 'RELEASE']);
        fallo = true;
        const fallida = await enviar();
        assert.equal(fallida.status, 500);
        assert.equal((await fallida.json()).data, null);
        assert.deepEqual(eventos.slice(-3), ['BEGIN', 'ROLLBACK', 'RELEASE']);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = originalQuery; pool.connect = originalConnect;
    }
});
