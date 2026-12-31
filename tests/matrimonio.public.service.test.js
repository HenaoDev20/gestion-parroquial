import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioPublicService } from '../src/modules/cursillos/matrimonio/matrimonio.public.service.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('oferta y grupos públicos consultan Matrimonio y parroquia configurada sin preparar inscripción', async () => {
    const oferta = { codigo: 'MATRIMONIO', nombre: 'Matrimonio' };
    const grupos = [{ id: 7, estado: 'ABIERTO' }];
    const service = new MatrimonioPublicService({
        async listarCatalogo(id) { assert.equal(id, 2); return [{ codigo: 'BAUTISMO' }, oferta]; },
        async listarGruposAbiertos(...args) { assert.deepEqual(args, [2, 'MATRIMONIO']); return grupos; }
    }, () => assert.fail('No preparar inscripción'), () => '2');
    assert.equal(await service.oferta(), oferta);
    assert.equal(await service.grupos(), grupos);
});

test('oferta ausente devuelve 404 y grupos vacíos mantienen respuesta vacía', async () => {
    const service = new MatrimonioPublicService({
        async listarCatalogo() { return [{ codigo: 'CONFIRMACION' }]; },
        async listarGruposAbiertos() { return []; }
    }, () => assert.fail('No preparar inscripción'), () => '1');
    await assert.rejects(service.oferta(), e => e.status === 404 && e.code === 'NOT_FOUND');
    assert.deepEqual(await service.grupos(), []);
});

test('parroquia inválida impide consultas y registro antes de preparar formulario', async () => {
    for (const valor of [undefined, '', '0', '-1', true, '1e2', '9007199254740993']) {
        const service = new MatrimonioPublicService({
            listarCatalogo() { assert.fail('No consultar'); },
            listarGruposAbiertos() { assert.fail('No consultar'); }
        }, () => assert.fail('No preparar inscripción'), () => valor);
        for (const metodo of ['oferta', 'grupos', 'inscribir']) {
            await assert.rejects(service[metodo]({}), e => e.status === 503 && e.code === 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        }
    }
});

test('registro delega al Service existente sin usar identidad del formulario y conserva resultado y errores', async () => {
    let parroquia = '1'; const llamadas = [];
    const body = { parroquiaId: 999, usuarioId: 999, estado: 'APROBADA', contrayentes: [] };
    const resultado = { id: '9', estado: 'PENDIENTE_APROBACION' };
    const fallo = new AppError('Grupo lleno', 409, 'CAPACITY_FULL');
    const service = new MatrimonioPublicService(null, () => ({ async inscribirVisitante(id, datos) {
        llamadas.push(id); assert.equal(datos, body);
        if (id === 2) throw fallo;
        return resultado;
    } }), () => parroquia);
    assert.equal(await service.inscribir(body), resultado);
    parroquia = '2';
    await assert.rejects(service.inscribir(body), e => e === fallo);
    assert.deepEqual(llamadas, [1, 2]);
});

test('fallo al preparar cifrado se propaga sin sustituir su error de configuración', async () => {
    const fallo = new AppError('Formulario no configurado', 503, 'MATRIMONIO_NOT_CONFIGURED');
    const service = new MatrimonioPublicService(null, () => { throw fallo; }, () => '1');
    await assert.rejects(service.inscribir({}), e => e === fallo);
});
