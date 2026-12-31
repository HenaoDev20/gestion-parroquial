import { Router } from 'express';
import { ConfirmacionPublicController } from './confirmacion.public.controller.js';
import { ConfirmacionPublicService } from './confirmacion.public.service.js';
import { ConfirmacionService } from './confirmacion.service.js';
import { ConfirmacionRepository } from './confirmacion.repository.js';
import { ConfirmacionCrypto } from './confirmacion.crypto.js';
import { InscripcionesRepository } from '../shared/inscripciones.repository.js';
import { CursillosRepository } from '../cursillos.repository.js';
import { CursillosService } from '../cursillos.service.js';
import { asyncHandler } from '../../../shared/http/asyncHandler.js';
import { AppError } from '../../../shared/errors/AppError.js';

const router = Router();
let inscripciones;
function obtenerInscripciones() {
    if (!inscripciones) {
        let crypto;
        try { crypto = new ConfirmacionCrypto(); } catch {
            throw new AppError('El formulario de Confirmación no está configurado',
                503, 'CONFIRMACION_NOT_CONFIGURED');
        }
        inscripciones = new ConfirmacionService(
            new InscripcionesRepository(), new ConfirmacionRepository(), crypto
        );
    }
    return inscripciones;
}

const controller = new ConfirmacionPublicController(new ConfirmacionPublicService(
    obtenerInscripciones, undefined, new CursillosService(new CursillosRepository())
));
router.get('/', asyncHandler(controller.oferta));
router.get('/grupos', asyncHandler(controller.grupos));
// Alta sin sesión; hereda el control de Origin del montaje /api.
router.post('/inscripciones', asyncHandler(controller.inscribir));

export default router;
