import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoRepository } from '../src/modules/cursillos/bautismo/bautismo.repository.js';

test('aprobación usa el client transaccional y limita parroquia, cursillo, estado y aprobador', async () => {
    const fila = { id: '9', grupo_id: '7', radicado: 'TEST', estado: 'APROBADA',
        aprobado_por: '3', aprobado_en: new Date() };
    const repo = new BautismoRepository({ query() { assert.fail('No usar pool dentro de la transacción'); } });
    let llamadas = 0;
    const client = { query: async (sql, params) => {
        llamadas++;
        assert.deepEqual(params, [1, 9, 3]);
        assert.match(sql, /UPDATE cursillo_inscripciones AS i/);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2/);
        assert.match(sql, /c\.codigo = 'BAUTISMO'/);
        assert.match(sql, /i\.estado = 'PENDIENTE_APROBACION'/);
        assert.match(sql, /aprobado_por = \$3/);
        assert.match(sql, /aprobado_en = NOW\(\)/);
        assert.match(sql, /i\.aprobado_por IS NULL AND i\.aprobado_en IS NULL/);
        assert.match(sql, /b\.inscripcion_id = i\.id AND b\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /u\.id = \$3 AND u\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /u\.activo = TRUE AND u\.rol IN \('secretaria', 'parroco'\)/);
        assert.doesNotMatch(sql.split('RETURNING')[1], /cifrad|hmac|nombre_nino|correo|cedula/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.aprobarInscripcion(client, 1, 9, 3), fila);
    assert.equal(llamadas, 1);
});

test('aprobación sin fila elegible devuelve null y no inventa una confirmación', async () => {
    const repo = new BautismoRepository({});
    assert.equal(await repo.aprobarInscripcion({ query: async () => ({ rows: [] }) }, 1, 9, 3), null);
});

test('aprobación propaga fallos al coordinador para revertir la transacción', async () => {
    const repo = new BautismoRepository({});
    const fallo = new Error('Error de persistencia');
    await assert.rejects(repo.aprobarInscripcion({ query: async () => { throw fallo; } }, 1, 9, 3),
        error => error === fallo);
});
