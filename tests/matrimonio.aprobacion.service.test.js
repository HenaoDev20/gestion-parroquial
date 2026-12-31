import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioService } from '../src/modules/cursillos/matrimonio/matrimonio.service.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario({ estado = 'PENDIENTE_APROBACION', ausente = false, conflicto = false, fallo } = {}) {
    const eventos = []; const client = {};
    const fila = { id: '9', grupo_id: '7', radicado: 'CUR-MAT-TEST', estado: 'APROBADA',
        aprobado_por: '4', aprobado_en: '2026-12-30T14:00:00Z' };
    const service = new MatrimonioService({ async enTransaccion(fn) {
        eventos.push('BEGIN');
        try {
            const resultado = await fn(client);
            if (fallo === 'commit') throw new Error('SQL privado');
            eventos.push('COMMIT'); return resultado;
        } catch (e) { eventos.push('ROLLBACK'); throw e; }
    } }, {
        async bloquearInscripcionParaAprobacion(...args) {
            assert.deepEqual(args, [client, 1, 9]); eventos.push('BLOQUEAR');
            if (fallo === 'lectura') throw new Error('SQL privado');
            return ausente ? null : { ...fila, estado };
        },
        async aprobarInscripcion(...args) {
            assert.deepEqual(args, [client, 1, 9, 3]); eventos.push('APROBAR');
            if (fallo === 'escritura') throw new Error('SQL privado');
            return conflicto ? null : { ...fila, aprobado_por: '3' };
        }
    }, null);
    return { service, eventos, fila };
}

test('aprobación matrimonial usa sesión y transacción sin claves ni operaciones de cupo', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { service, eventos } = escenario();
        const resultado = await service.aprobarInscripcion({ ...user, role }, '009');
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'APROBAR', 'COMMIT']);
        assert.equal(resultado.estado, 'APROBADA');
        assert.equal(resultado.aprobadoPor, '3');
        assert.equal(resultado.yaAprobada, false);
        assert.doesNotMatch(JSON.stringify(resultado), /cedula|correo|contrayentes/);
    }
});

test('repetir aprobación conserva fecha y administrador originales sin nueva escritura', async () => {
    const { service, eventos, fila } = escenario({ estado: 'APROBADA' });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.yaAprobada, true);
    assert.equal(resultado.aprobadoPor, fila.aprobado_por);
    assert.equal(resultado.aprobadoEn, fila.aprobado_en);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'COMMIT']);
});

test('sesión, rol e identificadores inválidos no abren transacción', async () => {
    const { service, eventos } = escenario();
    for (const [usuario, status] of [[null, 401], [{ ...user, role: 'feligrés' }, 403],
        [{ ...user, id: 0 }, 401], [{ ...user, parroquiaId: true }, 401]]) {
        await assert.rejects(service.aprobarInscripcion(usuario, 9), e => e.status === status);
    }
    for (const id of [null, undefined, true, {}, [], 0, -1, 0.5, '9x', '1e2', Number.MAX_SAFE_INTEGER + 1]) {
        await assert.rejects(service.aprobarInscripcion(user, id), e => e.status === 400);
    }
    assert.deepEqual(eventos, []);
});

test('inscripción ausente o no pendiente no se aprueba', async () => {
    for (const opciones of [{ ausente: true }, ...['EN_REVISION', 'RECHAZADA', 'CANCELADA', 'PENDIENTE_DOCUMENTOS']
        .map(estado => ({ estado }))]) {
        const { service, eventos } = escenario(opciones);
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.status === (opciones.ausente ? 404 : 409));
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'ROLLBACK']);
    }
});

test('conflictos y fallos de lectura, escritura o COMMIT no anuncian aprobación', async () => {
    const conflicto = escenario({ conflicto: true });
    await assert.rejects(conflicto.service.aprobarInscripcion(user, 9), e => e.code === 'APPROVAL_CONFLICT');
    assert.equal(conflicto.eventos.at(-1), 'ROLLBACK');
    for (const fallo of ['lectura', 'escritura', 'commit']) {
        const { service, eventos } = escenario({ fallo });
        await assert.rejects(service.aprobarInscripcion(user, 9), e => e.status === 500
            && e.code === 'ENROLLMENT_APPROVAL_FAILED' && !e.cause && !e.message.includes('SQL privado'));
        assert.equal(eventos.at(-1), 'ROLLBACK');
    }
});
