import test from 'node:test';
import assert from 'node:assert/strict';
import { MatrimonioController } from '../src/modules/cursillos/matrimonio/matrimonio.controller.js';
import { AppError } from '../src/shared/errors/AppError.js';

test('Controller de detalle usa sesión e id de URL y excluye campos internos de ambas personas', async () => {
    const user = { id: 3, parroquiaId: 1, role: 'secretaria' };
    const detalle = { id: '9', radicado: 'TEST', estado: 'PENDIENTE_APROBACION', grupoId: '7', grupoNombre: 'Prueba',
        correoContacto: 'uno@example.com', fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Prueba',
        creadoEn: 'fecha', actualizadoEn: 'fecha', aprobadoPor: null, aprobadoEn: null,
        contrayentes: [1, 2].map(posicion => ({ posicion, nombreCompleto: 'Persona Prueba', cedula: `0012345${posicion}`,
            celular: '3000000000', correo: `${posicion}@example.com` })) };
    const controller = new MatrimonioController({ obtenerInscripcionAdministracion: async (...args) => {
        assert.deepEqual(args, [user, '9']);
        return { ...detalle, hmac: 'interno', contrayentes: detalle.contrayentes.map(p => ({ ...p, version_clave: 'TEST', cedula_cifrada: 'interno' })) };
    } });
    let respuesta; const headers = {};
    const { obtenerInscripcionAdministracion } = controller;
    await obtenerInscripcionAdministracion({ user, params: { id: '9' }, query: { parroquiaId: 999 } }, {
        set(k, v) { headers[k] = v; }, json(datos) { respuesta = datos; }
    });
    assert.deepEqual(respuesta, { success: true, data: detalle, message: 'Detalle de inscripción al cursillo de Matrimonio', errors: [] });
    assert.equal(headers['Cache-Control'], 'no-store');
});

test('Controller de detalle espera y propaga errores sin respuesta parcial', async () => {
    for (const status of [400, 401, 403, 404, 500, 503]) {
        let rechazar; let respondio = false;
        const fallo = new AppError('Detalle no disponible', status);
        const controller = new MatrimonioController({ obtenerInscripcionAdministracion: () =>
            new Promise((_resolve, reject) => { rechazar = reject; }) });
        const pendiente = controller.obtenerInscripcionAdministracion({ user: {}, params: { id: '9' } }, {
            set() {}, json() { respondio = true; }
        });
        assert.equal(respondio, false); rechazar(fallo);
        await assert.rejects(pendiente, error => error === fallo);
        assert.equal(respondio, false);
    }
});
