import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ConfirmacionService } from '../src/modules/cursillos/confirmacion/confirmacion.service.js';
import { ConfirmacionCrypto } from '../src/modules/cursillos/confirmacion/confirmacion.crypto.js';

const user = { id: '3', parroquiaId: '1', role: 'feligrés' };
const body = () => ({ grupoId: '7', nombreConfirmando: 'Participante Prueba', tipoDocumento: 'TI',
    numeroDocumento: '0012345678', edadDeclarada: '15', fechaBautismo: '2012-02-29',
    parroquiaBautismo: 'Parroquia ficticia', celularContacto: '3000000000', rolPadrino: 'MADRINA',
    nombrePadrino: 'Familiar Prueba', cedulaPadrino: '00123456', ciudadExpedicion: 'Ciudad ficticia',
    correoContacto: 'prueba@example.com' });

function escenario(opciones = {}) {
    const eventos = []; const client = {}; let detalle; let padrino; let alta;
    const crypto = new ConfirmacionCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const estadosEsperados = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];
    const general = {
        enTransaccion: async fn => {
            eventos.push('BEGIN');
            try {
                const resultado = await fn(client);
                if (opciones.fallo === 'commit') throw new Error('SQL privado');
                eventos.push('COMMIT'); return resultado;
            } catch(e) { eventos.push('ROLLBACK'); throw e; }
        },
        bloquearGrupo: async (...args) => {
            assert.deepEqual(args, [client, 1, 7, 'CONFIRMACION']); eventos.push('GRUPO');
            return opciones.ausente ? null : { estado: opciones.estado || 'ABIERTO',
                cursillo_activo: opciones.activo ?? true, cupo_maximo: 20 };
        },
        contarInscripciones: async (c,p,g,estados) => {
            assert.deepEqual([c,p,g], [client,1,7]); assert.deepEqual(estados, estadosEsperados);
            return opciones.lleno ? 20 : 0;
        },
        reservarIdentificador: async c => { assert.equal(c, client); return '123'; },
        crearInscripcion: async (c,datos) => {
            assert.equal(c, client); alta = datos; eventos.push('ALTA');
            return { id:datos.id, grupo_id:datos.grupoId, radicado:datos.radicado, estado:'PENDIENTE_APROBACION' };
        }
    };
    const especifico = {
        existeInscripcionActiva: async (c,p,g,hmac,estados) => {
            assert.deepEqual([c,p,g], [client,1,7]); assert.deepEqual(estados, estadosEsperados);
            assert.deepEqual(hmac, crypto.huellaDocumento('0012345678', 'parroquia:1:numeroDocumento'));
            return Boolean(opciones.duplicado);
        },
        crearDetalle: async (c,p,id,datos) => {
            assert.deepEqual([c,p,id], [client,1,'123']); detalle = datos; eventos.push('DETALLE');
            if (opciones.fallo === 'detalle') throw new Error('SQL privado');
        },
        crearPadrino: async (c,p,id,datos) => {
            assert.deepEqual([c,p,id], [client,1,'123']); padrino = datos; eventos.push('PADRINO');
            if (opciones.fallo === 'padrino') throw new Error('SQL privado');
        }
    };
    return { service: new ConfirmacionService(general, especifico, crypto, () => new Date('2027-01-01T02:00:00Z')),
        crypto, eventos, get detalle() { return detalle; }, get padrino() { return padrino; }, get alta() { return alta; } };
}

test('Confirmación comparte client, cifra documentos y fecha y devuelve radicado con año de Bogotá tras commit', async () => {
    const e = escenario();
    const resultado = await e.service.inscribir(user, { ...body(), parroquiaId:999,usuarioId:999,estado:'APROBADA' });
    assert.deepEqual(resultado, { id:'123',grupoId:7,radicado:'CUR-CONF-2026-00123',estado:'PENDIENTE_APROBACION' });
    assert.deepEqual(e.eventos, ['BEGIN','GRUPO','ALTA','DETALLE','PADRINO','COMMIT']);
    assert.equal(e.alta.parroquiaId,1); assert.equal(e.alta.usuarioId,3);
    assert.equal(e.crypto.descifrar(e.detalle.numeroDocumentoCifrado,'parroquia:1:inscripcion:123:numeroDocumento','TEST'),'0012345678');
    assert.equal(e.crypto.descifrar(e.detalle.fechaBautismoCifrada,'parroquia:1:inscripcion:123:fechaBautismo','TEST'),'2012-02-29');
    assert.equal(e.crypto.descifrar(e.padrino.cedulaCifrada,'parroquia:1:inscripcion:123:MADRINA:cedula','TEST'),'00123456');
    assert.equal(Object.hasOwn(e.detalle,'numeroDocumento'),false);
    assert.equal(Object.hasOwn(e.padrino,'cedula'),false);
    assert.doesNotMatch(JSON.stringify(resultado),/001234|correo|Familiar/);
});

test('visitante usa correo de contacto y parroquia del servidor sin crear cuenta ni aceptar identidad del Body', async () => {
    const e = escenario();
    await e.service.inscribirVisitante('1',{...body(),correoContacto:' prueba@example.com ',parroquiaId:999,usuarioId:999,role:'secretaria'});
    assert.equal(e.alta.usuarioId,null); assert.equal(e.alta.parroquiaId,1);
    assert.equal(e.alta.correoContacto,'prueba@example.com');
    for (const role of ['feligrés','secretaria','parroco']) {
        await escenario().service.inscribir({...user,role},body());
    }
});

test('sesión, correo o formulario inválidos se rechazan antes de abrir transacción', async () => {
    const e = escenario();
    for (const usuario of [null,{...user,role:'otro'},{...user,id:0},{...user,parroquiaId:true}]) {
        await assert.rejects(e.service.inscribir(usuario,body()),err=>err.status===401);
    }
    for (const correoContacto of ['',undefined,'mal','a@example.com,b@example.com']) {
        await assert.rejects(e.service.inscribirVisitante(1,{...body(),correoContacto}),err=>err.status===400);
    }
    await assert.rejects(e.service.inscribirVisitante(0,body()),err=>err.status===401);
    await assert.rejects(e.service.inscribir(user,{...body(),edadDeclarada:9}),err=>err.status===400);
    assert.deepEqual(e.eventos,[]);
});

test('grupo ausente o ajeno, no abierto, inactivo, lleno o duplicado no guarda la inscripción', async () => {
    for (const [opciones,codigo] of [[{ausente:true},'NOT_FOUND'],[{estado:'CERRADO'},'GROUP_UNAVAILABLE'],
        [{activo:false},'GROUP_UNAVAILABLE'],[{lleno:true},'CAPACITY_FULL'],[{duplicado:true},'DUPLICATE_ENROLLMENT']]) {
        const e = escenario(opciones);
        await assert.rejects(e.service.inscribir(user,body()),err=>err.code===codigo);
        assert.deepEqual(e.eventos,['BEGIN','GRUPO','ROLLBACK']);
    }
});

test('padrino y madrina se guardan como una sola persona sin consumir un segundo cupo', async () => {
    for (const rolPadrino of ['PADRINO','MADRINA']) {
        const e = escenario(); await e.service.inscribir(user,{...body(),rolPadrino});
        assert.equal(e.padrino.rol,rolPadrino);
        assert.equal(e.crypto.descifrar(e.padrino.cedulaCifrada,`parroquia:1:inscripcion:123:${rolPadrino}:cedula`,'TEST'),'00123456');
        assert.equal(e.eventos.filter(v=>v==='ALTA').length,1);
        assert.equal(e.eventos.filter(v=>v==='PADRINO').length,1);
    }
});

test('fallos al guardar detalle, padrino o confirmar no anuncian éxito ni revelan errores SQL', async () => {
    for (const fallo of ['detalle','padrino','commit']) {
        const e = escenario({fallo});
        await assert.rejects(e.service.inscribir(user,body()),err=>
            err.code==='ENROLLMENT_FAILED' && !err.cause && !err.message.includes('SQL privado'));
        assert.equal(e.eventos.at(-1),'ROLLBACK');
    }
});
