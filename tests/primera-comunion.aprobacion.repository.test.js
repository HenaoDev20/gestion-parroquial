import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionRepository } from '../src/modules/cursillos/primera-comunion/primera-comunion.repository.js';

test('lectura de aprobación bloquea solo la inscripción del cursillo y parroquia indicados', async () => {
    const repo = new PrimeraComunionRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'PENDIENTE_APROBACION' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'PRIMERA_COMUNION'/);
        assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /FOR UPDATE OF i/);
        assert.doesNotMatch(sql, /cifrad|hmac|nombre_nino|correo_contacto/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(client, 1, 9), fila);
});

test('aprobación parametriza auditoría y limita estado, parroquia, cursillo y aprobador activo', async () => {
    const repo = new PrimeraComunionRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'APROBADA', aprobado_por: '3' };
    let consultas = 0;
    const client = { query: async (sql, params) => {
        consultas++;
        assert.deepEqual(params, [1, 9, 3]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2/);
        assert.match(sql, /c\.codigo = 'PRIMERA_COMUNION'/);
        assert.match(sql, /i\.estado = 'PENDIENTE_APROBACION'/);
        assert.match(sql, /i\.aprobado_por IS NULL AND i\.aprobado_en IS NULL/);
        assert.match(sql, /aprobado_por = \$3/);
        assert.match(sql, /aprobado_en = NOW\(\)/);
        assert.match(sql, /u\.id = \$3 AND u\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /u\.activo = TRUE AND u\.rol IN \('secretaria', 'parroco'\)/);
        assert.match(sql, /FROM primera_comunion_detalles/);
        assert.doesNotMatch(sql.split('RETURNING')[1], /cifrad|hmac|documento|correo/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.aprobarInscripcion(client, 1, 9, 3), fila);
    assert.equal(consultas, 1);
});

test('lectura o aprobación sin coincidencias devuelve null y los fallos se propagan', async () => {
    const repo = new PrimeraComunionRepository({});
    const vacio = { query: async () => ({ rows: [] }) };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(vacio, 1, 9), null);
    assert.equal(await repo.aprobarInscripcion(vacio, 1, 9, 3), null);
    const error = new Error('Fallo de persistencia');
    const fallido = { query: async () => { throw error; } };
    await assert.rejects(repo.bloquearInscripcionParaAprobacion(fallido, 1, 9), e => e === error);
    await assert.rejects(repo.aprobarInscripcion(fallido, 1, 9, 3), e => e === error);
});
