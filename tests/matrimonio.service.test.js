import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MatrimonioService } from '../src/modules/cursillos/matrimonio/matrimonio.service.js';
import { MatrimonioCrypto } from '../src/modules/cursillos/matrimonio/matrimonio.crypto.js';

const user = { id: '3', parroquiaId: '1', role: 'feligrés' };
const body = () => ({ grupoId: '7', fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia',
    contrayentes: [
        { nombreCompleto: 'Ana Prueba', cedula: '00123456', celular: '3000000000', correo: 'ana@example.com' },
        { nombreCompleto: 'Luis Prueba', cedula: '00123457', celular: '3110000000', correo: 'luis@example.com' }
    ] });
function escenario(opciones = {}) {
    const eventos = []; const client = {}; const personas = []; let alta; let consultas = 0;
    const crypto = new MatrimonioCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const estados = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];
    const general = {
        async enTransaccion(fn) {
            eventos.push('BEGIN');
            try {
                const resultado = await fn(client);
                if (opciones.fallo === 'commit') throw new Error('SQL privado');
                eventos.push('COMMIT'); return resultado;
            } catch (error) { eventos.push('ROLLBACK'); throw error; }
        },
        async bloquearGrupo(...args) {
            assert.deepEqual(args, [client, 1, 7, 'MATRIMONIO']); eventos.push('GRUPO');
            return opciones.ausente ? null : { estado: opciones.estado ?? 'ABIERTO',
                cursillo_activo: opciones.activo ?? true, cupo_maximo: 20 };
        },
        async contarInscripciones(...args) {
            assert.deepEqual(args, [client, 1, 7, estados]); return opciones.ocupados ?? 0;
        },
        async reservarIdentificador(c) { assert.equal(c, client); return '123'; },
        async crearInscripcion(c, datos) {
            assert.equal(c, client); alta = datos; eventos.push('ALTA');
            return { id: datos.id, grupo_id: datos.grupoId, radicado: datos.radicado, estado: 'PENDIENTE_APROBACION' };
        }
    };
    const especifico = {
        async obtenerFechaFinGrupo(...args) {
            assert.deepEqual(args, [client, 1, 7]); return opciones.fechaFin === undefined ? '2027-02-20' : opciones.fechaFin;
        },
        async existeInscripcionActiva(c, p, g, huella, e) {
            assert.deepEqual([c, p, g, e], [client, 1, 7, estados]);
            assert.deepEqual(huella, crypto.huellaDocumento(body().contrayentes[consultas].cedula, 'parroquia:1:cedula'));
            consultas++; return opciones.duplicado === consultas;
        },
        async crearDetalle(c, p, id, datos) {
            assert.deepEqual([c, p, id], [client, 1, '123']);
            assert.deepEqual(datos, { fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia' });
            eventos.push('DETALLE');
            if (opciones.fallo === 'detalle') throw new Error('SQL privado');
        },
        async crearContrayente(c, p, id, datos) {
            assert.deepEqual([c, p, id], [client, 1, '123']); personas.push(datos);
            eventos.push(`PERSONA_${datos.posicion}`);
            if (opciones.fallo === `persona${datos.posicion}`) throw new Error('SQL privado');
        }
    };
    return { service: new MatrimonioService(general, especifico, crypto, () => new Date('2027-01-01T02:00:00Z')),
        eventos, crypto, personas, get alta() { return alta; } };
}

test('registro matrimonial guarda pareja con un cupo, cédulas protegidas y radicado del año de Bogotá', async () => {
    const e = escenario({ ocupados: 19 });
    const resultado = await e.service.inscribir(user, body());
    assert.deepEqual(e.eventos, ['BEGIN', 'GRUPO', 'ALTA', 'DETALLE', 'PERSONA_1', 'PERSONA_2', 'COMMIT']);
    assert.equal(resultado.radicado, 'CUR-MAT-2026-00123');
    assert.deepEqual(Object.keys(resultado), ['id', 'grupoId', 'radicado', 'estado']);
    for (const persona of e.personas) {
        assert.equal(e.crypto.descifrar(persona.cedulaCifrada,
            `parroquia:1:inscripcion:123:contrayente:${persona.posicion}:cedula`, 'TEST'),
        body().contrayentes[persona.posicion - 1].cedula);
        assert.equal(Object.hasOwn(persona, 'cedula'), false);
    }
});

test('visitante conserva ambos correos y usa el primero como contacto sin crear cuenta ni aceptar identidad del Body', async () => {
    const e = escenario();
    await e.service.inscribirVisitante('1', { ...body(), parroquiaId: 999, usuarioId: 999, correoContacto: 'otro@example.com' });
    assert.equal(e.alta.parroquiaId, 1); assert.equal(e.alta.usuarioId, null);
    assert.equal(e.alta.correoContacto, 'ana@example.com');
    assert.deepEqual(e.personas.map(p => p.correo), ['ana@example.com', 'luis@example.com']);
    for (const role of ['secretaria', 'parroco']) await escenario().service.inscribir({ ...user, role }, body());
});

test('sesión, parroquia o formulario inválidos se rechazan antes de abrir transacción', async () => {
    const e = escenario();
    for (const usuario of [null, { ...user, role: 'otro' }, { ...user, id: 0 }, { ...user, parroquiaId: true }]) {
        await assert.rejects(e.service.inscribir(usuario, body()), error => error.status === 401);
    }
    await assert.rejects(e.service.inscribirVisitante(0, body()), error => error.status === 401);
    await assert.rejects(e.service.inscribirVisitante(1, { ...body(), contrayentes: [] }), error => error.status === 400);
    assert.deepEqual(e.eventos, []);
});

test('grupo, fechas, duplicados de cualquiera de las personas y capacidad impiden guardar', async () => {
    for (const [opciones, codigo] of [[{ ausente: true }, 'NOT_FOUND'], [{ estado: 'CERRADO' }, 'GROUP_UNAVAILABLE'],
        [{ activo: false }, 'GROUP_UNAVAILABLE'], [{ fechaFin: null }, 'GROUP_DATE_UNAVAILABLE'],
        [{ fechaFin: '2027-03-01' }, 'WEDDING_DATE_INVALID'], [{ fechaFin: '2027-03-02' }, 'WEDDING_DATE_INVALID'],
        [{ duplicado: 1 }, 'DUPLICATE_ENROLLMENT'], [{ duplicado: 2 }, 'DUPLICATE_ENROLLMENT'],
        [{ ocupados: 20 }, 'CAPACITY_FULL']]) {
        const e = escenario(opciones);
        await assert.rejects(e.service.inscribirVisitante(1, body()), error => error.code === codigo);
        assert.equal(e.eventos.at(-1), 'ROLLBACK');
        assert.equal(e.alta, undefined);
    }
});

test('fallo de detalle, cualquiera de los contrayentes o COMMIT no anuncia éxito ni expone SQL', async () => {
    for (const fallo of ['detalle', 'persona1', 'persona2', 'commit']) {
        const e = escenario({ fallo });
        await assert.rejects(e.service.inscribir(user, body()), error => error.code === 'ENROLLMENT_FAILED'
            && error.status === 500 && !error.cause && !error.message.includes('SQL privado'));
        assert.equal(e.eventos.at(-1), 'ROLLBACK');
        assert.ok(!e.eventos.includes('COMMIT'));
    }
});
