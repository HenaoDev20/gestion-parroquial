import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioRepository } from '../src/modules/cursillos/matrimonio/matrimonio.repository.js';

test('bloqueo matrimonial usa client transaccional, parroquia y tipo sin consultar datos personales', async () => {
    const repo = new MatrimonioRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'PENDIENTE_APROBACION' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'MATRIMONIO'/);
        assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /FOR UPDATE OF i/);
        assert.doesNotMatch(sql, /cifrad|hmac|nombre_completo|correo/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(client, 1, 9), fila);
});

test('aprobación matrimonial requiere ambas personas, estado pendiente y aprobador activo de la parroquia', async () => {
    const repo = new MatrimonioRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'APROBADA' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9, 3]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2/);
        assert.match(sql, /c\.codigo = 'MATRIMONIO'/);
        assert.match(sql, /i\.estado = 'PENDIENTE_APROBACION'/);
        assert.match(sql, /i\.aprobado_por IS NULL AND i\.aprobado_en IS NULL/);
        assert.match(sql, /aprobado_por = \$3/);
        assert.match(sql, /aprobado_en = NOW\(\)/);
        assert.match(sql, /FROM matrimonio_detalles/);
        assert.equal((sql.match(/FROM matrimonio_contrayentes/g) || []).length, 2);
        for (const posicion of [1, 2]) assert.ok(sql.includes(`p.parroquia_id = i.parroquia_id AND p.posicion = ${posicion}`));
        assert.match(sql, /u\.id = \$3 AND u\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /u\.activo = TRUE AND u\.rol IN \('secretaria', 'parroco'\)/);
        assert.doesNotMatch(sql.split('RETURNING')[1], /cifrad|hmac|cedula|correo/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.aprobarInscripcion(client, 1, 9, 3), fila);
});

test('sin coincidencias devuelve null y los fallos permiten revertir la transacción', async () => {
    const repo = new MatrimonioRepository({});
    const vacio = { query: async () => ({ rows: [] }) };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(vacio, 1, 9), null);
    assert.equal(await repo.aprobarInscripcion(vacio, 1, 9, 3), null);
    const fallo = new Error('Fallo ficticio');
    const client = { query: async () => { throw fallo; } };
    await assert.rejects(repo.bloquearInscripcionParaAprobacion(client, 1, 9), e => e === fallo);
    await assert.rejects(repo.aprobarInscripcion(client, 1, 9, 3), e => e === fallo);
});
