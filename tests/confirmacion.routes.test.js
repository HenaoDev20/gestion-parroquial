import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

test('rutas de Confirmación separan alta pública y sesión con transacción y datos protegidos', async () => {
    process.env.SESSION_SECRET = randomBytes(32).toString('hex');
    process.env.PUBLIC_PARROQUIA_ID = '1';
    process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
    process.env.CONFIRMACION_CIFRADO_CLAVE = '';
    process.env.CONFIRMACION_HMAC_CLAVE = '';
    process.env.CONFIRMACION_CLAVE_VERSION = 'TEST';
    const { default: app } = await import('../src/app.js');
    const { pool } = await import('../src/database/pool.js');
    const { createSession } = await import('../src/shared/auth/session.js');
    const queryOriginal = pool.query; const connectOriginal = pool.connect;
    const altas = []; const eventos = []; let conexiones = 0;
    pool.query = async sql => {
        assert.ok(sql.includes('FROM usuarios WHERE'));
        return { rowCount: 1, rows: [{ id: 3, parroquia_id: 1, rol: 'feligrés' }] };
    };
    pool.connect = async () => {
        conexiones++;
        return { query: async (sql, params) => {
            if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) { eventos.push(sql); return {}; }
            if (sql.includes('FOR UPDATE OF g')) {
                assert.deepEqual(params, [1,7,'CONFIRMACION']);
                return { rows: [{ estado: 'ABIERTO', cursillo_activo: true, cupo_maximo: 20 }] };
            }
            if (sql.includes('SELECT 1')) return { rowCount: 0, rows: [] };
            if (sql.includes('COUNT')) return { rows: [{ cantidad: 0 }] };
            if (sql.includes('nextval')) return { rows: [{ id: '9' }] };
            if (sql.includes('INSERT INTO cursillo_inscripciones')) {
                altas.push(params);
                return { rows: [{ id: params[0], grupo_id: params[2], radicado: params[4], estado: 'PENDIENTE_APROBACION' }] };
            }
            if (sql.includes('INSERT INTO confirmacion_detalles')) {
                assert.ok(Buffer.isBuffer(params[4])); assert.ok(Buffer.isBuffer(params[7]));
                return { rows: [{ inscripcion_id: '9' }] };
            }
            if (sql.includes('INSERT INTO confirmacion_padrinos')) {
                assert.ok(Buffer.isBuffer(params[4])); return { rows: [{ inscripcion_id: '9', rol: 'MADRINA' }] };
            }
            assert.fail('SQL inesperado');
        }, release() { eventos.push('RELEASE'); } };
    };
    const server = app.listen(0,'127.0.0.1');
    try {
        await new Promise((resolve,reject) => { server.once('listening',resolve); server.once('error',reject); });
        const base = `http://127.0.0.1:${server.address().port}`;
        const publica = '/api/public/cursillos/confirmacion/inscripciones';
        const privada = '/api/cursillos/confirmacion/inscripciones';
        const body = { grupoId:'7',nombreConfirmando:'Participante Prueba',tipoDocumento:'TI',numeroDocumento:'0012345678',
            edadDeclarada:'15',fechaBautismo:'2012-02-29',parroquiaBautismo:'Parroquia ficticia',celularContacto:'3000000000',
            rolPadrino:'MADRINA',nombrePadrino:'Familiar Prueba',cedulaPadrino:'00123456',ciudadExpedicion:'Ciudad ficticia',
            correoContacto:'prueba@example.com',parroquiaId:999,usuarioId:999,estado:'APROBADA' };
        const enviar = (ruta,extra = {},datos = body) => fetch(base+ruta,{ method:'POST',headers:{
            'Content-Type':'application/json',Origin:'http://localhost:3000',...extra },body:JSON.stringify(datos) });
        assert.equal((await enviar(privada)).status,401);
        assert.equal((await enviar(publica,{Origin:'http://otro.example'})).status,403);
        assert.equal((await enviar(publica)).status,503);
        assert.equal(conexiones,0);
        process.env.CONFIRMACION_CIFRADO_CLAVE = randomBytes(32).toString('hex');
        process.env.CONFIRMACION_HMAC_CLAVE = randomBytes(32).toString('hex');
        process.env.PUBLIC_PARROQUIA_ID = '';
        assert.equal((await enviar(publica)).status,503);
        process.env.PUBLIC_PARROQUIA_ID = '1';
        assert.equal((await enviar(publica,{}, {...body,numeroDocumento:'mal'})).status,400);
        assert.equal(conexiones,0);
        const visitante = await enviar(publica);
        assert.equal(visitante.status,201);
        assert.equal(visitante.headers.get('set-cookie'),null);
        const json = await visitante.json();
        assert.equal(json.data.estado,'PENDIENTE_APROBACION');
        assert.match(json.data.radicado,/^CUR-CONF-/);
        assert.doesNotMatch(JSON.stringify(json),/00123456|prueba@example|Familiar/);
        assert.deepEqual([altas[0][1],altas[0][3],altas[0][5]],[1,null,'prueba@example.com']);
        const Cookie = `parroquia_session=${createSession({id:3,parroquia_id:1,rol:'feligrés'})}`;
        assert.equal((await enviar(privada,{Cookie})).status,201);
        assert.deepEqual([altas[1][1],altas[1][3]],[1,3]);
        assert.deepEqual(eventos,['BEGIN','COMMIT','RELEASE','BEGIN','COMMIT','RELEASE']);
        assert.equal((await fetch(base+'/api/public/cursillos/confirmacion/admin/inscripciones')).status,404);
    } finally {
        await new Promise(resolve=>server.close(resolve));
        pool.query=queryOriginal; pool.connect=connectOriginal;
    }
});
