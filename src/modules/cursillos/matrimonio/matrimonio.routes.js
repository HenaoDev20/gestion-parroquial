import { Router } from 'express';
import { MatrimonioController } from './matrimonio.controller.js';
import { MatrimonioService } from './matrimonio.service.js';
import { MatrimonioRepository } from './matrimonio.repository.js';
import { MatrimonioCrypto } from './matrimonio.crypto.js';
import { InscripcionesRepository } from '../shared/inscripciones.repository.js';
import { MatrimonioNotificacionesRepository } from './matrimonio.notificaciones.repository.js';
import { MatrimonioConfirmacionesService } from './matrimonio.confirmaciones.service.js';
import { ConfirmacionCursillosEmail } from '../shared/confirmacion.email.js';
import { requireRole } from '../../../shared/auth/session.js';
import { asyncHandler } from '../../../shared/http/asyncHandler.js';
import { AppError } from '../../../shared/errors/AppError.js';

const router = Router();
let controller;
// El listado y la aprobación no necesitan claves ni descifrar documentos.
const controllerConsultas = new MatrimonioController(
    new MatrimonioService(new InscripcionesRepository(), new MatrimonioRepository(), null, undefined,
        new MatrimonioConfirmacionesService(new MatrimonioNotificacionesRepository(), new ConfirmacionCursillosEmail()))
);

function prepararFormulario(_req, _res, next) {
    if (!controller) {
        let crypto;
        try { crypto = new MatrimonioCrypto(); } catch {
            return next(new AppError('El formulario de Matrimonio no está configurado',
                503, 'MATRIMONIO_NOT_CONFIGURED'));
        }
        controller = new MatrimonioController(new MatrimonioService(
            new InscripcionesRepository(), new MatrimonioRepository(), crypto
        ));
    }
    next();
}

// Hereda requireAuth del módulo padre y sameOrigin del montaje /api.
// Las claves se cargan al registrar o consultar documentos del formulario.
router.post('/inscripciones', requireRole('feligrés', 'secretaria', 'parroco'),
    prepararFormulario, asyncHandler((req, res) => controller.inscribir(req, res)));

router.get('/admin/inscripciones', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.listarInscripcionesAdministracion));

router.get('/admin/inscripciones/:id', requireRole('secretaria', 'parroco'),
    (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    prepararFormulario,
    asyncHandler((req, res) => controller.obtenerInscripcionAdministracion(req, res)));

// Sin Body: estado y auditoría se determinan en el servidor.
router.patch('/admin/inscripciones/:id/aprobar', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.aprobarInscripcion));

export default router;
