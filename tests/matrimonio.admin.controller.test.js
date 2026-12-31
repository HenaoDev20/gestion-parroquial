import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioController } from '../src/modules/cursillos/matrimonio/matrimonio.controller.js';

test('listado administrativo usa sesión y filtros permitidos y excluye campos internos', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    const filtros = { grupoId: '7', estado: 'APROBADA', limite: '20', offset: '0' };
    const fila = { id: '9', radicado: 'TEST', estado: 'APROBADA', grupo_id: '7', grupo_nombre: 'Prueba',
        nombre_contrayente_1: 'Ana Prueba', nombre_contrayente_2: 'Luis Prueba',
        correo_contrayente_1: 'ana@example.com', correo_contrayente_2: 'luis@example.com',
        fecha_probable_boda: '2027-03-01', parroquia_boda: 'Parroquia ficticia', creado_en: 'fecha', actualizado_en: 'fecha' };
    const controller = new MatrimonioController({ listarInscripcionesAdministracion: async (...args) => {
        assert.deepEqual(args, [user, filtros]); return [{ ...fila, cedula_cifrada: 'privado', cedula_hmac: 'privado' }];
    } });
    let respuesta; const headers = {};
    const { listarInscripcionesAdministracion } = controller;
    await listarInscripcionesAdministracion({ user, query: { ...filtros, parroquiaId: 999 } }, {
        set(k, v) { headers[k] = v; }, json(datos) { respuesta = datos; }
    });
    assert.deepEqual(respuesta, { success: true, data: [fila], message: 'Inscripciones de Matrimonio para administración', errors: [] });
    assert.equal(headers['Cache-Control'], 'no-store');
});

test('listado espera al Service y no responde parcialmente si falla', async () => {
    let rechazar; let respondio = false;
    const fallo = new Error('Fallo controlado');
    const controller = new MatrimonioController({ listarInscripcionesAdministracion: () =>
        new Promise((_resolve, reject) => { rechazar = reject; }) });
    const pendiente = controller.listarInscripcionesAdministracion({ user: {}, query: {} }, {
        set() {}, json() { respondio = true; }
    });
    assert.equal(respondio, false); rechazar(fallo);
    await assert.rejects(pendiente, e => e === fallo);
    assert.equal(respondio, false);
});
