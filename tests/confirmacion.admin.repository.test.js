import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionRepository } from '../src/modules/cursillos/confirmacion/confirmacion.repository.js';

test('listado de Confirmación limita parroquia, cursillo y filtros sin seleccionar documentos', async () => {
    const filas = [{ id: '9', nombre_confirmando: 'Participante ficticio' }];
    const repo = new ConfirmacionRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 10, 'PENDIENTE_APROBACION', 20, 40]);
        assert.match(sql, /i\.parroquia_id = \$1 AND c\.codigo = 'CONFIRMACION'/);
        assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /COALESCE\(i\.correo_contacto, u\.correo\)/);
        assert.match(sql, /ORDER BY i\.creado_en DESC, i\.id DESC/);
        assert.doesNotMatch(sql.split('FROM cursillo_inscripciones')[0], /cifrad|hmac|edad|fecha_bautismo|celular/);
        assert.doesNotMatch(sql, /c\.activo =|g\.estado =/);
        return { rows: filas };
    } });
    assert.equal(await repo.listarInscripcionesAdministracion(1, {
        grupoId: 10, estado: 'PENDIENTE_APROBACION', limite: 20, offset: 40
    }), filas);
});

test('listado sin filtros usa paginación predeterminada y admite resultados vacíos', async () => {
    const repo = new ConfirmacionRepository({ query: async (_sql, params) => {
        assert.deepEqual(params, [1, null, null, 50, 0]); return { rows: [] };
    } });
    assert.deepEqual(await repo.listarInscripcionesAdministracion(1), []);
});

test('detalle conserva documentos binarios y consulta un padrino con la misma parroquia', async () => {
    const sobre = Buffer.from('sobre ficticio');
    const detalle = { id: '9', numero_documento_cifrado: sobre, fecha_bautismo_cifrada: sobre };
    const padrino = { rol: 'MADRINA', cedula_cifrada: sobre };
    let consultas = 0;
    const repo = new ConfirmacionRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        if (++consultas === 1) {
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'CONFIRMACION'/);
            assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
            assert.doesNotMatch(sql, /hmac|password/);
            return { rows: [detalle] };
        }
        assert.match(sql, /FROM confirmacion_padrinos/);
        assert.match(sql, /parroquia_id = \$1 AND inscripcion_id = \$2/);
        return { rows: [padrino] };
    } });
    const resultado = await repo.obtenerInscripcionAdministracion(1, 9);
    assert.deepEqual(resultado, { ...detalle, padrino });
    assert.equal(resultado.numero_documento_cifrado, sobre);
    assert.equal(resultado.padrino.cedula_cifrada, sobre);
});

test('detalle ausente no consulta padrino; un padrino ausente se representa con null', async () => {
    let consultas = 0;
    const ausente = new ConfirmacionRepository({ query: async () => { consultas++; return { rows: [] }; } });
    assert.equal(await ausente.obtenerInscripcionAdministracion(2, 9), null);
    assert.equal(consultas, 1);
    consultas = 0;
    const sinPadrino = new ConfirmacionRepository({ query: async () => ({ rows: ++consultas === 1 ? [{ id: '9' }] : [] }) });
    assert.deepEqual(await sinPadrino.obtenerInscripcionAdministracion(1, 9), { id: '9', padrino: null });
});

test('errores de listado o detalle se propagan sin fabricar resultados parciales', async () => {
    const fallo = new Error('Fallo de lectura');
    const repo = new ConfirmacionRepository({ query: async () => { throw fallo; } });
    await assert.rejects(repo.listarInscripcionesAdministracion(1), e => e === fallo);
    await assert.rejects(repo.obtenerInscripcionAdministracion(1, 9), e => e === fallo);
    let consultas = 0;
    const padrino = new ConfirmacionRepository({ query: async () => {
        if (++consultas === 2) throw fallo; return { rows: [{ id: '9' }] };
    } });
    await assert.rejects(padrino.obtenerInscripcionAdministracion(1, 9), e => e === fallo);
});
