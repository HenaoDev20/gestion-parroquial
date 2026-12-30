import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionService } from '../src/modules/cursillos/confirmacion/confirmacion.service.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario({ estado = 'PENDIENTE_APROBACION', ausente = false, conflicto = false, fallo,
    notificaciones = false, estadoCorreo = 'ENVIADA' } = {}) {
    const eventos = []; const client = {};
    const fila = { id: '9', grupo_id: '10', radicado: 'CUR-CONF-2026-00009', estado: 'APROBADA',
        aprobado_por: '4', aprobado_en: new Date('2026-12-29T14:00:00Z') };
    const service = new ConfirmacionService({ enTransaccion: async fn => {
        eventos.push('BEGIN');
        try {
            const resultado = await fn(client);
            if (fallo === 'commit') throw new Error('SQL privado');
            eventos.push('COMMIT'); return resultado;
        } catch(e) { eventos.push('ROLLBACK'); throw e; }
    } }, {
        bloquearInscripcionParaAprobacion: async (...args) => {
            assert.deepEqual(args, [client, 1, 9]); eventos.push('BLOQUEAR');
            if (fallo === 'lectura') throw new Error('SQL privado');
            return ausente ? null : { ...fila, estado };
        },
        aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [client, 1, 9, 3]); eventos.push('APROBAR');
            if (fallo === 'escritura') throw new Error('SQL privado');
            return conflicto ? null : { ...fila, aprobado_por: '3' };
        }
    }, null, undefined, notificaciones ? {
        registrar: async (...args) => {
            assert.deepEqual(args, [client, 1, 9]); eventos.push('REGISTRAR_CORREO');
            if (fallo === 'notificacion') throw new Error('SQL privado');
        },
        enviarPendiente: async (...args) => {
            assert.deepEqual(args, [1, 9]); eventos.push('ENVIAR_CORREO');
            return { estado: estadoCorreo };
        }
    } : null);
    return { service, eventos, fila };
}

test('Confirmación aprueba con identidad de sesión y una transacción sin necesitar claves', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { service, eventos } = escenario();
        const resultado = await service.aprobarInscripcion({ ...user, role }, '009');
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'APROBAR', 'COMMIT']);
        assert.equal(resultado.estado, 'APROBADA');
        assert.equal(resultado.aprobadoPor, '3');
        assert.equal(resultado.yaAprobada, false);
        assert.doesNotMatch(JSON.stringify(resultado), /documento|cifrad|correo|padrino/);
    }
});

test('Confirmación registra notificación dentro de la transacción y envía únicamente después del COMMIT', async () => {
    const { service, eventos } = escenario({ notificaciones: true });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'APROBAR', 'REGISTRAR_CORREO', 'COMMIT', 'ENVIAR_CORREO']);
    assert.deepEqual(resultado.correo, { estado: 'ENVIADA' });
});

test('fallos al registrar notificación o confirmar transacción impiden el envío', async () => {
    for (const fallo of ['notificacion', 'commit']) {
        const { service, eventos } = escenario({ notificaciones: true, fallo });
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.code === 'ENROLLMENT_APPROVAL_FAILED');
        assert.equal(eventos.at(-1), 'ROLLBACK');
        assert.ok(!eventos.includes('ENVIAR_CORREO'));
    }
});

test('correo fallido o incierto conserva la aprobación y devuelve el estado para consulta', async () => {
    for (const estadoCorreo of ['FALLIDA', 'INCIERTA', 'CONSULTAR']) {
        const { service, eventos } = escenario({ notificaciones: true, estadoCorreo });
        const resultado = await service.aprobarInscripcion(user, 9);
        assert.equal(resultado.estado, 'APROBADA');
        assert.deepEqual(resultado.correo, { estado: estadoCorreo });
        assert.ok(eventos.includes('COMMIT'));
        assert.ok(!eventos.includes('ROLLBACK'));
    }
});

test('repetir aprobación consulta el envío existente sin programar otra notificación', async () => {
    const { service, eventos } = escenario({ notificaciones: true, estado: 'APROBADA' });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.yaAprobada, true);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'COMMIT', 'ENVIAR_CORREO']);
});

test('una aprobación repetida conserva administrador y fecha sin actualizar otra vez', async () => {
    const { service, eventos, fila } = escenario({ estado: 'APROBADA' });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.yaAprobada, true);
    assert.equal(resultado.aprobadoPor, fila.aprobado_por);
    assert.equal(resultado.aprobadoEn, fila.aprobado_en);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'COMMIT']);
});

test('sesión, rol e identificadores inválidos se rechazan antes de abrir transacción', async () => {
    const { service, eventos } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, id: 0 }, 401], [{ ...user, parroquiaId: true }, 401]]) {
        await assert.rejects(service.aprobarInscripcion(usuario, 9), e => e.status === status);
    }
    for (const id of [null, undefined, true, {}, [], 0, -1, 1.5, '1e2', '9x', Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.aprobarInscripcion(user, id), e => e.status === 400);
    }
    assert.deepEqual(eventos, []);
});

test('inscripción ausente o ajena devuelve 404 y los otros estados impiden aprobar con 409', async () => {
    for (const opciones of [{ ausente: true }, ...['EN_REVISION', 'RECHAZADA', 'CANCELADA', 'PENDIENTE_DOCUMENTOS']
        .map(estado => ({ estado }))]) {
        const { service, eventos } = escenario(opciones);
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.status === (opciones.ausente ? 404 : 409));
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'ROLLBACK']);
    }
});

test('conflictos y fallos de lectura, escritura o commit no anuncian éxito ni exponen SQL', async () => {
    const conflicto = escenario({ conflicto: true });
    await assert.rejects(conflicto.service.aprobarInscripcion(user, 9), e => e.code === 'APPROVAL_CONFLICT');
    assert.equal(conflicto.eventos.at(-1), 'ROLLBACK');
    for (const fallo of ['lectura', 'escritura', 'commit']) {
        const { service, eventos } = escenario({ fallo });
        await assert.rejects(service.aprobarInscripcion(user, 9), e =>
            e.status === 500 && e.code === 'ENROLLMENT_APPROVAL_FAILED' && !e.cause && !e.message.includes('SQL privado'));
        assert.equal(eventos.at(-1), 'ROLLBACK');
    }
});
