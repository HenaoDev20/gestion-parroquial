import test from 'node:test';
import assert from 'node:assert/strict';
import { BautismoService } from '../src/modules/cursillos/bautismo/bautismo.service.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario({ estado = 'PENDIENTE_APROBACION', ausente = false, conflicto = false, fallo } = {}) {
    const eventos = [];
    const client = {};
    const aprobada = { id: '9', grupo_id: '7', radicado: 'TEST', estado: 'APROBADA',
        aprobado_por: '4', aprobado_en: new Date('2026-12-02T14:00:00Z') };
    const service = new BautismoService({ enTransaccion: async fn => {
        eventos.push('BEGIN');
        try {
            const resultado = await fn(client);
            if (fallo === 'commit') throw new Error('SQL privado');
            eventos.push('COMMIT'); return resultado;
        } catch (e) { eventos.push('ROLLBACK'); throw e; }
    } }, {
        bloquearInscripcionParaAprobacion: async (...args) => {
            assert.deepEqual(args, [client, 1, 9]); eventos.push('BLOQUEAR');
            if (fallo === 'lectura') throw new Error('SQL privado');
            return ausente ? null : { ...aprobada, estado };
        },
        aprobarInscripcion: async (...args) => {
            assert.deepEqual(args, [client, 1, 9, 3]); eventos.push('APROBAR');
            if (fallo === 'escritura') throw new Error('SQL privado');
            return conflicto ? null : { ...aprobada, aprobado_por: '3' };
        }
    }, null);
    return { service, eventos, aprobada };
}

test('aprobación usa identidad de sesión y retorna auditoría solo tras confirmar la transacción', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { service, eventos } = escenario();
        const resultado = await service.aprobarInscripcion({ ...user, role }, '009');
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'APROBAR', 'COMMIT']);
        assert.equal(resultado.estado, 'APROBADA');
        assert.equal(resultado.aprobadoPor, '3');
        assert.equal(resultado.yaAprobada, false);
        assert.doesNotMatch(JSON.stringify(resultado), /cifrad|nuip|WhatsApp|correo/);
    }
});

test('repetir aprobación conserva administrador y fecha originales sin otra escritura', async () => {
    const { service, eventos, aprobada } = escenario({ estado: 'APROBADA' });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.yaAprobada, true);
    assert.equal(resultado.aprobadoPor, aprobada.aprobado_por);
    assert.equal(resultado.aprobadoEn, aprobada.aprobado_en);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'COMMIT']);
});

test('validación de sesión, rol e id ocurre antes de abrir transacción', async () => {
    const { service, eventos } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, id: 0 }, 401], [{ ...user, parroquiaId: true }, 401]]) {
        await assert.rejects(service.aprobarInscripcion(usuario, 9), e => e.status === status);
    }
    for (const id of [null, undefined, true, {}, [], 0, -1, '9x', '1e2', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.aprobarInscripcion(user, id), e => e.status === 400);
    }
    assert.deepEqual(eventos, []);
});

test('inscripción ausente o ajena da 404 y estados no aprobables dan 409 sin escribir', async () => {
    for (const opciones of [{ ausente: true }, ...['EN_REVISION', 'RECHAZADA', 'CANCELADA', 'PENDIENTE_DOCUMENTOS']
        .map(estado => ({ estado }))]) {
        const { service, eventos } = escenario(opciones);
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.status === (opciones.ausente ? 404 : 409));
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'ROLLBACK']);
    }
});

test('conflicto de actualización revierte y errores de lectura, escritura o commit no anuncian éxito', async () => {
    const conflicto = escenario({ conflicto: true });
    await assert.rejects(conflicto.service.aprobarInscripcion(user, 9), e => e.code === 'APPROVAL_CONFLICT');
    assert.equal(conflicto.eventos.at(-1), 'ROLLBACK');
    for (const fallo of ['lectura', 'escritura', 'commit']) {
        const { service, eventos } = escenario({ fallo });
        await assert.rejects(service.aprobarInscripcion(user, 9), e => {
            assert.equal(e.code, 'ENROLLMENT_APPROVAL_FAILED');
            assert.equal(e.status, 500);
            assert.equal(e.cause, undefined);
            assert.doesNotMatch(e.message, /SQL privado/);
            return true;
        });
        assert.equal(eventos.at(-1), 'ROLLBACK');
    }
});
