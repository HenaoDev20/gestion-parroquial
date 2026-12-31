export class BautismoController {

    // ============================================================
    // 1. RECIBIR EL SERVICE MEDIANTE INYECCIÓN DE DEPENDENCIAS
    // ============================================================

    constructor(service) {
        this.service = service;
    }


    // ============================================================
    // 2. CONFIRMAR LA INSCRIPCIÓN AL CURSILLO DE BAUTISMO
    // ============================================================

    inscribir = async (req, res) => {

        // La identidad procede del middleware de sesión, nunca del Body.
        // El Body contiene el formulario y el grupoId elegido al final.
        const usuario = req.user;
        const formulario = req.body;

        // El Service solo devuelve el resultado tras confirmar la transacción.
        const inscripcion = await this.service.inscribir(usuario, formulario);

        // Seleccionar explícitamente la respuesta: no devolver datos del niño,
        // familiares, documentos, HMAC ni sobres cifrados en la confirmación.
        return res.status(201).json({
            success: true,
            data: {
                id: inscripcion.id,
                grupoId: inscripcion.grupoId,
                radicado: inscripcion.radicado,
                estado: inscripcion.estado
            },
            message: 'Inscripción al cursillo de Bautismo registrada',
            errors: []
        });
    };

    // ============================================================
    // 3. LISTAR INSCRIPCIONES PARA ADMINISTRACIÓN
    // ============================================================

    listarInscripcionesAdministracion = async (req, res) => {
        // El Service comprueba el rol y toma la parroquia de la sesión.
        // Solo se trasladan los filtros admitidos desde la URL.
        const { grupoId, estado, limite, offset } = req.query;
        const inscripciones = await this.service.listarInscripcionesAdministracion(
            req.user, { grupoId, estado, limite, offset }
        );

        return res.json({
            success: true,
            data: inscripciones.map(inscripcion => ({
                id: inscripcion.id,
                radicado: inscripcion.radicado,
                estado: inscripcion.estado,
                grupo_id: inscripcion.grupo_id,
                grupo_nombre: inscripcion.grupo_nombre,
                nombre_nino: inscripcion.nombre_nino,
                correo_contacto: inscripcion.correo_contacto,
                creado_en: inscripcion.creado_en,
                actualizado_en: inscripcion.actualizado_en
            })),
            message: 'Inscripciones de Bautismo para administración',
            errors: []
        });
    };

    // ============================================================
    // 4. CONSULTAR EL FORMULARIO DE UNA INSCRIPCIÓN
    // ============================================================

    obtenerInscripcionAdministracion = async (req, res) => {
        // El detalle contiene documentos personales: evitar su almacenamiento
        // en cachés HTTP, incluso si la consulta termina con un error.
        res.set('Cache-Control', 'no-store');
        const detalle = await this.service.obtenerInscripcionAdministracion(
            req.user, req.params.id
        );

        // Exponer únicamente el contrato del detalle, no datos internos.
        return res.json({
            success: true,
            data: {
                id: detalle.id, radicado: detalle.radicado, estado: detalle.estado,
                grupoId: detalle.grupoId, grupoNombre: detalle.grupoNombre,
                correoContacto: detalle.correoContacto,
                creadoEn: detalle.creadoEn, actualizadoEn: detalle.actualizadoEn,
                nombreNino: detalle.nombreNino, sexo: detalle.sexo,
                nuip: detalle.nuip, fechaNacimiento: detalle.fechaNacimiento,
                familiares: detalle.familiares.map(familiar => ({
                    rol: familiar.rol, nombreCompleto: familiar.nombreCompleto,
                    cedula: familiar.cedula, ciudadExpedicion: familiar.ciudadExpedicion,
                    celular: familiar.celular, estadoCivil: familiar.estadoCivil
                }))
            },
            message: 'Detalle de inscripción al cursillo de Bautismo',
            errors: []
        });
    };

    // ============================================================
    // 5. APROBAR UNA INSCRIPCIÓN
    // ============================================================

    aprobarInscripcion = async (req, res) => {
        // Ni el estado ni la identidad del aprobador se toman del Body.
        // El Service devuelve éxito únicamente después de confirmar la transacción.
        res.set('Cache-Control', 'no-store');
        const resultado = await this.service.aprobarInscripcion(req.user, req.params.id);

        return res.json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado,
                aprobadoPor: resultado.aprobadoPor,
                aprobadoEn: resultado.aprobadoEn,
                yaAprobada: resultado.yaAprobada,
                ...(resultado.correo ? { correo: resultado.correo } : {})
            },
            message: resultado.yaAprobada
                ? 'La inscripción ya estaba aprobada; se conserva su aprobación original'
                : 'Inscripción al cursillo de Bautismo aprobada',
            errors: []
        });
    };

    // La ruta utilizará asyncHandler para enviar los errores al
    // errorHandler compartido, conservando los códigos definidos en Service.
}
