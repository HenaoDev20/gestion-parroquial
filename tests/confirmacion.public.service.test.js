import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionPublicService } from '../src/modules/cursillos/confirmacion/confirmacion.public.service.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('oferta pública selecciona Confirmación y consulta grupos de la parroquia configurada sin preparar inscripción', async () => {
    const oferta = { id: 3, codigo: 'CONFIRMACION', nombre: 'Confirmación' };
    const grupos = [{ id: 10, nombre: 'Grupo de prueba', estado: 'ABIERTO' }];
    const service = new ConfirmacionPublicService(() => assert.fail('No preparar inscripción'), () => '2', {
        async listarCatalogo(id) {
            assert.equal(id, 2);
            return [{ codigo: 'BAUTISMO' }, oferta];
        },
        async listarGruposAbiertos(...args) {
            assert.deepEqual(args, [2, 'CONFIRMACION']); return grupos;
        }
    });
    assert.equal(await service.oferta(), oferta);
    assert.equal(await service.grupos(), grupos);
});

test('oferta ausente devuelve 404 y grupos vacíos conservan una respuesta vacía', async () => {
    const service = new ConfirmacionPublicService(() => assert.fail('No preparar inscripción'), () => '1', {
        async listarCatalogo() { return [{ codigo: 'BAUTISMO' }]; },
        async listarGruposAbiertos() { return []; }
    });
    await assert.rejects(service.oferta(), e => e.status === 404 && e.code === 'NOT_FOUND');
    assert.deepEqual(await service.grupos(), []);
});

test('consultas públicas validan parroquia antes de consultar catálogo o grupos', async () => {
    for (const valor of [undefined, '', '0', '-1', true, '1e2', '9007199254740993']) {
        const service = new ConfirmacionPublicService(() => assert.fail('No preparar inscripción'), () => valor, {
            listarCatalogo() { assert.fail('No consultar catálogo'); },
            listarGruposAbiertos() { assert.fail('No consultar grupos'); }
        });
        for (const metodo of ['oferta', 'grupos']) {
            await assert.rejects(service[metodo](), e => e.status === 503 && e.code === 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        }
    }
});

test('Service público conserva el error de preparación antes de validar la parroquia', async () => {
    const fallo = new AppError('Formulario sin configurar', 503, 'CONFIRMACION_NOT_CONFIGURED');
    const service = new ConfirmacionPublicService(() => { throw fallo; },
        () => assert.fail('No consultar parroquia antes de preparar el formulario'));
    await assert.rejects(service.inscribir({}), e => e === fallo);
});

test('Service público consulta la configuración por petición y conserva resultado y errores del registro', async () => {
    let parroquia = '1';
    const body = { parroquiaId: 999, usuarioId: 999 };
    const resultado = { id: '9' };
    const fallo = new AppError('Grupo lleno', 409, 'GROUP_FULL');
    const llamadas = [];
    const service = new ConfirmacionPublicService(() => ({
        async inscribirVisitante(id, datos) {
            llamadas.push(id);
            assert.equal(datos, body);
            if (id === 2) throw fallo;
            return resultado;
        }
    }), () => parroquia);
    assert.equal(await service.inscribir(body), resultado);
    parroquia = '2';
    await assert.rejects(service.inscribir(body), e => e === fallo);
    assert.deepEqual(llamadas, [1, 2]);
});
