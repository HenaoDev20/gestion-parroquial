import { Router } from 'express';
import { CursillosController } from './cursillos.controller.js';
import { CursillosService } from './cursillos.service.js';
import { CursillosRepository } from './cursillos.repository.js';
import { requireAuth, requireRole } from '../../shared/auth/session.js';
import { asyncHandler } from '../../shared/http/asyncHandler.js';
import bautismoRouter from './bautismo/bautismo.routes.js';
import primeraComunionRouter from './primera-comunion/primera-comunion.routes.js';
import confirmacionRouter from './confirmacion/confirmacion.routes.js';
import matrimonioRouter from './matrimonio/matrimonio.routes.js';

// ============================================================
// 1. CREAR EL ROUTER Y CONECTAR LAS CAPAS
// ============================================================

const router = Router();

const repository = new CursillosRepository();
const service = new CursillosService(repository);
const controller = new CursillosController(service);


// ============================================================
// 2. AUTENTICAR ANTES DE EJECUTAR CUALQUIER OPERACIÓN
// ============================================================

// requireAuth verifica la sesión y proporciona req.user.parroquiaId.
// Catálogo y grupos abiertos son para cualquier usuario autenticado.
// Administración y escrituras aplican además el control de roles de cada ruta.
// Un catálogo público requeriría definir otro contexto fiable de parroquia.
router.use(requireAuth);

// Submódulo específico: hereda la sesión verificada del módulo padre.
router.use('/bautismo', bautismoRouter);
router.use('/primera-comunion', primeraComunionRouter);
router.use('/confirmacion', confirmacionRouter);
router.use('/matrimonio', matrimonioRouter);


// ============================================================
// 3. CONSULTAR EL CATÁLOGO ACTIVO
// ============================================================

// GET /api/cursillos, montado desde app.js.
router.get(
    '/',
    asyncHandler(controller.listarCatalogo)
);


// ============================================================
// 4. CONSULTAR LOS GRUPOS ABIERTOS DE UN TIPO DE CURSILLO
// ============================================================

// GET /api/cursillos/:codigo/grupos
// Ejemplo: /api/cursillos/bautismo/grupos.
// El Service valida y normaliza :codigo; el Repository filtra la parroquia.
// Esta consulta todavía no calcula cupos disponibles.
router.get(
    '/:codigo/grupos',
    asyncHandler(controller.listarGruposAbiertos)
);

// ============================================================
// 5. CREAR UN GRUPO (SECRETARÍA O PÁRROCO)
// ============================================================

// POST /api/cursillos/:codigo/grupos
// requireAuth ya se ejecutó. El Service valida los datos y la parroquia.
// El grupo se crea como BORRADOR; abrirlo será una operación posterior.
router.post(
    '/:codigo/grupos',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controller.crearGrupo)
);

// ============================================================
// 6. CONSULTAR GRUPOS PARA ADMINISTRACIÓN
// ============================================================

// GET /api/cursillos/:codigo/admin/grupos
// Incluye todos los estados y los grupos de catálogos desactivados.
// La parroquia procede de la sesión y se filtra en el Repository.
router.get(
    '/:codigo/admin/grupos',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controller.listarGruposAdministracion)
);

// ============================================================
// 7. CAMBIAR EL ESTADO DE UN GRUPO
// ============================================================

// PATCH /api/cursillos/:codigo/admin/grupos/:id/estado
// Body: { "estado": "ABIERTO" }.
// El Service valida la transición; la parroquia procede de la sesión.
router.patch(
    '/:codigo/admin/grupos/:id/estado',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controller.cambiarEstadoGrupo)
);

// ============================================================
// 8. EDITAR LOS DATOS DE UN GRUPO
// ============================================================

// PUT /api/cursillos/:codigo/admin/grupos/:id
// Recibe la representación completa de los campos editables.
// Los campos opcionales omitidos se guardan como NULL.
// El estado se modifica únicamente mediante el PATCH anterior.
router.put(
    '/:codigo/admin/grupos/:id',
    requireRole('secretaria', 'parroco'),
    asyncHandler(controller.editarGrupo)
);

// asyncHandler remite los errores al manejador compartido de Express.
export default router;
