import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BautismoPublicService } from '../src/modules/cursillos/bautismo/bautismo.public.service.js';
import { validarCorreoContacto } from '../src/modules/cursillos/bautismo/bautismo.validators.js';
import { generarFormulario } from '../scripts/probar-bautismo.js';

test('correo de contacto se valida sin convertirlo en identidad', () => {
    assert.equal(validarCorreoContacto(' prueba@example.com '), 'prueba@example.com');
    for (const correo of [undefined, true, {}, '', 'sin-arroba', 'a@b', 'a b@example.com', 'x'.repeat(255)]) {
        assert.throws(() => validarCorreoContacto(correo), e => e.code === 'VALIDATION_ERROR');
    }
});

test('parroquia pública procede de configuración y oferta queda limitada a Bautismo', async () => {
    const service = new BautismoPublicService({
        listarCatalogo: async id => { assert.equal(id, 1); return [{ codigo: 'BAUTISMO' }, { codigo: 'MATRIMONIO' }]; },
        listarGruposAbiertos: async (id, codigo) => { assert.deepEqual([id, codigo], [1, 'BAUTISMO']); return []; }
    }, () => ({}), () => '1');
    assert.deepEqual(await service.oferta(), { codigo: 'BAUTISMO' });
    assert.deepEqual(await service.grupos(), []);
    for (const config of [undefined, '', '1e0', '0', '-1']) {
        const invalido = new BautismoPublicService({}, () => ({}), () => config);
        await assert.rejects(invalido.oferta(), e => e.status === 503);
    }
});

test('rutas públicas inscriben sin sesión y nunca conceden permisos administrativos por correo', async () => {
    process.env.PUBLIC_PARROQUIA_ID = '1';
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.BAUTISMO_CLAVE_VERSION = 'TEST';
    process.env.BAUTISMO_CIFRADO_CLAVE = randomBytes(32).toString('hex');
    process.env.BAUTISMO_HMAC_CLAVE = randomBytes(32).toString('hex');
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const consultaOriginal = pool.query; const conexionOriginal = pool.connect;
    let conexiones = 0; let insercion; const eventos = [];
    pool.query = async sql => ({ rows: sql.includes('FROM cursillos')
        ? [{ codigo: 'BAUTISMO', nombre: 'Bautismo' }] : [] });
    pool.connect = async () => {
        conexiones++;
        return { query: async (sql, params) => {
            if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) { eventos.push(sql); return {}; }
            if (sql.includes('FOR UPDATE')) { assert.deepEqual(params, [1, 7, 'BAUTISMO']);
                return { rows: [{ estado: 'ABIERTO', cursillo_activo: true, cupo_maximo: 20 }] }; }
            if (sql.includes('SELECT 1')) return { rowCount: 0, rows: [] };
            if (sql.includes('COUNT')) return { rows: [{ cantidad: 0 }] };
            if (sql.includes('nextval')) return { rows: [{ id: '9' }] };
            if (sql.includes('INSERT INTO cursillo_inscripciones')) {
                insercion = params;
                return { rows: [{ id: params[0], grupo_id: params[2], radicado: params[4], estado: 'PENDIENTE_DOCUMENTOS' }] };
            }
            if (sql.includes('INSERT INTO bautismo_detalles')) {
                assert.ok(Buffer.isBuffer(params[4])); return { rows: [{ inscripcion_id: params[0] }] };
            }
            if (sql.includes('INSERT INTO bautismo_familiares')) return { rows: [{ id: '1', rol: params[2] }] };
            assert.fail('SQL inesperado');
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const path = '/api/public/cursillos/bautismo';
        const enviar = (body, origin = 'http://localhost:3000') => fetch(base + path + '/inscripciones', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body)
        });
        assert.equal((await fetch(base + path)).status, 200);
        assert.equal((await fetch(base + path + '/grupos')).status, 200);
        assert.equal((await fetch(base + '/api/cursillos/bautismo/admin/grupos')).status, 401);
        const body = { ...generarFormulario(7), correoContacto: 'secretaria@example.com',
            usuarioId: 1, parroquiaId: 999, role: 'secretaria', estado: 'APROBADA' };
        assert.equal((await enviar(body, 'http://otro.example')).status, 403);
        assert.equal((await enviar({ ...body, correoContacto: 'mal' })).status, 400);
        assert.equal(conexiones, 0);
        const response = await enviar(body);
        assert.equal(response.status, 201);
        assert.equal(response.headers.get('set-cookie'), null);
        assert.equal(insercion[1], 1); assert.equal(insercion[3], null);
        assert.equal(insercion[5], 'secretaria@example.com');
        const json = await response.json();
        assert.equal(json.data.estado, 'PENDIENTE_DOCUMENTOS');
        assert.ok(!JSON.stringify(json).includes(body.correoContacto));
        assert.deepEqual(eventos, ['BEGIN', 'COMMIT', 'RELEASE']);
        assert.equal((await fetch(base + '/api/cursillos/bautismo/admin/grupos')).status, 401);
    } finally {
        await new Promise(resolve => server.close(resolve));
        pool.query = consultaOriginal; pool.connect = conexionOriginal;
    }
});
