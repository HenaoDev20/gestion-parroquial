import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioRepository } from '../src/modules/cursillos/matrimonio/matrimonio.repository.js';

test('Matrimonio comprueba duplicados por documento, parroquia, grupo y estados sin restringir posición', async () => {
    const repo = new MatrimonioRepository();
    const hmac = Buffer.alloc(32, 1);
    const estados = ['PENDIENTE_APROBACION', 'APROBADA'];
    for (const rowCount of [0, 1]) {
        const client = { query: async (sql, params) => {
            assert.deepEqual(params, [1, 7, hmac, estados]);
            assert.match(sql, /i\.parroquia_id = p\.parroquia_id/);
            assert.match(sql, /i\.parroquia_id = \$1 AND i\.grupo_id = \$2/);
            assert.match(sql, /p\.cedula_hmac = \$3/);
            assert.match(sql, /i\.estado = ANY\(\$4::varchar\[\]\)/);
            assert.doesNotMatch(sql, /posicion/);
            return { rowCount };
        } };
        assert.equal(await repo.existeInscripcionActiva(client, 1, 7, hmac, estados), rowCount === 1);
    }
});

test('fecha final pertenece a un grupo matrimonial de la parroquia y se devuelve como fecha calendario', async () => {
    const repo = new MatrimonioRepository();
    for (const rows of [[], [{ fecha_fin: '2027-02-20' }]]) {
        const client = { query: async (sql, params) => {
            assert.deepEqual(params, [1, 7]);
            assert.match(sql, /g\.fecha_fin::text/);
            assert.match(sql, /c\.parroquia_id = g\.parroquia_id/);
            assert.match(sql, /g\.parroquia_id = \$1 AND g\.id = \$2 AND c\.codigo = 'MATRIMONIO'/);
            return { rows };
        } };
        assert.equal(await repo.obtenerFechaFinGrupo(client, 1, 7), rows[0]?.fecha_fin ?? null);
    }
});

test('detalle guarda únicamente campos previstos usando identidades proporcionadas por el Service', async () => {
    const resultado = { inscripcion_id: '9' };
    const client = { query: async (sql, params) => {
        assert.deepEqual(params, [9, 1, '2027-03-01', 'Parroquia ficticia']);
        assert.equal(sql.split('RETURNING')[1].trim(), 'inscripcion_id');
        return { rows: [resultado] };
    } };
    assert.equal(await new MatrimonioRepository().crearDetalle(client, 1, 9, {
        fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia',
        parroquiaId: 999, inscripcionId: 999, estado: 'APROBADA'
    }), resultado);
});

test('ambos contrayentes usan el mismo client con cédulas protegidas y respuesta mínima', async () => {
    const repo = new MatrimonioRepository();
    for (const posicion of [1, 2]) {
        const cifrado = Buffer.from('sobre ficticio'); const hmac = Buffer.alloc(32, posicion);
        const client = { query: async (sql, params) => {
            assert.deepEqual(params, [9, 1, posicion, 'Persona Prueba', cifrado, hmac, 'TEST', '3000000000', 'prueba@example.com']);
            assert.equal(sql.split('RETURNING')[1].trim(), 'inscripcion_id, posicion');
            return { rows: [{ inscripcion_id: '9', posicion }] };
        } };
        assert.deepEqual(await repo.crearContrayente(client, 1, 9, {
            posicion, nombreCompleto: 'Persona Prueba', cedulaCifrada: cifrado, cedulaHmac: hmac,
            versionClave: 'TEST', celular: '3000000000', correo: 'prueba@example.com'
        }), { inscripcion_id: '9', posicion });
    }
});

test('errores de persistencia llegan al coordinador transaccional sin simular éxito', async () => {
    const repo = new MatrimonioRepository(); const fallo = new Error('SQL ficticio');
    const client = { query: async () => { throw fallo; } };
    for (const operacion of [() => repo.crearDetalle(client, 1, 9, {}),
        () => repo.crearContrayente(client, 1, 9, {}),
        () => repo.obtenerFechaFinGrupo(client, 1, 7),
        () => repo.existeInscripcionActiva(client, 1, 7, Buffer.alloc(32), [])]) {
        await assert.rejects(operacion(), e => e === fallo);
    }
});
