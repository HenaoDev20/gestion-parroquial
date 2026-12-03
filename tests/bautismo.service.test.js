import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BautismoCrypto } from '../src/modules/cursillos/bautismo/bautismo.crypto.js';
import { BautismoService } from '../src/modules/cursillos/bautismo/bautismo.service.js';

const user = { id: '3', parroquiaId: '1', role: 'feligrés' };
const body = () => ({ grupoId: '7', nombreNino: 'Ana Pérez', nuip: '00123456789', sexo: 'F',
    fechaNacimiento: '2020-01-01', madreNombre: 'María Pérez', madreCedula: '12345678',
    madreCiudad: 'Bogotá', madreCelular: '3000000000', madreEstadoCivil: 'Soltera',
    padrinoNombre: 'Juan Pérez', padrinoCedula: '12345679', padrinoEstadoCivil: 'Soltero' });

function escenario(opciones = {}) {
    const client = {};
    const eventos = [];
    let detalle; let familiares;
    const crypto = new BautismoCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const verificar = recibido => assert.equal(recibido, client);
    const general = {
        enTransaccion: async fn => {
            eventos.push('BEGIN');
            try { const result = await fn(client); eventos.push('COMMIT'); return result; }
            catch (error) { eventos.push('ROLLBACK'); throw error; }
        },
        bloquearGrupo: async (c, parroquia, grupo, codigo) => {
            verificar(c); assert.deepEqual([parroquia, grupo, codigo], [1, 7, 'BAUTISMO']);
            return opciones.ausente ? null : { estado: opciones.estado || 'ABIERTO',
                cursillo_activo: opciones.activo ?? true, cupo_maximo: 20 };
        },
        contarInscripciones: async (c, parroquia, grupo, estados) => {
            verificar(c);
            assert.deepEqual([parroquia, grupo], [1, 7]);
            assert.deepEqual(estados, ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA']);
            return opciones.lleno || estados.includes(opciones.estadoOcupante) ? 20 : 0;
        },
        reservarIdentificador: async c => { verificar(c); return '123456'; },
        crearInscripcion: async (c, datos) => {
            verificar(c); eventos.push('INSCRIPCION');
            assert.equal(datos.usuarioId, 3); assert.equal(datos.parroquiaId, 1);
            return { id: datos.id, grupo_id: datos.grupoId, radicado: datos.radicado,
                estado: opciones.estadoInicial ?? 'PENDIENTE_DOCUMENTOS' };
        }
    };
    const especifico = {
        existeInscripcionActiva: async (c, p, g, huella, estados) => {
            verificar(c); assert.equal(huella.length, 32);
            assert.deepEqual(estados, ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA']);
            return Boolean(opciones.duplicado || estados.includes(opciones.estadoDuplicado));
        },
        crearDetalle: async (c, _p, _i, datos) => { verificar(c); detalle = datos; eventos.push('DETALLE'); },
        crearFamiliares: async (c, _p, _i, datos) => {
            verificar(c); familiares = datos; eventos.push('FAMILIARES');
            if (opciones.fallo) throw new Error('SQL con datos que no deben exponerse');
        }
    };
    return { service: new BautismoService(general, especifico, crypto,
        () => new Date('2026-01-01T02:00:00Z')), eventos, crypto,
        get detalle() { return detalle; }, get familiares() { return familiares; } };
}

test('inscripción coordina una conexión y cifra datos antes de persistirlos', async () => {
    const e = escenario();
    const resultado = await e.service.inscribir(user, { ...body(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA' });
    assert.deepEqual(resultado, { id: '123456', grupoId: 7, radicado: 'CUR-BAU-2025-123456', estado: 'PENDIENTE_DOCUMENTOS' });
    assert.deepEqual(e.eventos, ['BEGIN', 'INSCRIPCION', 'DETALLE', 'FAMILIARES', 'COMMIT']);
    assert.ok(!('nuip' in e.detalle)); assert.ok(!('fechaNacimiento' in e.detalle));
    assert.equal(e.crypto.descifrar(e.detalle.nuipCifrado,
        'bautismo:parroquia:1:inscripcion:123456:nuip', 'TEST'), body().nuip);
    assert.ok(e.familiares.every(f => Buffer.isBuffer(f.cedulaCifrada) && !('cedula' in f)));
    assert.ok(!JSON.stringify(resultado).includes(body().nuip));
});

test('grupo ausente, no abierto, inactivo, lleno o duplicado no genera inscripción', async () => {
    for (const [opciones, status, code] of [
        [{ ausente: true }, 404, 'NOT_FOUND'], [{ estado: 'CERRADO' }, 409, 'GROUP_UNAVAILABLE'],
        [{ activo: false }, 409, 'GROUP_UNAVAILABLE'], [{ lleno: true }, 409, 'CAPACITY_FULL'],
        [{ duplicado: true }, 409, 'DUPLICATE_ENROLLMENT']
    ]) {
        const e = escenario(opciones);
        await assert.rejects(e.service.inscribir(user, body()), error => error.status === status && error.code === code);
        assert.deepEqual(e.eventos, ['BEGIN', 'ROLLBACK']);
    }
});

test('sesión y formulario inválidos se rechazan antes de abrir transacción', async () => {
    const e = escenario();
    for (const identidad of [null, { ...user, role: 'otro' }, { ...user, parroquiaId: true }, { ...user, id: 0 }]) {
        await assert.rejects(e.service.inscribir(identidad, body()), error => error.status === 401);
    }
    await assert.rejects(e.service.inscribir(user, { ...body(), nuip: 'mal' }), error => error.status === 400);
    assert.deepEqual(e.eventos, []);
});

test('nuevo pendiente y estados activos anteriores protegen cupos y duplicidad durante la migración', async () => {
    for (const estado of ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA']) {
        const lleno = escenario({ estadoOcupante: estado });
        await assert.rejects(lleno.service.inscribir(user, body()), e => e.code === 'CAPACITY_FULL');
        assert.deepEqual(lleno.eventos, ['BEGIN', 'ROLLBACK']);
        const duplicado = escenario({ estadoDuplicado: estado });
        await assert.rejects(duplicado.service.inscribir(user, body()), e => e.code === 'DUPLICATE_ENROLLMENT');
        assert.deepEqual(duplicado.eventos, ['BEGIN', 'ROLLBACK']);
    }
});

test('alta conserva el estado devuelto por la base antes y después de la migración', async () => {
    for (const estadoInicial of ['PENDIENTE_DOCUMENTOS', 'PENDIENTE_APROBACION']) {
        const e = escenario({ estadoInicial });
        const resultado = await e.service.inscribir(user, { ...body(), estado: 'APROBADA' });
        assert.equal(resultado.estado, estadoInicial);
    }
});

test('rechazadas y canceladas no bloquean por duplicado ni consumen cupo', async () => {
    for (const estado of ['RECHAZADA', 'CANCELADA']) {
        const e = escenario({ estadoOcupante: estado, estadoDuplicado: estado });
        await e.service.inscribir(user, body());
        assert.equal(e.eventos.at(-1), 'COMMIT');
    }
});

test('fallo después de guardar el detalle revierte y no revela el error SQL', async () => {
    const e = escenario({ fallo: true });
    await assert.rejects(e.service.inscribir(user, body()), error =>
        error.code === 'ENROLLMENT_FAILED' && !error.message.includes('SQL') && !error.cause);
    assert.deepEqual(e.eventos, ['BEGIN', 'INSCRIPCION', 'DETALLE', 'FAMILIARES', 'ROLLBACK']);
});
