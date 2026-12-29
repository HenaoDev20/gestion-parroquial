import { AppError } from '../../../shared/errors/AppError.js';

export class PrimeraComunionController {
    constructor(service, { obtenerParroquiaPublica = () => process.env.PUBLIC_PARROQUIA_ID } = {}) {
        this.service = service;
        this.obtenerParroquiaPublica = obtenerParroquiaPublica;
    }

    inscribir = async (req, res) => {
        // La identidad procede del middleware de sesión, nunca del formulario.
        const resultado = await this.service.inscribir(req.user, req.body);
        return this.#confirmacion(res, resultado);
    };

    inscribirVisitante = async (req, res) => {
        // El visitante no elige una parroquia arbitraria desde Body/query.
        const valor = this.obtenerParroquiaPublica();
        if (typeof valor !== 'string' || !/^\d+$/.test(valor)
            || !Number.isSafeInteger(Number(valor)) || Number(valor) < 1) {
            throw new AppError('La parroquia pública no está configurada', 503, 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        }
        const resultado = await this.service.inscribirVisitante(Number(valor), req.body);
        return this.#confirmacion(res, resultado);
    };

    listarInscripcionesAdministracion = async (req, res) => {
        const { grupoId, estado, limite, offset } = req.query;
        const inscripciones = await this.service.listarInscripcionesAdministracion(
            req.user, { grupoId, estado, limite, offset }
        );
        return res.json({
            success: true,
            data: inscripciones.map(i => ({
                id: i.id, radicado: i.radicado, estado: i.estado,
                grupo_id: i.grupo_id, grupo_nombre: i.grupo_nombre,
                nombre_nino: i.nombre_nino, correo_contacto: i.correo_contacto,
                creado_en: i.creado_en, actualizado_en: i.actualizado_en
            })),
            message: 'Inscripciones de Primera Comunión para administración',
            errors: []
        });
    };

    obtenerInscripcionAdministracion = async (req, res) => {
        // Impedir almacenamiento en cachés HTTP de documentos personales.
        res.set('Cache-Control', 'no-store');
        const detalle = await this.service.obtenerInscripcionAdministracion(req.user, req.params.id);
        return res.json({
            success: true,
            data: {
                id: detalle.id, radicado: detalle.radicado, estado: detalle.estado,
                grupoId: detalle.grupoId, grupoNombre: detalle.grupoNombre,
                correoContacto: detalle.correoContacto,
                creadoEn: detalle.creadoEn, actualizadoEn: detalle.actualizadoEn,
                aprobadoPor: detalle.aprobadoPor, aprobadoEn: detalle.aprobadoEn,
                primerNombreNino: detalle.primerNombreNino, segundoNombreNino: detalle.segundoNombreNino,
                primerApellidoNino: detalle.primerApellidoNino, segundoApellidoNino: detalle.segundoApellidoNino,
                sexoNino: detalle.sexoNino, documentoNino: detalle.documentoNino,
                fechaNacimiento: detalle.fechaNacimiento, parroquiaBautismo: detalle.parroquiaBautismo,
                ciudadDeptoBautismo: detalle.ciudadDeptoBautismo, telefonoContacto: detalle.telefonoContacto,
                progenitores: detalle.progenitores.map(p => ({
                    rol: p.rol, nombreCompleto: p.nombreCompleto,
                    documento: p.documento, expedicionDocumento: p.expedicionDocumento
                }))
            },
            message: 'Detalle de inscripción al cursillo de Primera Comunión',
            errors: []
        });
    };

    aprobarInscripcion = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        // Estado y aprobador no se aceptan del Body: los determina el Service.
        const resultado = await this.service.aprobarInscripcion(req.user, req.params.id);
        return res.json({
            success: true,
            data: {
                id: resultado.id, grupoId: resultado.grupoId,
                radicado: resultado.radicado, estado: resultado.estado,
                aprobadoPor: resultado.aprobadoPor, aprobadoEn: resultado.aprobadoEn,
                yaAprobada: resultado.yaAprobada,
                ...(resultado.correo ? { correo: resultado.correo } : {})
            },
            message: resultado.yaAprobada
                ? 'La inscripción ya estaba aprobada; se conserva su aprobación original'
                : 'Inscripción al cursillo de Primera Comunión aprobada',
            errors: []
        });
    };

    #confirmacion(res, resultado) {
        // El Service solo devuelve éxito después del COMMIT. No exponer datos
        // del participante, progenitores, documentos, huellas ni sobres cifrados.
        return res.status(201).json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado
            },
            message: 'Inscripción al cursillo de Primera Comunión registrada',
            errors: []
        });
    }

    // Las rutas utilizarán asyncHandler y el manejador de errores compartido.
}
