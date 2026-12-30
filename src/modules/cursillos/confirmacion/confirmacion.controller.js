export class ConfirmacionController {
    constructor(service) {
        this.service = service;
    }

    inscribir = async (req, res) => {
        // La identidad procede de la sesión verificada, nunca del Body.
        const resultado = await this.service.inscribir(req.user, req.body);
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
                nombre_confirmando: i.nombre_confirmando, correo_contacto: i.correo_contacto,
                creado_en: i.creado_en, actualizado_en: i.actualizado_en
            })),
            message: 'Inscripciones de Confirmación para administración',
            errors: []
        });
    };

    obtenerInscripcionAdministracion = async (req, res) => {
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
                nombreConfirmando: detalle.nombreConfirmando, tipoDocumento: detalle.tipoDocumento,
                numeroDocumento: detalle.numeroDocumento, edadDeclarada: detalle.edadDeclarada,
                fechaBautismo: detalle.fechaBautismo, parroquiaBautismo: detalle.parroquiaBautismo,
                celularContacto: detalle.celularContacto,
                padrino: {
                    rol: detalle.padrino.rol, nombreCompleto: detalle.padrino.nombreCompleto,
                    cedula: detalle.padrino.cedula, ciudadExpedicion: detalle.padrino.ciudadExpedicion
                }
            },
            message: 'Detalle de inscripción al cursillo de Confirmación',
            errors: []
        });
    };

    aprobarInscripcion = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        // Identidad desde sesión e inscripción desde URL. Estado, aprobador
        // y fecha no se aceptan del Body; el Service coordina la transacción.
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
                : 'Inscripción al cursillo de Confirmación aprobada',
            errors: []
        });
    };

    #confirmacion(res, resultado) {
        // El Service devuelve el resultado tras COMMIT. Selección explícita:
        // no exponer confirmando, padrino, documentos, HMAC ni sobres cifrados.
        return res.status(201).json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado
            },
            message: 'Inscripción al cursillo de Confirmación registrada',
            errors: []
        });
    }

    // Las rutas usarán asyncHandler y el manejador de errores compartido.
}
