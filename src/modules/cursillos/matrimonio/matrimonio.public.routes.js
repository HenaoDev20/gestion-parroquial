import { Router } from 'express';
import { MatrimonioPublicController } from './matrimonio.public.controller.js';
import { MatrimonioPublicService } from './matrimonio.public.service.js';
import { MatrimonioService } from './matrimonio.service.js';
import { MatrimonioRepository } from './matrimonio.repository.js';
import { MatrimonioCrypto } from './matrimonio.crypto.js';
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
        try { crypto = new MatrimonioCrypto(); } catch {
            throw new AppError('El formulario de Matrimonio no está configurado',
                503, 'MATRIMONIO_NOT_CONFIGURED');
        }
        inscripciones = new MatrimonioService(
            new InscripcionesRepository(), new MatrimonioRepository(), crypto
        );
    }
    return inscripciones;
}

const controller = new MatrimonioPublicController(new MatrimonioPublicService(
    new CursillosService(new CursillosRepository()), obtenerInscripciones
));
router.get('/', asyncHandler(controller.oferta));
router.get('/grupos', asyncHandler(controller.grupos));
// Sin sesión ni permisos administrativos; hereda sameOrigin del montaje /api.
router.post('/inscripciones', asyncHandler(controller.inscribir));

export default router;
