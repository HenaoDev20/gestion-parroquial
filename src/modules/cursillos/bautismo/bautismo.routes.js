import { Router } from 'express';
import { BautismoController } from './bautismo.controller.js';
import { BautismoService } from './bautismo.service.js';
import { BautismoRepository } from './bautismo.repository.js';
import { BautismoCrypto } from './bautismo.crypto.js';
import { InscripcionesRepository } from '../shared/inscripciones.repository.js';
import { NotificacionesCursillosRepository } from '../shared/notificaciones.repository.js';
import { ConfirmacionCursillosEmail } from '../shared/confirmacion.email.js';
import { ConfirmacionesCursillosService } from '../shared/confirmaciones.service.js';
import { requireRole } from '../../../shared/auth/session.js';
import { asyncHandler } from '../../../shared/http/asyncHandler.js';
import { AppError } from '../../../shared/errors/AppError.js';

const router = Router();
let controller;

// El listado y la aprobación no necesitan cargar claves de cifrado.
const controllerAdministracion = new BautismoController(
    new BautismoService(new InscripcionesRepository(), new BautismoRepository(), null, undefined,
        new ConfirmacionesCursillosService(new NotificacionesCursillosRepository(), new ConfirmacionCursillosEmail()))
);

// Este router se monta DESPUÉS de requireAuth en cursillos.routes.js.
// La sesión ya está verificada: no repetir la consulta de usuario a la base.
// Las claves se cargan al inscribir o consultar el detalle, no al arrancar.
function prepararFormulario(_req, _res, next) {
    if (!controller) {
        let crypto;
        try {
            crypto = new BautismoCrypto();
        } catch {
            return next(new AppError(
                'El formulario de Bautismo no está configurado. Contacta con la parroquia',
                503,
                'BAUTISMO_NOT_CONFIGURED'
            ));
        }
        const service = new BautismoService(
            new InscripcionesRepository(), new BautismoRepository(), crypto
        );
        controller = new BautismoController(service);
    }
    next();
}

// GET /api/cursillos/bautismo/admin/inscripciones
// Filtros opcionales: grupoId, estado, limite y offset.
router.get(
    '/admin/inscripciones',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controllerAdministracion.listarInscripcionesAdministracion)
);

// POST /api/cursillos/bautismo/inscripciones
// Body: campos planos de bautismo.html más grupoId.
// La creación es para el usuario de sesión; el Body no define identidad.
router.post(
    '/inscripciones',
    requireRole('feligrés', 'secretaria', 'parroco'),
    prepararFormulario,
    asyncHandler((req, res) => controller.inscribir(req, res))
);

// GET /api/cursillos/bautismo/admin/inscripciones/:id
// El detalle requiere las claves; el listado anterior continúa sin necesitarlas.
router.get(
    '/admin/inscripciones/:id',
    requireRole('secretaria', 'parroco'),
    (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    prepararFormulario,
    asyncHandler((req, res) => controller.obtenerInscripcionAdministracion(req, res))
);

// PATCH /api/cursillos/bautismo/admin/inscripciones/:id/aprobar
// Sin Body: identidad, estado y fecha los determina el servidor.
// Hereda requireAuth del padre y sameOrigin del montaje de /api.
router.patch(
    '/admin/inscripciones/:id/aprobar',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controllerAdministracion.aprobarInscripcion)
);

// El GET /bautismo/grupos sigue resuelto por la ruta general de cursillos.
// Tras configurar/cambiar las claves, reiniciar el proceso del servidor.
export default router;
