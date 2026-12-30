import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionRepository } from '../src/modules/cursillos/confirmacion/confirmacion.repository.js';

test('Confirmación busca duplicados por parroquia, grupo, HMAC y estados explícitos', async () => {
    const repo = new ConfirmacionRepository();
    const hmac = Buffer.alloc(32, 1);
    const estados = ['PENDIENTE_APROBACION', 'APROBADA'];
    for (const rowCount of [0, 1]) {
        const client = { query: async (sql, params) => {
            assert.deepEqual(params, [1, 7, hmac, estados]);
            assert.match(sql, /i\.parroquia_id = d\.parroquia_id/);
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.grupo_id = \$2/);
            assert.match(sql, /d\.numero_documento_hmac = \$3/);
            assert.match(sql, /i\.estado = ANY\(\$4::varchar\[\]\)/);
            return { rowCount };
        } };
        assert.equal(await repo.existeInscripcionActiva(client, 1, 7, hmac, estados), rowCount === 1);
    }
});

test('detalle usa identidad del servidor y documentos protegidos sin devolver el formulario', async () => {
    const repo = new ConfirmacionRepository();
    const documento = Buffer.from('documento cifrado ficticio');
    const fecha = Buffer.from('fecha cifrada ficticia');
    const hmac = Buffer.alloc(32, 1);
    const datos = { nombreConfirmando: 'Participante ficticio', tipoDocumento: 'TI',
        numeroDocumentoCifrado: documento, numeroDocumentoHmac: hmac, edadDeclarada: 15,
        fechaBautismoCifrada: fecha, parroquiaBautismo: 'Parroquia ficticia', celularContacto: '3000000000',
        versionClave: 'TEST', parroquiaId: 999, inscripcionId: 999, estado: 'APROBADA' };
    const resultado = { inscripcion_id: '9' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [9, 1, 'Participante ficticio', 'TI', documento, hmac, 15,
            fecha, 'Parroquia ficticia', '3000000000', 'TEST']);
        assert.equal(params[4], documento);
        assert.equal(params[7], fecha);
        assert.equal(sql.split('RETURNING')[1].trim(), 'inscripcion_id');
        return { rows: [resultado] };
    } };
    assert.equal(await repo.crearDetalle(client, 1, 9, datos), resultado);
});

test('padrino o madrina se guarda con un único INSERT y el client recibido', async () => {
    const repo = new ConfirmacionRepository();
    const cedula = Buffer.from('sobre ficticio');
    for (const rol of ['PADRINO', 'MADRINA']) {
        let consultas = 0;
        const client = { query: async (sql, params) => {
            consultas++;
            assert.deepEqual(params, [9, 1, rol, 'Familiar ficticio', cedula, 'Ciudad ficticia', 'TEST']);
            assert.equal(sql.split('RETURNING')[1].trim(), 'inscripcion_id, rol');
            return { rows: [{ inscripcion_id: '9', rol }] };
        } };
        assert.deepEqual(await repo.crearPadrino(client, 1, 9, { rol, nombreCompleto: 'Familiar ficticio',
            cedulaCifrada: cedula, ciudadExpedicion: 'Ciudad ficticia', versionClave: 'TEST' }), { inscripcion_id: '9', rol });
        assert.equal(consultas, 1);
    }
});

test('errores de persistencia se propagan para que el Service revierta toda la transacción', async () => {
    const repo = new ConfirmacionRepository();
    const fallo = new Error('Error SQL ficticio');
    const client = { query: async () => { throw fallo; } };
    for (const operacion of [() => repo.existeInscripcionActiva(client, 1, 7, Buffer.alloc(32), []),
        () => repo.crearDetalle(client, 1, 9, {}), () => repo.crearPadrino(client, 1, 9, {})]) {
        await assert.rejects(operacion(), e => e === fallo);
    }
});
