import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionesCursillosService } from '../src/modules/cursillos/shared/confirmaciones.service.js';
import { BautismoService } from '../src/modules/cursillos/bautismo/bautismo.service.js';

function escenario({ estado = 'PENDIENTE', resultado = { estado: 'ENVIADA', mensajeId: 'TEST' },
    reclamo = true, falloGuardar = false } = {}) {
    const eventos = []; let token;
    const repo = {
        obtenerConfirmacion: async () => estado ? { id: 5, estado } : null,
        obtenerDatosConfirmacion: async () => ({ correo: 'prueba@example.com' }),
        iniciarIntento: async (p, id, recibido) => {
            assert.deepEqual([p, id], [1, 5]); token = recibido;
            assert.match(token, /^[0-9a-f-]{36}$/); eventos.push('RECLAMAR');
            return reclamo ? { id: 5 } : null;
        },
        finalizarIntento: async (p, id, recibido, datos) => {
            assert.deepEqual([p, id, recibido], [1, 5, token]);
            assert.deepEqual(datos, resultado); eventos.push('RESULTADO');
            if (falloGuardar) throw new Error('privado');
            return { estado: datos.estado, error_codigo: datos.errorCodigo };
        }
    };
    const service = new ConfirmacionesCursillosService(repo, {
        enviarConfirmacion: async () => { eventos.push('SMTP'); return resultado; }
    });
    return { service, eventos };
}

test('envío reclama un intento antes de SMTP y registra éxito o fallo sin devolver datos personales', async () => {
    for (const resultado of [{ estado: 'ENVIADA', mensajeId: 'TEST' },
        { estado: 'FALLIDA', errorCodigo: 'SMTP_NOT_CONFIGURED' },
        { estado: 'INCIERTA', errorCodigo: 'SMTP_UNKNOWN_RESULT' }]) {
        const { service, eventos } = escenario({ resultado });
        const respuesta = await service.enviarPendiente(1, 9);
        assert.equal(respuesta.estado, resultado.estado);
        assert.deepEqual(eventos, ['RECLAMAR', 'SMTP', 'RESULTADO']);
        assert.doesNotMatch(JSON.stringify(respuesta), /prueba@example|TEST/);
    }
});

test('repetir aprobación no reenvía enviados, fallidos, inciertos ni envíos en curso', async () => {
    for (const estado of ['ENVIADA', 'FALLIDA', 'INCIERTA', 'ENVIANDO', null]) {
        const { service, eventos } = escenario({ estado });
        assert.equal((await service.enviarPendiente(1, 9)).estado, estado || 'NO_PROGRAMADA');
        assert.deepEqual(eventos, []);
    }
    const perdido = escenario({ reclamo: false });
    assert.equal((await perdido.service.enviarPendiente(1, 9)).estado, 'CONSULTAR');
    assert.deepEqual(perdido.eventos, ['RECLAMAR']);
});

test('fallo al guardar resultado SMTP exige consulta y no anuncia envío confirmado', async () => {
    const { service } = escenario({ falloGuardar: true });
    assert.equal((await service.enviarPendiente(1, 9)).estado, 'CONSULTAR');
});

test('aprobación registra confirmación antes de COMMIT y envía después; rollback no envía', async () => {
    for (const falla of [false, 'registro', 'commit']) {
        const eventos = []; const client = {};
        const service = new BautismoService({ enTransaccion: async fn => {
            eventos.push('BEGIN');
            try { const resultado = await fn(client);
                if (falla === 'commit') throw new Error('commit');
                eventos.push('COMMIT'); return resultado;
            } catch(e) { eventos.push('ROLLBACK'); throw e; }
        } }, {
            bloquearInscripcionParaAprobacion: async () => ({ estado: 'PENDIENTE_APROBACION' }),
            aprobarInscripcion: async () => ({ id: '9', estado: 'APROBADA' })
        }, null, undefined, {
            registrar: async (c,p,id) => {
                assert.deepEqual([c,p,id],[client,1,9]); eventos.push('REGISTRAR');
                if (falla === 'registro') throw new Error('SQL');
            },
            enviarPendiente: async () => { eventos.push('SMTP'); return { estado: 'FALLIDA' }; }
        });
        const operacion = service.aprobarInscripcion({ id: 3, parroquiaId: 1, role: 'secretaria' }, 9);
        if (falla) {
            await assert.rejects(operacion, e => e.code === 'ENROLLMENT_APPROVAL_FAILED');
            assert.deepEqual(eventos, ['BEGIN','REGISTRAR','ROLLBACK']);
        } else {
            const respuesta = await operacion;
            assert.equal(respuesta.estado, 'APROBADA');
            assert.equal(respuesta.correo.estado, 'FALLIDA');
            assert.deepEqual(eventos, ['BEGIN','REGISTRAR','COMMIT','SMTP']);
        }
    }
});
