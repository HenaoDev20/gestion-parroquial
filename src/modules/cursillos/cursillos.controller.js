export class CursillosController {

    // ============================================================
    // 1. RECIBIR EL SERVICIO MEDIANTE INYECCIÓN DE DEPENDENCIAS
    // ============================================================

    constructor(service) {
        this.service = service;
    }


    // ============================================================
    // 2. LISTAR EL CATÁLOGO ACTIVO DE LA PARROQUIA
    // ============================================================

    listarCatalogo = async (req, res) => {

        // Las futuras rutas deben aplicar requireAuth antes del Controller.
        // La parroquia se obtiene de la identidad verificada, no del cliente.
        const parroquiaId = req.user.parroquiaId;

        const cursillos = await this.service.listarCatalogo(parroquiaId);

        return res.json({
            success: true,
            data: cursillos,
            message: 'Catálogo de cursillos',
            errors: []
        });
    };


    // ============================================================
    // 3. LISTAR LOS GRUPOS ABIERTOS DEL CURSILLO SOLICITADO
    // ============================================================

    listarGruposAbiertos = async (req, res) => {

        const parroquiaId = req.user.parroquiaId;

        // Se utilizará el parámetro :codigo en la futura ruta.
        // El Service se encarga de validarlo y normalizarlo.
        const codigo = req.params.codigo;

        const grupos = await this.service.listarGruposAbiertos(
            parroquiaId,
            codigo
        );

        return res.json({
            success: true,
            data: grupos,
            message: 'Grupos abiertos de cursillos',
            errors: []
        });
    };

    // ============================================================
    // 4. CREAR UN GRUPO DEL CURSILLO SOLICITADO
    // ============================================================

    crearGrupo = async (req, res) => {

        // El Service comprueba permisos y obtiene la parroquia de req.user.
        // El Controller no toma identidad ni parroquia desde el formulario.
        const usuario = req.user;
        const codigo = req.params.codigo;
        const datos = req.body;

        const grupo = await this.service.crearGrupo(usuario, codigo, datos);

        // 201 indica que la creación terminó correctamente.
        return res.status(201).json({
            success: true,
            data: grupo,
            message: 'Grupo de cursillo creado',
            errors: []
        });
    };

    // ============================================================
    // 5. LISTAR LOS GRUPOS PARA ADMINISTRACIÓN
    // ============================================================

    listarGruposAdministracion = async (req, res) => {

        // El Service comprueba el rol y obtiene la parroquia de la sesión.
        // No se acepta una parroquia alternativa desde query o body.
        const usuario = req.user;
        const codigo = req.params.codigo;

        const grupos = await this.service.listarGruposAdministracion(
            usuario,
            codigo
        );

        return res.json({
            success: true,
            data: grupos,
            message: 'Grupos de cursillos para administración',
            errors: []
        });
    };

    // ============================================================
    // 6. CAMBIAR EL ESTADO DE UN GRUPO
    // ============================================================

    cambiarEstadoGrupo = async (req, res) => {

        // Identidad desde la sesión; código e identificador desde la URL.
        // Del formulario solo se toma el nuevo estado, nunca el estado previo.
        const usuario = req.user;
        const codigo = req.params.codigo;
        const grupoId = req.params.id;
        const estado = req.body?.estado;

        const grupo = await this.service.cambiarEstadoGrupo(
            usuario,
            codigo,
            grupoId,
            estado
        );

        // Una actualización exitosa responde HTTP 200 con el grupo actualizado.
        return res.json({
            success: true,
            data: grupo,
            message: 'Estado del grupo actualizado',
            errors: []
        });
    };

    // ============================================================
    // 7. EDITAR LOS DATOS DE UN GRUPO
    // ============================================================

    editarGrupo = async (req, res) => {

        // Identidad verificada desde la sesión; grupo y cursillo desde la URL.
        // El Service valida el Body y selecciona solo los campos editables.
        const usuario = req.user;
        const codigo = req.params.codigo;
        const grupoId = req.params.id;
        const datos = req.body;

        const grupo = await this.service.editarGrupo(
            usuario,
            codigo,
            grupoId,
            datos
        );

        // HTTP 200: devuelve los datos guardados, manteniendo el estado previo.
        return res.json({
            success: true,
            data: grupo,
            message: 'Datos del grupo actualizados',
            errors: []
        });
    };

    // Los errores se propagan al asyncHandler de las rutas.
    // El errorHandler compartido construirá las respuestas de error.
}
