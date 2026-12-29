import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PrimeraComunionService } from '../src/modules/cursillos/primera-comunion/primera-comunion.service.js';
import { PrimeraComunionCrypto } from '../src/modules/cursillos/primera-comunion/primera-comunion.crypto.js';

const user = { id: '3', parroquiaId: '1', role: 'feligrés' };
const body = () => ({ grupoId: '7', primerNombreNino: 'Ana', primerApellidoNino: 'Prueba',
    documentoNino: '00ab123456', sexoNino: 'F', fechaNacimiento: '2016-02-29',
    parroquiaBautismo: 'Parroquia ficticia', ciudadDeptoBautismo: 'Ciudad ficticia', telefonoContacto: '3000000000',
    madreNombre: 'María Prueba', madreDocumento: '00123456', madreExpedicionDocumento: 'Ciudad', correoContacto: 'prueba@example.com' });

function escenario(opciones = {}) {
    const eventos = []; const client = {}; let detalle; let progenitores; let alta;
    const crypto = new PrimeraComunionCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const general = {
        enTransaccion: async fn => {
            eventos.push('BEGIN');
            try { const r = await fn(client);
                if (opciones.fallo === 'commit') throw new Error('SQL privado');
                eventos.push('COMMIT'); return r;
            } catch(e) { eventos.push('ROLLBACK'); throw e; }
        },
        bloquearGrupo: async (...args) => {
            assert.deepEqual(args, [client, 1, 7, 'PRIMERA_COMUNION']);
            eventos.push('GRUPO');
            return opciones.ausente ? null : { estado: opciones.estado || 'ABIERTO', cursillo_activo: opciones.activo ?? true, cupo_maximo: 20 };
        },
        contarInscripciones: async (c,p,g,estados) => {
            assert.deepEqual([c,p,g], [client,1,7]);
            assert.deepEqual(estados, ['PENDIENTE_APROBACION','PENDIENTE_DOCUMENTOS','EN_REVISION','APROBADA']);
            return opciones.lleno ? 20 : 0;
        },
        reservarIdentificador: async c => { assert.equal(c, client); return '123'; },
        crearInscripcion: async (c,datos) => {
            assert.equal(c, client); alta = datos; eventos.push('ALTA');
            return { id: datos.id, grupo_id: datos.grupoId, radicado: datos.radicado, estado: 'PENDIENTE_APROBACION' };
        }
    };
    const especifico = {
        existeInscripcionActiva: async (c,p,g,hmac,estados) => {
            assert.deepEqual([c,p,g], [client,1,7]);
            assert.deepEqual(hmac, crypto.huellaDocumento('00AB123456','parroquia:1:documentoNino'));
            assert.ok(estados.includes('PENDIENTE_APROBACION')); return Boolean(opciones.duplicado);
        },
        crearDetalle: async (c,p,id,datos) => {
            assert.deepEqual([c,p,id], [client,1,'123']); detalle = datos; eventos.push('DETALLE');
        },
        crearProgenitores: async (c,p,id,datos) => {
            assert.deepEqual([c,p,id], [client,1,'123']); progenitores = datos; eventos.push('PROGENITORES');
            if (opciones.fallo === 'progenitores') throw new Error('SQL privado con documento');
        }
    };
    return { service: new PrimeraComunionService(general, especifico, crypto, () => new Date('2026-01-01T02:00:00Z')),
        crypto, eventos, get detalle() { return detalle; }, get progenitores() { return progenitores; }, get alta() { return alta; } };
}

test('alta de Primera Comunión comparte transacción, cifra datos y devuelve confirmación mínima tras commit', async () => {
    const e = escenario();
    const resultado = await e.service.inscribir(user, { ...body(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA' });
    assert.deepEqual(resultado, { id:'123',grupoId:7,radicado:'CUR-PC-2025-00123',estado:'PENDIENTE_APROBACION' });
    assert.deepEqual(e.eventos, ['BEGIN','GRUPO','ALTA','DETALLE','PROGENITORES','COMMIT']);
    assert.equal(e.alta.usuarioId,3); assert.equal(e.alta.parroquiaId,1);
    assert.equal(e.crypto.descifrar(e.detalle.documentoNinoCifrado,'parroquia:1:inscripcion:123:documentoNino','TEST'),'00AB123456');
    assert.equal(e.crypto.descifrar(e.detalle.fechaNacimientoCifrada,'parroquia:1:inscripcion:123:fechaNacimiento','TEST'),'2016-02-29');
    assert.equal(e.crypto.descifrar(e.progenitores[0].documentoCifrado,'parroquia:1:inscripcion:123:MADRE:documento','TEST'),'00123456');
    assert.equal(Object.hasOwn(e.detalle,'documentoNino'),false);
    assert.equal(Object.hasOwn(e.progenitores[0],'documento'),false);
    assert.doesNotMatch(JSON.stringify(resultado), /00AB|00123456|correo/);
});

test('visitante usa parroquia del servidor y correo sin crear usuario ni conceder permisos', async () => {
    const e = escenario();
    await e.service.inscribirVisitante('1', { ...body(), parroquiaId:999,usuarioId:999,role:'secretaria' });
    assert.equal(e.alta.usuarioId,null); assert.equal(e.alta.parroquiaId,1);
    assert.equal(e.alta.correoContacto,'prueba@example.com');
});

test('identidad, correo o formulario inválidos se rechazan antes de abrir transacción', async () => {
    const e = escenario();
    for (const usuario of [null,{...user,role:'otro'},{...user,id:0},{...user,parroquiaId:true}]) {
        await assert.rejects(e.service.inscribir(usuario,body()),err=>err.status===401);
    }
    for (const correoContacto of ['',undefined,'mal','a@example.com,b@example.com']) {
        await assert.rejects(e.service.inscribirVisitante(1,{...body(),correoContacto}),err=>err.status===400);
    }
    await assert.rejects(e.service.inscribir(user,{...body(),documentoNino:'x'}),err=>err.status===400);
    assert.deepEqual(e.eventos,[]);
});

test('grupo ajeno, no abierto, inactivo, lleno o duplicado no guarda datos', async () => {
    for (const [opciones,codigo] of [[{ausente:true},'NOT_FOUND'],[{estado:'CERRADO'},'GROUP_UNAVAILABLE'],
        [{activo:false},'GROUP_UNAVAILABLE'],[{lleno:true},'CAPACITY_FULL'],[{duplicado:true},'DUPLICATE_ENROLLMENT']]) {
        const e=escenario(opciones);
        await assert.rejects(e.service.inscribir(user,body()),err=>err.code===codigo);
        assert.deepEqual(e.eventos,['BEGIN','GRUPO','ROLLBACK']);
    }
});

test('fallo de familiares o commit no anuncia éxito ni expone datos SQL', async () => {
    for (const fallo of ['progenitores','commit']) {
        const e=escenario({fallo});
        await assert.rejects(e.service.inscribir(user,body()),err=>err.code==='ENROLLMENT_FAILED' && !err.cause && !err.message.includes('SQL'));
        assert.equal(e.eventos.at(-1),'ROLLBACK');
    }
});
