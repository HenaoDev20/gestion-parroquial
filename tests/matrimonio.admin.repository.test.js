import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioRepository } from '../src/modules/cursillos/matrimonio/matrimonio.repository.js';

test('listado matrimonial limita parroquia, tipo y filtros y une ambas posiciones sin multiplicar parejas', async () => {
    const filas = [{ id: '9', nombre_contrayente_1: 'Ana Prueba', nombre_contrayente_2: 'Luis Prueba' }];
    const repo = new MatrimonioRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 7, 'PENDIENTE_APROBACION', 20, 40]);
        assert.match(sql, /i\.parroquia_id = \$1 AND c\.codigo = 'MATRIMONIO'/);
        for (const alias of ['g', 'd', 'p1', 'p2']) assert.ok(sql.includes(`${alias}.parroquia_id = i.parroquia_id`));
        assert.match(sql, /c\.parroquia_id = g\.parroquia_id/);
        assert.match(sql, /p1\.posicion = 1/);
        assert.match(sql, /p2\.posicion = 2/);
        assert.match(sql, /\(\$2::bigint IS NULL OR i\.grupo_id = \$2\)/);
        assert.match(sql, /\(\$3::varchar IS NULL OR i\.estado = \$3\)/);
        assert.match(sql, /ORDER BY i\.creado_en DESC, i\.id DESC/);
        assert.match(sql, /LIMIT \$4 OFFSET \$5/);
        assert.match(sql, /d\.fecha_probable_boda::text/);
        assert.doesNotMatch(sql, /cedula|hmac|version_clave|celular/);
        assert.doesNotMatch(sql, /c\.activo =|g\.estado =/);
        return { rows: filas };
    } });
    assert.equal(await repo.listarInscripcionesAdministracion(1, {
        grupoId: 7, estado: 'PENDIENTE_APROBACION', limite: 20, offset: 40
    }), filas);
});

test('listado sin filtros usa paginación predeterminada y admite resultados vacíos', async () => {
    const repo = new MatrimonioRepository({ query: async (_sql, params) => {
        assert.deepEqual(params, [2, null, null, 50, 0]); return { rows: [] };
    } });
    assert.deepEqual(await repo.listarInscripcionesAdministracion(2), []);
});

test('fallo de lectura se propaga sin presentarlo como un listado vacío', async () => {
    const fallo = new Error('Fallo ficticio');
    const repo = new MatrimonioRepository({ query: async () => { throw fallo; } });
    await assert.rejects(repo.listarInscripcionesAdministracion(1), error => error === fallo);
});

test('detalle limita parroquia y tipo y recupera contrayentes ordenados sin consultar HMAC', async () => {
    const sobre = Buffer.from('sobre ficticio');
    const detalle = { id: '9', fecha_probable_boda: '2027-03-01', parroquia_boda: 'Parroquia ficticia' };
    const personas = [1, 2].map(posicion => ({ posicion, nombre_completo: 'Persona Prueba',
        cedula_cifrada: sobre, version_clave: 'TEST', celular: '3000000000', correo: 'prueba@example.com' }));
    let consultas = 0;
    const repo = new MatrimonioRepository({ query: async (sql, params) => {
        assert.deepEqual(params, [1, 9]);
        assert.doesNotMatch(sql, /hmac|password/);
        if (++consultas === 1) {
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.id = \$2 AND c\.codigo = 'MATRIMONIO'/);
            for (const alias of ['g', 'd']) assert.ok(sql.includes(`${alias}.parroquia_id = i.parroquia_id`));
            assert.match(sql, /c\.parroquia_id = g\.parroquia_id/);
            assert.match(sql, /fecha_probable_boda::text/);
            assert.doesNotMatch(sql, /c\.activo =|g\.estado =/);
            return { rows: [detalle] };
        }
        assert.match(sql, /FROM matrimonio_contrayentes/);
        assert.match(sql, /parroquia_id = \$1 AND inscripcion_id = \$2/);
        assert.match(sql, /ORDER BY posicion/);
        return { rows: personas };
    } });
    const resultado = await repo.obtenerInscripcionAdministracion(1, 9);
    assert.deepEqual(resultado, { ...detalle, contrayentes: personas });
    assert.equal(resultado.contrayentes[0].cedula_cifrada, sobre);
    assert.equal(consultas, 2);
});

test('detalle ausente no consulta personas y detalle incompleto conserva el array vacío', async () => {
    let consultas = 0;
    const ausente = new MatrimonioRepository({ query: async () => { consultas++; return { rows: [] }; } });
    assert.equal(await ausente.obtenerInscripcionAdministracion(2, 9), null);
    assert.equal(consultas, 1);
    consultas = 0;
    const incompleto = new MatrimonioRepository({ query: async () => ({ rows: ++consultas === 1 ? [{ id: '9' }] : [] }) });
    assert.deepEqual(await incompleto.obtenerInscripcionAdministracion(1, 9), { id: '9', contrayentes: [] });
});

test('fallos en cualquiera de las consultas de detalle no devuelven un formulario parcial', async () => {
    const fallo = new Error('Fallo ficticio');
    for (const consultaFallida of [1, 2]) {
        let consultas = 0;
        const repo = new MatrimonioRepository({ query: async () => {
            if (++consultas === consultaFallida) throw fallo;
            return { rows: [{ id: '9' }] };
        } });
        await assert.rejects(repo.obtenerInscripcionAdministracion(1, 9), error => error === fallo);
    }
});
