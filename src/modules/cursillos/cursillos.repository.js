import { pool } from '../../database/pool.js';

export class CursillosRepository {

    // Permite usar el pool compartido o inyectar una conexión de prueba.
    constructor(db = pool) {
        this.db = db;
    }


    // ============================================================
    // 1. LISTAR EL CATÁLOGO ACTIVO DE UNA PARROQUIA
    // ============================================================

    async listarCatalogo(parroquiaId) {

        const sql = `
            SELECT
                id,
                codigo,
                nombre,
                descripcion
            FROM cursillos
            WHERE parroquia_id = $1
              AND activo = TRUE
            ORDER BY nombre, id
        `;

        const parametros = [parroquiaId];

        const { rows } = await this.db.query(sql, parametros);

        return rows;
    }


    // ============================================================
    // 2. LISTAR GRUPOS ABIERTOS DE UN TIPO DE CURSILLO
    // ============================================================

    // El futuro Service recibirá la parroquia del contexto autenticado
    // y validará el código (BAUTISMO, PRIMERA_COMUNION, etc.).
    // ABIERTO es el estado del grupo, no una garantía de cupos libres.
    // La ocupación se incorporará cuando existan las inscripciones.
    async listarGruposAbiertos(parroquiaId, codigo) {

        const sql = `
            SELECT
                g.id,
                g.cursillo_id,
                g.nombre,
                g.descripcion,
                g.fecha_inicio,
                g.fecha_fin,
                g.hora_inicio,
                g.hora_fin,
                g.dias_semana,
                g.aula,
                g.responsable_nombre,
                g.cupo_maximo,
                g.estado
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id
               AND c.parroquia_id = g.parroquia_id
            WHERE g.parroquia_id = $1
              AND c.codigo = $2
              AND c.activo = TRUE
              AND g.estado = 'ABIERTO'
            ORDER BY g.fecha_inicio, g.hora_inicio NULLS LAST, g.id
        `;

        const parametros = [parroquiaId, codigo];

        const { rows } = await this.db.query(sql, parametros);

        // Sin resultados devuelve [], igual que listarCatalogo.
        // Los errores de PostgreSQL se propagan hacia las capas superiores.
        return rows;
    }

    // ============================================================
    // 3. CREAR UN GRUPO DENTRO DEL CATÁLOGO ACTIVO DE LA PARROQUIA
    // ============================================================

    // El Service proporcionará los datos validados y normalizados.
    // parroquiaId procederá de la sesión; no se utiliza datos.parroquiaId.
    async crearGrupo(parroquiaId, codigo, datos) {

        // INSERT ... SELECT obtiene el cursillo_id desde el catálogo, en vez
        // de aceptar un identificador de cursillo enviado por el formulario.
        // Si el catálogo no existe en esta parroquia o está inactivo, no inserta.
        const sql = `
            INSERT INTO cursillo_grupos (
                parroquia_id,
                cursillo_id,
                nombre,
                descripcion,
                fecha_inicio,
                fecha_fin,
                hora_inicio,
                hora_fin,
                dias_semana,
                aula,
                responsable_nombre,
                cupo_maximo
            )
            SELECT
                c.parroquia_id,
                c.id,
                $3, $4, $5, $6, $7,
                $8, $9, $10, $11, $12
            FROM cursillos c
            WHERE c.parroquia_id = $1
              AND c.codigo = $2
              AND c.activo = TRUE
            RETURNING
                id,
                parroquia_id,
                cursillo_id,
                nombre,
                descripcion,
                fecha_inicio,
                fecha_fin,
                hora_inicio,
                hora_fin,
                dias_semana,
                aula,
                responsable_nombre,
                cupo_maximo,
                estado,
                creado_en,
                actualizado_en
        `;

        const parametros = [
            parroquiaId,
            codigo,
            datos.nombre,
            datos.descripcion ?? null,
            datos.fechaInicio,
            datos.fechaFin,
            datos.horaInicio ?? null,
            datos.horaFin ?? null,
            datos.diasSemana ?? null,
            datos.aula ?? null,
            datos.responsableNombre ?? null,
            datos.cupoMaximo
        ];

        // Una sola sentencia es atómica: no necesita BEGIN/COMMIT explícitos.
        // El estado inicial BORRADOR y las fechas de auditoría usan los
        // valores predeterminados de la migración 003, sin aceptar datos.estado.
        const { rows } = await this.db.query(sql, parametros);

        // El Service traducirá null a un error de catálogo no disponible.
        // Los errores SQL se propagan, sin ocultar fallos como si fueran éxito.
        return rows[0] ?? null;
    }

    // ============================================================
    // 4. LISTAR GRUPOS PARA ADMINISTRACIÓN
    // ============================================================

    // Incluye BORRADOR, ABIERTO, CERRADO y FINALIZADO, incluso cuando
    // el catálogo se haya desactivado. No sustituye la consulta de oferta.
    // El futuro Service verificará el rol administrativo y validará el código.
    async listarGruposAdministracion(parroquiaId, codigo) {

        const sql = `
            SELECT
                g.id,
                g.parroquia_id,
                g.cursillo_id,
                c.codigo AS cursillo_codigo,
                c.nombre AS cursillo_nombre,
                c.activo AS cursillo_activo,
                g.nombre,
                g.descripcion,
                g.fecha_inicio,
                g.fecha_fin,
                g.hora_inicio,
                g.hora_fin,
                g.dias_semana,
                g.aula,
                g.responsable_nombre,
                g.cupo_maximo,
                g.estado,
                g.creado_en,
                g.actualizado_en
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id
               AND c.parroquia_id = g.parroquia_id
            WHERE g.parroquia_id = $1
              AND c.codigo = $2
            ORDER BY g.fecha_inicio DESC, g.hora_inicio NULLS LAST, g.id DESC
        `;

        const parametros = [parroquiaId, codigo];

        const { rows } = await this.db.query(sql, parametros);

        // Sin grupos devuelve []; los errores SQL se propagan.
        // La capacidad es la configurada, no los cupos libres.
        return rows;
    }

    // ============================================================
    // 5. CONSULTAR UN GRUPO ANTES DE UNA OPERACIÓN ADMINISTRATIVA
    // ============================================================

    async buscarGrupoAdministracion(parroquiaId, codigo, grupoId) {

        const sql = `
            SELECT
                g.id,
                g.parroquia_id,
                g.cursillo_id,
                g.estado,
                g.fecha_inicio,
                g.fecha_fin,
                g.cupo_maximo,
                c.activo AS cursillo_activo
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id
               AND c.parroquia_id = g.parroquia_id
            WHERE g.parroquia_id = $1
              AND c.codigo = $2
              AND g.id = $3
        `;

        const { rows } = await this.db.query(sql, [parroquiaId, codigo, grupoId]);

        // No se distingue un grupo inexistente de uno ajeno a esta parroquia.
        return rows[0] ?? null;
    }


    // ============================================================
    // 6. ACTUALIZAR ESTADO SI EL GRUPO CONSERVA EL ESTADO ESPERADO
    // ============================================================

    // El Service determinará si la transición está permitida y comprobará
    // permisos. estadoEsperado es el estado leído del grupo, no del formulario.
    async actualizarEstadoGrupo(parroquiaId, codigo, grupoId, estadoEsperado, nuevoEstado) {

        const sql = `
            UPDATE cursillo_grupos g
            SET estado = $5,
                actualizado_en = NOW()
            FROM cursillos c
            WHERE c.id = g.cursillo_id
              AND c.parroquia_id = g.parroquia_id
              AND g.parroquia_id = $1
              AND c.codigo = $2
              AND g.id = $3
              AND g.estado = $4
              AND ($5 <> 'ABIERTO' OR c.activo = TRUE)
            RETURNING
                g.id,
                g.parroquia_id,
                g.cursillo_id,
                g.nombre,
                g.descripcion,
                g.fecha_inicio,
                g.fecha_fin,
                g.hora_inicio,
                g.hora_fin,
                g.dias_semana,
                g.aula,
                g.responsable_nombre,
                g.cupo_maximo,
                g.estado,
                g.creado_en,
                g.actualizado_en
        `;

        const parametros = [parroquiaId, codigo, grupoId, estadoEsperado, nuevoEstado];
        const { rows } = await this.db.query(sql, parametros);

        // Una sola sentencia actualiza de forma atómica. Si el grupo cambió
        // desde la lectura (o el catálogo se desactivó antes de abrirlo), no
        // sobrescribe el cambio. El Service interpretará null como conflicto
        // después de haber comprobado previamente la existencia del grupo.
        return rows[0] ?? null;
    }

    // ============================================================
    // 7. EDITAR LOS DATOS DE UN GRUPO SIN CAMBIAR SU ESTADO
    // ============================================================

    // Recibe todos los campos editables, previamente validados por el Service.
    // Los opcionales omitidos se guardan como NULL: no es una edición parcial.
    // estadoEsperado procede de la lectura previa, nunca del formulario.
    async actualizarGrupo(parroquiaId, codigo, grupoId, estadoEsperado, datos) {

        const sql = `
            UPDATE cursillo_grupos g
            SET nombre = $5,
                descripcion = $6,
                fecha_inicio = $7,
                fecha_fin = $8,
                hora_inicio = $9,
                hora_fin = $10,
                dias_semana = $11,
                aula = $12,
                responsable_nombre = $13,
                cupo_maximo = $14,
                actualizado_en = NOW()
            FROM cursillos c
            WHERE c.id = g.cursillo_id
              AND c.parroquia_id = g.parroquia_id
              AND g.parroquia_id = $1
              AND c.codigo = $2
              AND g.id = $3
              AND g.estado = $4
            RETURNING
                g.id,
                g.parroquia_id,
                g.cursillo_id,
                g.nombre,
                g.descripcion,
                g.fecha_inicio,
                g.fecha_fin,
                g.hora_inicio,
                g.hora_fin,
                g.dias_semana,
                g.aula,
                g.responsable_nombre,
                g.cupo_maximo,
                g.estado,
                g.creado_en,
                g.actualizado_en
        `;

        const parametros = [
            parroquiaId,
            codigo,
            grupoId,
            estadoEsperado,
            datos.nombre,
            datos.descripcion ?? null,
            datos.fechaInicio,
            datos.fechaFin,
            datos.horaInicio ?? null,
            datos.horaFin ?? null,
            datos.diasSemana ?? null,
            datos.aula ?? null,
            datos.responsableNombre ?? null,
            datos.cupoMaximo
        ];

        const { rows } = await this.db.query(sql, parametros);

        // No cambia parroquia, cursillo, estado ni fecha de creación.
        // Si el grupo ya no coincide con los filtros o cambió de estado,
        // devuelve null. El futuro Service decidirá cómo informar el conflicto.
        // Esta condición no detecta dos ediciones de datos con el mismo estado.
        return rows[0] ?? null;
    }

}
