import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionRepository } from '../src/modules/cursillos/primera-comunion/primera-comunion.repository.js';

test('duplicados se consultan por parroquia, grupo, documento protegido y estados activos', async () => {
    const repo = new PrimeraComunionRepository();
    const hmac = Buffer.alloc(32, 1);
    const estados = ['PENDIENTE_APROBACION', 'APROBADA'];
    for (const rowCount of [0, 1]) {
        const client = { query: async (sql, params) => {
            assert.deepEqual(params, [1, 7, hmac, estados]);
            assert.match(sql, /i\.parroquia_id = d\.parroquia_id/);
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.grupo_id = \$2/);
            assert.match(sql, /d\.documento_nino_hmac = \$3/);
            assert.match(sql, /i\.estado = ANY\(\$4::varchar\[\]\)/);
            return { rowCount };
        } };
        assert.equal(await repo.existeInscripcionActiva(client, 1, 7, hmac, estados), rowCount === 1);
    }
});

test('detalle usa parámetros explícitos, conserva Buffer y no acepta identidad ni estado del formulario', async () => {
    const repo = new PrimeraComunionRepository();
    const documento = Buffer.from('documento cifrado ficticio');
    const nacimiento = Buffer.from('fecha cifrada ficticia');
    const hmac = Buffer.alloc(32, 1);
    const datos = { primerNombreNino: 'Ana', primerApellidoNino: 'Prueba', sexoNino: 'F',
        documentoNinoCifrado: documento, documentoNinoHmac: hmac, fechaNacimientoCifrada: nacimiento,
        versionClave: 'TEST', parroquiaBautismo: 'Parroquia ficticia', ciudadDeptoBautismo: 'Ciudad ficticia',
        telefonoContacto: '3000000000', parroquiaId: 999, inscripcionId: 999, estado: 'APROBADA' };
    const resultado = { inscripcion_id: '9' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [9, 1, 'Ana', null, 'Prueba', null, 'F', documento, hmac, nacimiento,
            'TEST', 'Parroquia ficticia', 'Ciudad ficticia', '3000000000']);
        assert.equal(params[7], documento);
        assert.equal(params[9], nacimiento);
        assert.match(sql, /INSERT INTO primera_comunion_detalles/);
        assert.equal(sql.split('RETURNING')[1].trim(), 'inscripcion_id');
        return { rows: [resultado] };
    } };
    assert.equal(await repo.crearDetalle(client, 1, 9, datos), resultado);
});

test('progenitores se guardan secuencialmente con el mismo client sin devolver documentos', async () => {
    const repo = new PrimeraComunionRepository();
    const documento = Buffer.from('sobre ficticio');
    const progenitores = ['PADRE', 'MADRE'].map(rol => ({ rol, nombreCompleto: 'Familiar ficticio',
        documentoCifrado: documento, versionClave: 'TEST', expedicionDocumento: 'Ciudad ficticia' }));
    let consultas = 0; let enCurso = false;
    const client = { query: async (sql, params) => {
        assert.equal(enCurso, false); enCurso = true;
        const rol = consultas++ === 0 ? 'PADRE' : 'MADRE';
        assert.deepEqual(params, [9, 1, rol, 'Familiar ficticio', documento, 'TEST', 'Ciudad ficticia']);
        assert.equal(sql.split('RETURNING')[1].trim(), 'id, rol');
        await Promise.resolve(); enCurso = false;
        return { rows: [{ id: String(consultas), rol }] };
    } };
    assert.deepEqual(await repo.crearProgenitores(client, 1, 9, progenitores),
        [{ id: '1', rol: 'PADRE' }, { id: '2', rol: 'MADRE' }]);
});

test('fallos se propagan al coordinador y detienen el guardado de progenitores', async () => {
    const repo = new PrimeraComunionRepository();
    const fallo = new Error('SQL ficticio'); let llamadas = 0;
    const client = { query: async () => { llamadas++; throw fallo; } };
    for (const operacion of [() => repo.existeInscripcionActiva(client, 1, 7, Buffer.alloc(32), []),
        () => repo.crearDetalle(client, 1, 9, {}),
        () => repo.crearProgenitores(client, 1, 9, [{ rol: 'PADRE' }, { rol: 'MADRE' }])]) {
        const antes = llamadas;
        await assert.rejects(operacion(), e => e === fallo);
        assert.equal(llamadas, antes + 1);
    }
});
