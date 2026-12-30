import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionRepository } from '../src/modules/cursillos/confirmacion/confirmacion.repository.js';

test('lectura de aprobación de Confirmación usa client transaccional y bloquea la inscripción por parroquia', async () => {
    const repo = new ConfirmacionRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'PENDIENTE_APROBACION' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'CONFIRMACION'/);
        assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /FOR UPDATE OF i/);
        assert.doesNotMatch(sql, /cifrad|hmac|nombre_confirmando|correo_contacto/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(client, 1, 9), fila);
});

test('aprobación limita cursillo, estado, parroquia y aprobador y guarda auditoría sin sobrescribir', async () => {
    const repo = new ConfirmacionRepository({ query() { assert.fail('No usar pool'); } });
    const fila = { id: '9', estado: 'APROBADA', aprobado_por: '3' };
    let consultas = 0;
    const client = { query: async (sql, params) => {
        consultas++;
        assert.deepEqual(params, [1, 9, 3]);
        assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2/);
        assert.match(sql, /c\.codigo = 'CONFIRMACION'/);
        assert.match(sql, /i\.estado = 'PENDIENTE_APROBACION'/);
        assert.match(sql, /i\.aprobado_por IS NULL AND i\.aprobado_en IS NULL/);
        assert.match(sql, /aprobado_por = \$3/);
        assert.match(sql, /aprobado_en = NOW\(\)/);
        assert.match(sql, /u\.id = \$3 AND u\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /u\.activo = TRUE AND u\.rol IN \('secretaria', 'parroco'\)/);
        assert.match(sql, /FROM confirmacion_detalles/);
        assert.match(sql, /p\.inscripcion_id = i\.id AND p\.parroquia_id = i\.parroquia_id/);
        assert.doesNotMatch(sql.split('RETURNING')[1], /cifrad|hmac|documento|correo/);
        return { rows: [fila] };
    } };
    assert.equal(await repo.aprobarInscripcion(client, 1, 9, 3), fila);
    assert.equal(consultas, 1);
});

test('sin coincidencias devuelve null y los fallos se propagan para revertir la transacción', async () => {
    const repo = new ConfirmacionRepository({});
    const vacio = { query: async () => ({ rows: [] }) };
    assert.equal(await repo.bloquearInscripcionParaAprobacion(vacio, 1, 9), null);
    assert.equal(await repo.aprobarInscripcion(vacio, 1, 9, 3), null);
    const fallo = new Error('Fallo de persistencia');
    const fallido = { query: async () => { throw fallo; } };
    await assert.rejects(repo.bloquearInscripcionParaAprobacion(fallido, 1, 9), e => e === fallo);
    await assert.rejects(repo.aprobarInscripcion(fallido, 1, 9, 3), e => e === fallo);
});
