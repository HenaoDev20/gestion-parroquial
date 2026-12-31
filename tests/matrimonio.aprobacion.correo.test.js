import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioService } from '../src/modules/cursillos/matrimonio/matrimonio.service.js';
import { MatrimonioConfirmacionesService } from '../src/modules/cursillos/matrimonio/matrimonio.confirmaciones.service.js';
import { MatrimonioController } from '../src/modules/cursillos/matrimonio/matrimonio.controller.js';

const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
function escenario(fallo) {
    const eventos = []; const client = {}; const estados = new Map(); let aprobada = false;
    const confirmaciones = new MatrimonioConfirmacionesService({
        async crearConfirmaciones(c, p, id) {
            assert.deepEqual([c, p, id], [client, 1, 9]); eventos.push('PROGRAMAR');
            if (fallo === 'programar') throw new Error('SQL privado');
            estados.set(5, 'PENDIENTE'); estados.set(6, 'PENDIENTE');
        },
        async obtenerConfirmaciones() { return [...estados].map(([id, estado]) => ({ id, posicion: id - 4, estado })); },
        async obtenerDatosConfirmacion(p, id) { return { id, correo: `${id}@example.com` }; },
        async iniciarIntento(p, id) { estados.set(id, 'ENVIANDO'); return { id }; },
        async finalizarIntento(p, id, token, resultado) { estados.set(id, resultado.estado); return { estado: resultado.estado }; }
    }, { async enviarConfirmacion(datos) {
        assert.equal(eventos.includes('COMMIT'), true);
        eventos.push(`SMTP_${datos.id}`);
        return { estado: datos.id === 5 && fallo === 'smtp' ? 'FALLIDA' : 'ENVIADA' };
    } });
    const service = new MatrimonioService({ async enTransaccion(fn) {
        eventos.push('BEGIN');
        try {
            const resultado = await fn(client);
            if (fallo === 'commit') throw new Error('SQL privado');
            eventos.push('COMMIT'); aprobada = true; return resultado;
        } catch (e) { eventos.push('ROLLBACK'); throw e; }
    } }, {
        async bloquearInscripcionParaAprobacion() { return { id: 9, estado: aprobada ? 'APROBADA' : 'PENDIENTE_APROBACION' }; },
        async aprobarInscripcion() { eventos.push('APROBAR'); return { id: 9, estado: 'APROBADA' }; }
    }, null, undefined, confirmaciones);
    return { service, eventos };
}

test('aprobación programa ambos destinatarios antes del COMMIT y los envía después sin duplicarlos al repetir', async () => {
    const { service, eventos } = escenario();
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.deepEqual(eventos, ['BEGIN', 'APROBAR', 'PROGRAMAR', 'COMMIT', 'SMTP_5', 'SMTP_6']);
    assert.deepEqual(resultado.correos, [{ posicion: 1, estado: 'ENVIADA' }, { posicion: 2, estado: 'ENVIADA' }]);
    await service.aprobarInscripcion(user, 9);
    assert.equal(eventos.filter(e => e.startsWith('SMTP')).length, 2);
    assert.equal(eventos.filter(e => e === 'PROGRAMAR').length, 1);
});

test('fallo de un correo no revierte aprobación ni impide el segundo', async () => {
    const { service, eventos } = escenario('smtp');
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.estado, 'APROBADA');
    assert.deepEqual(resultado.correos, [{ posicion: 1, estado: 'FALLIDA' }, { posicion: 2, estado: 'ENVIADA' }]);
    assert.ok(!eventos.includes('ROLLBACK'));
});

test('fallo al programar o confirmar transacción impide todos los envíos', async () => {
    for (const fallo of ['programar', 'commit']) {
        const { service, eventos } = escenario(fallo);
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.code === 'ENROLLMENT_APPROVAL_FAILED');
        assert.equal(eventos.at(-1), 'ROLLBACK');
        assert.ok(!eventos.some(e => e.startsWith('SMTP')));
    }
});

test('Controller devuelve estados individuales sin destinatarios ni promesas de entrega', async () => {
    let respuesta;
    const controller = new MatrimonioController({ aprobarInscripcion: async () => ({ id: 9, estado: 'APROBADA',
        correos: [{ posicion: 1, estado: 'ENVIADA', correo: 'privado@example.com' },
            { posicion: 2, estado: 'FALLIDA', errorCodigo: 'SMTP_REJECTED' }] }) });
    await controller.aprobarInscripcion({ user, params: { id: '9' } }, { set() {}, json(datos) { respuesta = datos; } });
    assert.deepEqual(respuesta.data.correos, [{ posicion: 1, estado: 'ENVIADA' },
        { posicion: 2, estado: 'FALLIDA', errorCodigo: 'SMTP_REJECTED' }]);
    assert.doesNotMatch(JSON.stringify(respuesta), /privado@example.com|entregado/);
});
