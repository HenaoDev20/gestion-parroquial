export class MatrimonioController {
    constructor(service) {
        this.service = service;
    }

    listarInscripcionesAdministracion = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const { grupoId, estado, limite, offset } = req.query;
        const inscripciones = await this.service.listarInscripcionesAdministracion(
            req.user, { grupoId, estado, limite, offset }
        );
        return res.json({
            success: true,
            data: inscripciones.map(i => ({
                id: i.id, radicado: i.radicado, estado: i.estado,
                grupo_id: i.grupo_id, grupo_nombre: i.grupo_nombre,
                nombre_contrayente_1: i.nombre_contrayente_1,
                nombre_contrayente_2: i.nombre_contrayente_2,
                correo_contrayente_1: i.correo_contrayente_1,
                correo_contrayente_2: i.correo_contrayente_2,
                fecha_probable_boda: i.fecha_probable_boda, parroquia_boda: i.parroquia_boda,
                creado_en: i.creado_en, actualizado_en: i.actualizado_en
            })),
            message: 'Inscripciones de Matrimonio para administración',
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
                fechaProbableBoda: detalle.fechaProbableBoda, parroquiaBoda: detalle.parroquiaBoda,
                creadoEn: detalle.creadoEn, actualizadoEn: detalle.actualizadoEn,
                aprobadoPor: detalle.aprobadoPor, aprobadoEn: detalle.aprobadoEn,
                contrayentes: detalle.contrayentes.map(persona => ({
                    posicion: persona.posicion, nombreCompleto: persona.nombreCompleto,
                    cedula: persona.cedula, celular: persona.celular, correo: persona.correo
                }))
            },
            message: 'Detalle de inscripción al cursillo de Matrimonio',
            errors: []
        });
    };

    aprobarInscripcion = async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const resultado = await this.service.aprobarInscripcion(req.user, req.params.id);
        return res.json({
            success: true,
            data: {
                id: resultado.id, grupoId: resultado.grupoId,
                radicado: resultado.radicado, estado: resultado.estado,
                aprobadoPor: resultado.aprobadoPor, aprobadoEn: resultado.aprobadoEn,
                yaAprobada: resultado.yaAprobada,
                ...(resultado.correos ? { correos: resultado.correos.map(correo => ({
                    posicion: correo.posicion, estado: correo.estado,
                    ...(correo.errorCodigo ? { errorCodigo: correo.errorCodigo } : {})
                })) } : {})
            },
            message: resultado.yaAprobada
                ? 'La inscripción ya estaba aprobada; se conserva su aprobación original'
                : 'Inscripción al cursillo de Matrimonio aprobada',
            errors: []
        });
    };

    inscribir = async (req, res) => {
        // La identidad procede de la sesión verificada por el middleware.
        const resultado = await this.service.inscribir(req.user, req.body);
        // El Service devuelve el resultado después del COMMIT. Seleccionar
        // campos evita exponer personas, correos, documentos o datos cifrados.
        return res.status(201).json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado
            },
            message: 'Inscripción al cursillo de Matrimonio registrada',
            errors: []
        });
    };
}
