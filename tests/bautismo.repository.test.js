import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoRepository } from '../src/modules/cursillos/bautismo/bautismo.repository.js';

test('detalle administrativo limita inscripción y familiares a la parroquia y conserva BYTEA', async () => {
    const consultas = [];
    const sobre = Buffer.from('sobre ficticio');
    const detalle = { id: '9', nuip_cifrado: sobre, fecha_nacimiento_cifrada: sobre };
    const familiares = [{ id: '2', rol: 'MADRE', cedula_cifrada: sobre }];
    const repo = new BautismoRepository({ query: async (sql, params) => {
        consultas.push({ sql, params });
        return { rows: consultas.length === 1 ? [detalle] : familiares };
    } });
    const resultado = await repo.obtenerInscripcionAdministracion(1, '9');
    assert.deepEqual(resultado, { ...detalle, familiares });
    assert.equal(resultado.nuip_cifrado, sobre);
    assert.equal(resultado.familiares[0].cedula_cifrada, sobre);
    assert.deepEqual(consultas.map(c => c.params), [[1, '9'], [1, '9']]);
    assert.match(consultas[0].sql, /i\.parroquia_id = \$1 AND i\.id = \$2/);
    assert.match(consultas[0].sql, /c\.codigo = 'BAUTISMO'/);
    assert.match(consultas[0].sql, /b\.parroquia_id = i\.parroquia_id/);
    assert.match(consultas[1].sql, /parroquia_id = \$1 AND inscripcion_id = \$2/);
    assert.doesNotMatch(consultas[0].sql, /nuip_hmac|password|c\.activo = TRUE|g\.estado =/);
});

test('detalle inexistente no consulta familiares y devuelve null', async () => {
    let llamadas = 0;
    const repo = new BautismoRepository({ query: async () => { llamadas++; return { rows: [] }; } });
    assert.equal(await repo.obtenerInscripcionAdministracion(2, '9'), null);
    assert.equal(llamadas, 1);
});

test('detalle sin familiares devuelve lista vacía y los errores de lectura se propagan', async () => {
    let llamadas = 0;
    const repo = new BautismoRepository({ query: async () => ({ rows: ++llamadas === 1 ? [{ id: '9' }] : [] }) });
    assert.deepEqual(await repo.obtenerInscripcionAdministracion(1, '9'), { id: '9', familiares: [] });
    for (const fallaEn of [1, 2]) {
        let consulta = 0;
        const fallo = new Error('Fallo de lectura');
        const fallido = new BautismoRepository({ query: async () => {
            if (++consulta === fallaEn) throw fallo;
            return { rows: [{ id: '9' }] };
        } });
        await assert.rejects(fallido.obtenerInscripcionAdministracion(1, '9'), error => error === fallo);
    }
});

test('listado administrativo parametriza ámbito, filtros y paginación', async () => {
    let consulta;
    const filas = [{ id: '7', estado: 'PENDIENTE_DOCUMENTOS', correo_contacto: 'prueba@example.com' }];
    const repo = new BautismoRepository({ query: async (sql, params) => {
        consulta = { sql, params }; return { rows: filas };
    } });
    assert.equal(await repo.listarInscripcionesAdministracion(1, {
        grupoId: 3, estado: 'PENDIENTE_DOCUMENTOS', limite: 20, offset: 40
    }), filas);
    assert.deepEqual(consulta.params, [1, 3, 'PENDIENTE_DOCUMENTOS', 20, 40]);
    assert.match(consulta.sql, /i\.parroquia_id = \$1/);
    assert.match(consulta.sql, /c\.codigo = 'BAUTISMO'/);
    assert.match(consulta.sql, /b\.parroquia_id = i\.parroquia_id/);
    assert.match(consulta.sql, /LEFT JOIN usuarios/);
    assert.match(consulta.sql, /COALESCE\(i\.correo_contacto, u\.correo\)/);
    const proyeccion = consulta.sql.split('FROM cursillo_inscripciones')[0];
    assert.doesNotMatch(proyeccion, /nuip|cifrad|hmac|nacimiento|password/);
    assert.doesNotMatch(consulta.sql, /c\.activo = TRUE|g\.estado =/);
});

test('listado administrativo sin filtros retorna lista vacía y limita a 50 registros', async () => {
    const repo = new BautismoRepository({ query: async (_sql, params) => {
        assert.deepEqual(params, [1, null, null, 50, 0]); return { rows: [] };
    } });
    assert.deepEqual(await repo.listarInscripcionesAdministracion(1), []);
});

test('listado administrativo propaga errores de lectura', async () => {
    const fallo = new Error('Fallo de conexión');
    const repo = new BautismoRepository({ query: async () => { throw fallo; } });
    await assert.rejects(repo.listarInscripcionesAdministracion(1), error => error === fallo);
});
