import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionService } from '../src/modules/cursillos/primera-comunion/primera-comunion.service.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario({ estado = 'PENDIENTE_APROBACION', ausente = false, conflicto = false, fallo } = {}) {
    const eventos = []; const client = {};
    const auditoria = { aprobado_por: '4', aprobado_en: new Date('2026-12-17T14:00:00Z') };
    const fila = { id: '9', grupo_id: '8', radicado: 'CUR-PC-2026-00009', estado: 'APROBADA', ...auditoria };
    const service = new PrimeraComunionService({ enTransaccion: async fn => {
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
    }, null);
    return { service, eventos, auditoria };
}

test('aprobación de Primera Comunión usa sesión y una transacción sin necesitar claves de cifrado', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { service, eventos } = escenario();
        const resultado = await service.aprobarInscripcion({ ...user, role }, '009');
        assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'APROBAR', 'COMMIT']);
        assert.equal(resultado.estado, 'APROBADA');
        assert.equal(resultado.aprobadoPor, '3');
        assert.equal(resultado.yaAprobada, false);
        assert.doesNotMatch(JSON.stringify(resultado), /documento|cifrad|correo|progenitores/);
    }
});

test('repetir aprobación conserva auditoría y no vuelve a escribir', async () => {
    const { service, eventos, auditoria } = escenario({ estado: 'APROBADA' });
    const resultado = await service.aprobarInscripcion(user, 9);
    assert.equal(resultado.yaAprobada, true);
    assert.equal(resultado.aprobadoPor, auditoria.aprobado_por);
    assert.equal(resultado.aprobadoEn, auditoria.aprobado_en);
    assert.deepEqual(eventos, ['BEGIN', 'BLOQUEAR', 'COMMIT']);
});

test('sesión, permisos e identificadores inválidos se rechazan antes de abrir transacción', async () => {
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

test('inscripción inexistente o ajena da 404 y estados no aprobables dan 409 sin actualización', async () => {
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
