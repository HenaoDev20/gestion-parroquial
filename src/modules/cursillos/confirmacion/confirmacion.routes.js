import { Router } from 'express';
import { ConfirmacionController } from './confirmacion.controller.js';
import { ConfirmacionService } from './confirmacion.service.js';
import { ConfirmacionRepository } from './confirmacion.repository.js';
import { ConfirmacionCrypto } from './confirmacion.crypto.js';
import { InscripcionesRepository } from '../shared/inscripciones.repository.js';
import { NotificacionesCursillosRepository } from '../shared/notificaciones.repository.js';
import { ConfirmacionCursillosEmail } from '../shared/confirmacion.email.js';
import { ConfirmacionesCursillosService } from '../shared/confirmaciones.service.js';
import { requireRole } from '../../../shared/auth/session.js';
import { asyncHandler } from '../../../shared/http/asyncHandler.js';
import { AppError } from '../../../shared/errors/AppError.js';

const router = Router();
let controller;
// El listado y la aprobación no necesitan claves ni descifrar datos personales.
const controllerConsultas = new ConfirmacionController(
    new ConfirmacionService(new InscripcionesRepository(), new ConfirmacionRepository(), null, undefined,
        new ConfirmacionesCursillosService(new NotificacionesCursillosRepository(), new ConfirmacionCursillosEmail()))
);

function prepararFormulario(_req, _res, next) {
    if (!controller) {
        let crypto;
        try { crypto = new ConfirmacionCrypto(); } catch {
            return next(new AppError('El formulario de Confirmación no está configurado',
                503, 'CONFIRMACION_NOT_CONFIGURED'));
        }
        controller = new ConfirmacionController(new ConfirmacionService(
            new InscripcionesRepository(), new ConfirmacionRepository(), crypto
        ));
    }
    next();
}

// Este router hereda requireAuth del módulo padre; evita repetir la consulta
// del usuario. El Body no determina la identidad de quien se inscribe.
router.post('/inscripciones', requireRole('feligrés', 'secretaria', 'parroco'),
    prepararFormulario, asyncHandler((req, res) => controller.inscribir(req, res)));

// Administración: hereda requireAuth del padre y exige además rol autorizado.
router.get('/admin/inscripciones', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.listarInscripcionesAdministracion));

router.get('/admin/inscripciones/:id', requireRole('secretaria', 'parroco'),
    (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    prepararFormulario,
    asyncHandler((req, res) => controller.obtenerInscripcionAdministracion(req, res)));

// Sin Body: estado, administrador y fecha los determina el servidor.
// Hereda sesión del padre y control de Origin del montaje /api.
router.patch('/admin/inscripciones/:id/aprobar', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.aprobarInscripcion));

export default router;
