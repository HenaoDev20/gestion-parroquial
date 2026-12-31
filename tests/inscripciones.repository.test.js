import test from 'node:test';
import assert from 'node:assert/strict';
import { InscripcionesRepository } from '../src/modules/cursillos/shared/inscripciones.repository.js';

test('inscripción confirma todos los pasos en la misma conexión y libera al final', async () => {
    const eventos = [];
    const client = {
        query: async sql => { eventos.push(sql); },
        release: () => eventos.push('RELEASE')
    };
    const repository = new InscripcionesRepository({ connect: async () => client });
    const resultado = await repository.enTransaccion(async recibido => {
        assert.equal(recibido, client);
        await recibido.query('GUARDAR INSCRIPCION');
        await recibido.query('GUARDAR FORMULARIO');
        return { id: '7' };
    });
    assert.deepEqual(resultado, { id: '7' });
    assert.deepEqual(eventos, ['BEGIN', 'GUARDAR INSCRIPCION', 'GUARDAR FORMULARIO', 'COMMIT', 'RELEASE']);
});

test('fallo del formulario provoca rollback, no commit y conserva el error', async () => {
    const eventos = [];
    const fallo = new Error('Fallo de formulario');
    const client = { query: async sql => eventos.push(sql), release: () => eventos.push('RELEASE') };
    const repository = new InscripcionesRepository({ connect: async () => client });
    await assert.rejects(repository.enTransaccion(async recibido => {
        await recibido.query('GUARDAR INSCRIPCION');
        throw fallo;
    }), e => e === fallo);
    assert.deepEqual(eventos, ['BEGIN', 'GUARDAR INSCRIPCION', 'ROLLBACK', 'RELEASE']);
});

test('fallos de commit y rollback no se presentan como éxito ni impiden liberar', async () => {
    const fallo = new Error('COMMIT fallido');
    const eventos = [];
    const client = {
        query: async sql => {
            eventos.push(sql);
            if (sql === 'COMMIT') throw fallo;
            if (sql === 'ROLLBACK') throw new Error('Conexión perdida');
        },
        release: () => eventos.push('RELEASE')
    };
    const repository = new InscripcionesRepository({ connect: async () => client });
    await assert.rejects(repository.enTransaccion(async () => 'resultado'), e => e === fallo);
    assert.deepEqual(eventos, ['BEGIN', 'COMMIT', 'ROLLBACK', 'RELEASE']);
});

test('ocupación recibe estados explícitos y consultas conservan el ámbito parroquial', async () => {
    const llamadas = [];
    const client = { query: async (sql, params) => {
        llamadas.push({ sql, params });
        return { rows: sql.includes('COUNT') ? [{ cantidad: 3 }] : [] };
    } };
    const repository = new InscripcionesRepository({});
    assert.equal(await repository.bloquearGrupo(client, 1, 7, 'BAUTISMO'), null);
    assert.deepEqual(llamadas[0].params, [1, 7, 'BAUTISMO']);
    assert.match(llamadas[0].sql, /FOR UPDATE OF g/);
    const estados = ['PENDIENTE_DOCUMENTOS', 'APROBADA'];
    assert.equal(await repository.contarInscripciones(client, 1, 7, estados), 3);
    assert.deepEqual(llamadas[1].params, [1, 7, estados]);
});
