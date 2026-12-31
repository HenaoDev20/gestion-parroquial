import { pool } from '../../../database/pool.js';

// Persistencia específica del formulario de Bautismo.
// Las escrituras reciben el mismo client que usa la inscripción común.
// Quien coordine la operación debe hacer BEGIN, COMMIT/ROLLBACK y release.
// No usar este archivo con consultas independientes si se requiere atomicidad.
export class BautismoRepository {

    // Las lecturas independientes usan el pool; las escrituras mantienen
    // el client transaccional recibido explícitamente en cada método.
    constructor(db = pool) {
        this.db = db;
    }

    // ============================================================
    // LISTADO ADMINISTRATIVO DE INSCRIPCIONES DE BAUTISMO
    // ============================================================

    // El Service validará rol, filtros y paginación. La parroquia se obtendrá
    // de la sesión, nunca de un correo o parámetro enviado por el visitante.
    async listarInscripcionesAdministracion(parroquiaId, {
        grupoId = null, estado = null, limite = 50, offset = 0
    } = {}) {
        const sql = `
            SELECT
                i.id,
                i.radicado,
                i.estado,
                i.grupo_id,
                g.nombre AS grupo_nombre,
                b.nombre_nino,
                COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en,
                i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN bautismo_detalles b
                ON b.inscripcion_id = i.id AND b.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1
              AND c.codigo = 'BAUTISMO'
              AND ($2::bigint IS NULL OR i.grupo_id = $2)
              AND ($3::varchar IS NULL OR i.estado = $3)
            ORDER BY i.creado_en DESC, i.id DESC
            LIMIT $4 OFFSET $5
        `;
        const parametros = [parroquiaId, grupoId, estado, limite, offset];
        const { rows } = await this.db.query(sql, parametros);
        // Incluye solicitudes de visitantes sin cuenta y todos los estados,
        // incluso si el grupo finalizó o se desactivó el catálogo.
        // No selecciona documentos, HMAC, sobres ni fecha de nacimiento.
        return rows;
    }

    // Lectura interna para el Service: devuelve BYTEA sin descifrar.
    // Nunca enviar este resultado directamente como respuesta HTTP.
    async obtenerInscripcionAdministracion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.parroquia_id, i.radicado, i.estado,
                i.grupo_id, g.nombre AS grupo_nombre,
                COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en, i.actualizado_en,
                b.nombre_nino, b.sexo, b.nuip_cifrado,
                b.fecha_nacimiento_cifrada, b.version_clave
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN bautismo_detalles b
                ON b.inscripcion_id = i.id AND b.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2
                AND c.codigo = 'BAUTISMO'
        `, [parroquiaId, inscripcionId]);
        if (!rows.length) return null;

        const { rows: familiares } = await this.db.query(`
            SELECT id, rol, nombre_completo, cedula_cifrada,
                version_clave, ciudad_expedicion, celular, estado_civil
            FROM bautismo_familiares
            WHERE parroquia_id = $1 AND inscripcion_id = $2
            ORDER BY CASE rol
                WHEN 'PADRE' THEN 1 WHEN 'MADRE' THEN 2
                WHEN 'PADRINO' THEN 3 WHEN 'MADRINA' THEN 4
            END, id
        `, [parroquiaId, inscripcionId]);
        return { ...rows[0], familiares };
    }

    // Lectura mínima en la misma transacción: no carga ni descifra formularios.
    async bloquearInscripcionParaAprobacion(client, parroquiaId, inscripcionId) {
        const { rows } = await client.query(`
            SELECT i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN bautismo_detalles b
                ON b.inscripcion_id = i.id AND b.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'BAUTISMO'
            FOR UPDATE OF i
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

    // El Service aportará parroquia y aprobador desde la sesión verificada.
    // Usar el client de enTransaccion; solo actualiza pendientes una vez.
    // null significa que ninguna fila cumplió las condiciones; no distingue
    // públicamente entre registro ajeno, ausente o estado no aprobable.
    async aprobarInscripcion(client, parroquiaId, inscripcionId, aprobadoPor) {
        const { rows } = await client.query(`
            UPDATE cursillo_inscripciones AS i
            SET estado = 'APROBADA',
                aprobado_por = $3,
                aprobado_en = NOW(),
                actualizado_en = NOW()
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2
                AND g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
                AND c.codigo = 'BAUTISMO'
                AND i.estado = 'PENDIENTE_APROBACION'
                AND i.aprobado_por IS NULL AND i.aprobado_en IS NULL
                AND EXISTS (
                    SELECT 1 FROM bautismo_detalles b
                    WHERE b.inscripcion_id = i.id AND b.parroquia_id = i.parroquia_id
                )
                AND EXISTS (
                    SELECT 1 FROM usuarios u
                    WHERE u.id = $3 AND u.parroquia_id = i.parroquia_id
                        AND u.activo = TRUE AND u.rol IN ('secretaria', 'parroco')
                )
            RETURNING i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
        `, [parroquiaId, inscripcionId, aprobadoPor]);
        // La condición de estado se revalida al competir por la misma fila:
        // una segunda aprobación no sustituye la auditoría de la primera.
        // Aprobar no inserta otra inscripción ni consume un cupo adicional.
        return rows[0] ?? null;
    }

    // Ejecutar después del bloqueo del grupo en la transacción compartida.
    async existeInscripcionActiva(client, parroquiaId, grupoId, nuipHmac, estados) {
        const { rowCount } = await client.query(`
            SELECT 1
            FROM bautismo_detalles b
            INNER JOIN cursillo_inscripciones i
                ON i.id = b.inscripcion_id AND i.parroquia_id = b.parroquia_id
            WHERE i.parroquia_id = $1
              AND i.grupo_id = $2
              AND b.nuip_hmac = $3
              AND i.estado = ANY($4::varchar[])
            LIMIT 1
        `, [parroquiaId, grupoId, nuipHmac, estados]);
        return rowCount > 0;
    }

    // ============================================================
    // 1. GUARDAR LOS DATOS DEL NIÑO O NIÑA
    // ============================================================

    // El futuro Service entregará datos validados y documentos/fecha cifrados.
    // Este Repository no cifra ni recibe claves secretas.
    async crearDetalle(client, parroquiaId, inscripcionId, datos) {
        const sql = `
            INSERT INTO bautismo_detalles (
                inscripcion_id,
                parroquia_id,
                nombre_nino,
                sexo,
                nuip_cifrado,
                fecha_nacimiento_cifrada,
                nuip_hmac,
                version_clave
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING inscripcion_id
        `;

        const parametros = [
            inscripcionId,
            parroquiaId,
            datos.nombreNino,
            datos.sexo,
            datos.nuipCifrado,
            datos.fechaNacimientoCifrada,
            datos.nuipHmac,
            datos.versionClave
        ];
        const { rows } = await client.query(sql, parametros);

        // No devolver documentos, HMAC ni fecha de nacimiento al Controller.
        return rows[0];
    }


    // ============================================================
    // 2. GUARDAR LOS FAMILIARES INCLUIDOS EN EL FORMULARIO
    // ============================================================

    // El Service exigirá al menos un progenitor y un padrino/madrina,
    // comprobará roles únicos y cifrará cada cédula antes de esta llamada.
    async crearFamiliares(client, parroquiaId, inscripcionId, familiares) {
        const sql = `
            INSERT INTO bautismo_familiares (
                inscripcion_id,
                parroquia_id,
                rol,
                nombre_completo,
                cedula_cifrada,
                version_clave,
                ciudad_expedicion,
                celular,
                estado_civil
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id, rol
        `;

        const creados = [];
        // Secuencial: todas las escrituras pertenecen a la misma transacción.
        for (const familiar of familiares) {
            const parametros = [
                inscripcionId,
                parroquiaId,
                familiar.rol,
                familiar.nombreCompleto,
                familiar.cedulaCifrada,
                familiar.versionClave,
                familiar.ciudadExpedicion ?? null,
                familiar.celular ?? null,
                familiar.estadoCivil
            ];
            const { rows } = await client.query(sql, parametros);
            creados.push(rows[0]);
        }

        // Ante un error se interrumpe el bucle y se propaga al coordinador,
        // que debe revertir inscripción, detalle y todos los familiares.
        return creados;
    }
}
