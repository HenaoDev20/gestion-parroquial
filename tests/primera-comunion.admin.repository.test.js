import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionRepository } from '../src/modules/cursillos/primera-comunion/primera-comunion.repository.js';

test('listado administrativo limita parroquia y cursillo, parametriza filtros y no carga datos protegidos', async () => {
    const filas = [{ id: '9', nombre_nino: 'Ana Prueba' }];
    const repo = new PrimeraComunionRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 8, 'PENDIENTE_APROBACION', 20, 40]);
        assert.match(sql, /i\.parroquia_id = \$1 AND c\.codigo = 'PRIMERA_COMUNION'/);
        assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
        assert.match(sql, /COALESCE\(i\.correo_contacto, u\.correo\)/);
        assert.match(sql, /ORDER BY i\.creado_en DESC, i\.id DESC/);
        assert.doesNotMatch(sql.split('FROM cursillo_inscripciones')[0], /cifrad|hmac|nacimiento|telefono/);
        assert.doesNotMatch(sql, /c\.activo =|g\.estado =/);
        return { rows: filas };
    } });
    assert.equal(await repo.listarInscripcionesAdministracion(1, {
        grupoId: 8, estado: 'PENDIENTE_APROBACION', limite: 20, offset: 40
    }), filas);
});

test('listado sin filtros admite resultado vacío y paginación predeterminada', async () => {
    const repo = new PrimeraComunionRepository({ query: async (_sql, params) => {
        assert.deepEqual(params, [1, null, null, 50, 0]); return { rows: [] };
    } });
    assert.deepEqual(await repo.listarInscripcionesAdministracion(1), []);
});

test('detalle mantiene sobres binarios y limita también los progenitores por parroquia', async () => {
    const sobre = Buffer.from('sobre ficticio');
    const detalle = { id: '9', documento_nino_cifrado: sobre, fecha_nacimiento_cifrada: sobre };
    const progenitores = [{ rol: 'MADRE', documento_cifrado: sobre }];
    let consultas = 0;
    const repo = new PrimeraComunionRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        if (++consultas === 1) {
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'PRIMERA_COMUNION'/);
            assert.match(sql, /d\.parroquia_id = i\.parroquia_id/);
            assert.doesNotMatch(sql, /hmac|password/);
            return { rows: [detalle] };
        }
        assert.match(sql, /parroquia_id = \$1 AND inscripcion_id = \$2/);
        return { rows: progenitores };
    } });
    const resultado = await repo.obtenerInscripcionAdministracion(1, 9);
    assert.deepEqual(resultado, { ...detalle, progenitores });
    assert.equal(resultado.documento_nino_cifrado, sobre);
    assert.equal(resultado.progenitores[0].documento_cifrado, sobre);
});

test('detalle ausente no consulta progenitores y detalle sin progenitores devuelve lista vacía', async () => {
    let consultas = 0;
    const ausente = new PrimeraComunionRepository({ query: async () => { consultas++; return { rows: [] }; } });
    assert.equal(await ausente.obtenerInscripcionAdministracion(2, 9), null);
    assert.equal(consultas, 1);
    consultas = 0;
    const vacio = new PrimeraComunionRepository({ query: async () => ({ rows: ++consultas === 1 ? [{ id: '9' }] : [] }) });
    assert.deepEqual(await vacio.obtenerInscripcionAdministracion(1, 9), { id: '9', progenitores: [] });
});

test('fallos de listado o detalle se propagan sin fabricar resultados', async () => {
    const error = new Error('Fallo de lectura');
    const repo = new PrimeraComunionRepository({ query: async () => { throw error; } });
    await assert.rejects(repo.listarInscripcionesAdministracion(1), e => e === error);
    await assert.rejects(repo.obtenerInscripcionAdministracion(1, 9), e => e === error);
    let consultas = 0;
    const progenitores = new PrimeraComunionRepository({ query: async () => {
        if (++consultas === 2) throw error; return { rows: [{ id: '9' }] };
    } });
    await assert.rejects(progenitores.obtenerInscripcionAdministracion(1, 9), e => e === error);
});
