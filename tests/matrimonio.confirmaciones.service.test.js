import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioConfirmacionesService } from '../src/modules/cursillos/matrimonio/matrimonio.confirmaciones.service.js';

function escenario({ estados = ['PENDIENTE', 'PENDIENTE'], fallo, resultado = { estado: 'ENVIADA', mensajeId: 'TEST' } } = {}) {
    const eventos = []; const tokens = new Map();
    const repo = {
        async crearConfirmaciones(...args) { eventos.push(['REGISTRAR', ...args]); return []; },
        async obtenerConfirmaciones(p, id) {
            assert.deepEqual([p, id], [1, 9]);
            if (fallo === 'consulta') throw new Error('privado');
            return estados.flatMap((estado, i) => estado ? [{ id: i + 5, posicion: i + 1, estado }] : []);
        },
        async obtenerDatosConfirmacion(p, id) {
            assert.equal(p, 1);
            if (id === 5 && fallo === 'datos') throw new Error('privado');
            return { correo: `${id}@example.com`, id };
        },
        async iniciarIntento(p, id, token) {
            assert.equal(p, 1); assert.match(token, /^[0-9a-f-]{36}$/);
            tokens.set(id, token); eventos.push(['RECLAMAR', id]);
            return fallo === 'reclamo' && id === 5 ? null : { id };
        },
        async finalizarIntento(p, id, token, datos) {
            assert.equal(p, 1); assert.equal(token, tokens.get(id)); eventos.push(['GUARDAR', id]);
            if (id === 5 && fallo === 'guardar') return null;
            return { estado: datos.estado, error_codigo: datos.errorCodigo };
        }
    };
    const correo = { async enviarConfirmacion(datos) {
        eventos.push(['SMTP', datos.id]);
        if (fallo === 'smtp' && datos.id === 5) throw new Error('destinatario y credenciales privados');
        return resultado;
    } };
    return { service: new MatrimonioConfirmacionesService(repo, correo), eventos };
}

test('programación utiliza el mismo client recibido de la aprobación sin enviar correos', async () => {
    const { service, eventos } = escenario(); const client = {};
    await service.registrar(client, 1, 9);
    assert.deepEqual(eventos, [['REGISTRAR', client, 1, 9]]);
});

test('cada correo se reclama, envía y guarda por separado sin exponer datos personales', async () => {
    const { service, eventos } = escenario();
    const resultados = await service.enviarPendientes(1, 9);
    assert.deepEqual(resultados, [{ posicion: 1, estado: 'ENVIADA' }, { posicion: 2, estado: 'ENVIADA' }]);
    assert.deepEqual(eventos, [['RECLAMAR', 5], ['SMTP', 5], ['GUARDAR', 5], ['RECLAMAR', 6], ['SMTP', 6], ['GUARDAR', 6]]);
    assert.doesNotMatch(JSON.stringify(resultados), /example.com|TEST/);
});

test('estados procesados o no programados no provocan reenvío', async () => {
    for (const estado of ['ENVIADA', 'FALLIDA', 'INCIERTA', 'ENVIANDO', null]) {
        const { service, eventos } = escenario({ estados: [estado, estado] });
        assert.deepEqual(await service.enviarPendientes(1, 9), [1, 2].map(posicion => ({ posicion, estado: estado || 'NO_PROGRAMADA' })));
        assert.deepEqual(eventos, []);
    }
});

test('fallo de un correo conserva su resultado y permite procesar el segundo', async () => {
    for (const [fallo, estado] of [['datos', 'CONSULTAR'], ['reclamo', 'CONSULTAR'], ['guardar', 'CONSULTAR'], ['smtp', 'INCIERTA']]) {
        const { service } = escenario({ fallo });
        const resultados = await service.enviarPendientes(1, 9);
        assert.equal(resultados[0].estado, estado);
        assert.equal(resultados[1].estado, 'ENVIADA');
        assert.doesNotMatch(JSON.stringify(resultados), /credenciales|example.com|privado/);
    }
});

test('fallo al consultar no anuncia éxito y un resultado de transporte inválido queda incierto', async () => {
    const consulta = escenario({ fallo: 'consulta' });
    assert.ok((await consulta.service.enviarPendientes(1, 9)).every(r => r.estado === 'CONSULTAR'));
    assert.deepEqual(consulta.eventos, []);
    // Usar una respuesta explícitamente inválida para el transporte.
    const otro = escenario({ resultado: { estado: 'OTRO' } });
    assert.ok((await otro.service.enviarPendientes(1, 9)).every(r => r.estado === 'INCIERTA'));
});
