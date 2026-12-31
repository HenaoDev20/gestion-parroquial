import { Router } from 'express';
import { PrimeraComunionController } from './primera-comunion.controller.js';
import { PrimeraComunionService } from './primera-comunion.service.js';
import { PrimeraComunionRepository } from './primera-comunion.repository.js';
import { PrimeraComunionCrypto } from './primera-comunion.crypto.js';
import { PrimeraComunionPublicService } from './primera-comunion.public.service.js';
import { PrimeraComunionPublicController } from './primera-comunion.public.controller.js';
import { CursillosService } from '../cursillos.service.js';
import { CursillosRepository } from '../cursillos.repository.js';
import { InscripcionesRepository } from '../shared/inscripciones.repository.js';
import { NotificacionesCursillosRepository } from '../shared/notificaciones.repository.js';
import { ConfirmacionCursillosEmail } from '../shared/confirmacion.email.js';
import { ConfirmacionesCursillosService } from '../shared/confirmaciones.service.js';
import { requireRole } from '../../../shared/auth/session.js';
import { asyncHandler } from '../../../shared/http/asyncHandler.js';
import { AppError } from '../../../shared/errors/AppError.js';

const router = Router();
export const primeraComunionPublicRouter = Router();
let controller;
const controllerConsultas = new PrimeraComunionController(
    new PrimeraComunionService(new InscripcionesRepository(), new PrimeraComunionRepository(), null, undefined,
        new ConfirmacionesCursillosService(new NotificacionesCursillosRepository(), new ConfirmacionCursillosEmail()))
);

function prepararFormulario(_req, _res, next) {
    if (!controller) {
        let crypto;
        try { crypto = new PrimeraComunionCrypto(); } catch {
            return next(new AppError('El formulario de Primera Comunión no está configurado',
                503, 'PRIMERA_COMUNION_NOT_CONFIGURED'));
        }
        controller = new PrimeraComunionController(new PrimeraComunionService(
            new InscripcionesRepository(), new PrimeraComunionRepository(), crypto
        ));
    }
    next();
}

// Hereda requireAuth de cursillos.routes.js. El grupo abierto se consulta
// mediante la ruta general /api/cursillos/primera_comunion/grupos.
router.post('/inscripciones', requireRole('feligrés', 'secretaria', 'parroco'),
    prepararFormulario, asyncHandler((req, res) => controller.inscribir(req, res)));

// Heredan la sesión del módulo padre; el router público no monta estas rutas.
router.get('/admin/inscripciones', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.listarInscripcionesAdministracion));

router.get('/admin/inscripciones/:id', requireRole('secretaria', 'parroco'),
    (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    prepararFormulario,
    asyncHandler((req, res) => controller.obtenerInscripcionAdministracion(req, res)));

// La aprobación no necesita claves ni Body. Hereda sesión y control de Origin.
router.patch('/admin/inscripciones/:id/aprobar', requireRole('secretaria', 'parroco'),
    asyncHandler(controllerConsultas.aprobarInscripcion));

// Alta pública sin cuenta; el correo es contacto, no sesión ni identidad.
// Ambos montajes heredan sameOrigin de /api en app.js.
const ofertaPublica = new PrimeraComunionPublicController(
    new PrimeraComunionPublicService(new CursillosService(new CursillosRepository()))
);
primeraComunionPublicRouter.get('/', asyncHandler(ofertaPublica.oferta));
primeraComunionPublicRouter.get('/grupos', asyncHandler(ofertaPublica.grupos));
primeraComunionPublicRouter.post('/inscripciones', prepararFormulario,
    asyncHandler((req, res) => controller.inscribirVisitante(req, res)));

export default router;
