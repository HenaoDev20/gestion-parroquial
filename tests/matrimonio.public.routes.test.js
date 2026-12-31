import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('rutas públicas de Matrimonio ofrecen grupos y registran pareja sin sesión conservando origen y parroquia del servidor', async () => {
    process.env.PUBLIC_PARROQUIA_ID = '1';
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.MATRIMONIO_CIFRADO_CLAVE = '';
    process.env.MATRIMONIO_HMAC_CLAVE = '';
    process.env.MATRIMONIO_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const originalQuery = pool.query; const originalConnect = pool.connect;
    const eventos = []; const personas = []; let alta; let disponible = true; let conexiones = 0;
    pool.query = async (sql, params) => {
        assert.equal(params[0], 1);
        if (sql.includes('FROM cursillo_grupos g')) {
            assert.deepEqual(params, [1, 'MATRIMONIO']);
            assert.ok(sql.includes("g.estado = 'ABIERTO'"));
            assert.ok(sql.includes('c.activo = TRUE'));
            return { rows: [] };
        }
        assert.ok(sql.includes('FROM cursillos'));
        return { rows: disponible ? [{ codigo: 'MATRIMONIO', nombre: 'Matrimonio' }] : [] };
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
            if (sql.includes('SELECT 1')) return { rowCount: 0 };
            if (sql.includes('COUNT')) return { rows: [{ cantidad: 0 }] };
            if (sql.includes('nextval')) return { rows: [{ id: '9' }] };
            if (sql.includes('INSERT INTO cursillo_inscripciones')) {
                alta = params;
                return { rows: [{ id: params[0], grupo_id: params[2], radicado: params[4], estado: 'PENDIENTE_APROBACION' }] };
            }
            if (sql.includes('INSERT INTO matrimonio_detalles')) return { rows: [{ inscripcion_id: '9' }] };
            assert.ok(sql.includes('INSERT INTO matrimonio_contrayentes'));
            assert.ok(Buffer.isBuffer(params[4])); personas.push(params);
            return { rows: [{ inscripcion_id: '9', posicion: params[2] }] };
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}/api/public/cursillos/matrimonio`;
        const oferta = await fetch(base + '?parroquiaId=999');
        assert.equal(oferta.status, 200);
        assert.equal((await oferta.json()).data.codigo, 'MATRIMONIO');
        assert.deepEqual((await (await fetch(base + '/grupos')).json()).data, []);
        disponible = false; assert.equal((await fetch(base)).status, 404); disponible = true;
        const body = { grupoId: '7', fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia',
            parroquiaId: 999, usuarioId: 999, contrayentes: [
                { nombreCompleto: 'Ana Prueba', cedula: '00123456', celular: '3000000000', correo: 'ana@example.com' },
                { nombreCompleto: 'Luis Prueba', cedula: '00123457', celular: '3110000000', correo: 'luis@example.com' }
            ] };
        const enviar = (origin = 'http://localhost:3000', datos = body) => fetch(base + '/inscripciones', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(datos)
        });
        assert.equal((await enviar('http://otro.example')).status, 403);
        process.env.PUBLIC_PARROQUIA_ID = '';
        assert.equal((await enviar()).status, 503);
        process.env.PUBLIC_PARROQUIA_ID = '1';
        const sinClaves = await enviar();
        assert.equal(sinClaves.status, 503);
        assert.equal((await sinClaves.json()).errors[0].code, 'MATRIMONIO_NOT_CONFIGURED');
        process.env.MATRIMONIO_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.MATRIMONIO_HMAC_CLAVE = randomBytes(32).toString('hex');
        assert.equal((await enviar(undefined, { ...body, contrayentes: [] })).status, 400);
        assert.equal(conexiones, 0);
        const respuesta = await enviar();
        assert.equal(respuesta.status, 201);
        assert.equal(respuesta.headers.get('set-cookie'), null);
        const json = await respuesta.json();
        assert.equal(json.data.estado, 'PENDIENTE_APROBACION');
        assert.doesNotMatch(JSON.stringify(json), /001234|example.com|cifrad|hmac|contrayentes/);
        assert.deepEqual([alta[1], alta[3], alta[5]], [1, null, 'ana@example.com']);
        assert.deepEqual(personas.map(p => p[2]), [1, 2]);
        assert.deepEqual(eventos, ['BEGIN', 'COMMIT', 'RELEASE']);
        assert.equal((await fetch(base + '/admin/inscripciones')).status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve)); pool.query = originalQuery; pool.connect = originalConnect;
    }
});
