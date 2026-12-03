import { Router } from 'express';
import { BautismoPublicController } from './bautismo.public.controller.js';
import { BautismoPublicService } from './bautismo.public.service.js';
import { BautismoService } from './bautismo.service.js';
import { BautismoRepository } from './bautismo.repository.js';
import { BautismoCrypto } from './bautismo.crypto.js';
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
        try { crypto = new BautismoCrypto(); } catch {
            throw new AppError('La inscripción no está configurada', 503, 'BAUTISMO_NOT_CONFIGURED');
        }
        inscripciones = new BautismoService(new InscripcionesRepository(), new BautismoRepository(), crypto);
    }
    return inscripciones;
}
const service = new BautismoPublicService(new CursillosService(new CursillosRepository()), obtenerInscripciones);
const controller = new BautismoPublicController(service);
// Sin autenticación por correo ni cookie de administrador: solo oferta y alta.
router.get('/', asyncHandler(controller.oferta));
router.get('/grupos', asyncHandler(controller.grupos));
router.post('/inscripciones', asyncHandler(controller.inscribir));
export default router;
