import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionService } from '../src/modules/cursillos/primera-comunion/primera-comunion.service.js';

test('Primera Comunión registra correo en la transacción y envía solo después del COMMIT', async () => {
    for (const falla of [false, 'registro', 'commit']) {
        const eventos = []; const client = {};
        const service = new PrimeraComunionService({ enTransaccion: async fn => {
            eventos.push('BEGIN');
            try {
                const resultado = await fn(client);
                if (falla === 'commit') throw new Error('commit privado');
                eventos.push('COMMIT'); return resultado;
            } catch(e) { eventos.push('ROLLBACK'); throw e; }
        } }, {
            bloquearInscripcionParaAprobacion: async () => ({ estado: 'PENDIENTE_APROBACION' }),
            aprobarInscripcion: async () => ({ id: '9', estado: 'APROBADA' })
        }, null, undefined, {
            registrar: async (c,p,id) => {
                assert.deepEqual([c,p,id], [client,1,9]); eventos.push('REGISTRAR');
                if (falla === 'registro') throw new Error('SQL privado');
            },
            enviarPendiente: async (p,id) => {
                assert.deepEqual([p,id],[1,9]); eventos.push('SMTP'); return { estado: 'FALLIDA' };
            }
        });
        const operacion = service.aprobarInscripcion({ id:3,parroquiaId:1,role:'secretaria' },9);
        if (falla) {
            await assert.rejects(operacion,e=>e.code==='ENROLLMENT_APPROVAL_FAILED');
            assert.deepEqual(eventos,['BEGIN','REGISTRAR','ROLLBACK']);
        } else {
            const respuesta = await operacion;
            assert.equal(respuesta.estado,'APROBADA');
            assert.equal(respuesta.correo.estado,'FALLIDA');
            assert.deepEqual(eventos,['BEGIN','REGISTRAR','COMMIT','SMTP']);
        }
    }
});

test('aprobación ya existente no crea una nueva notificación ni altera auditoría', async () => {
    const auditoria = { id:'9',estado:'APROBADA',aprobado_por:'3',aprobado_en:'2026-12-17' };
    const service = new PrimeraComunionService({ enTransaccion: fn => fn({}) }, {
        bloquearInscripcionParaAprobacion: async () => auditoria,
        aprobarInscripcion: () => assert.fail('No volver a aprobar')
    }, null, undefined, {
        registrar: () => assert.fail('No duplicar notificación'),
        enviarPendiente: async () => ({ estado:'ENVIADA' })
    });
    const respuesta = await service.aprobarInscripcion({id:3,parroquiaId:1,role:'parroco'},9);
    assert.equal(respuesta.yaAprobada,true);
    assert.equal(respuesta.aprobadoEn,auditoria.aprobado_en);
    assert.equal(respuesta.correo.estado,'ENVIADA');
});
