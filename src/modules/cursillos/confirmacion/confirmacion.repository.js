import { pool } from '../../../database/pool.js';

// Las escrituras reciben el client transaccional común. Las lecturas
// independientes usan el pool; el Repository no valida permisos ni descifra.
export class ConfirmacionRepository {
    constructor(db = pool) { this.db = db; }

    async listarInscripcionesAdministracion(parroquiaId, {
        grupoId = null, estado = null, limite = 50, offset = 0
    } = {}) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                d.nombre_confirmando, COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN confirmacion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND c.codigo = 'CONFIRMACION'
                AND ($2::bigint IS NULL OR i.grupo_id = $2)
                AND ($3::varchar IS NULL OR i.estado = $3)
            ORDER BY i.creado_en DESC, i.id DESC
            LIMIT $4 OFFSET $5
        `, [parroquiaId, grupoId, estado, limite, offset]);
        // No filtrar catálogo activo ni estado de grupo: conserva el histórico.
        // El listado no carga documentos, HMAC ni fecha de Bautismo.
        return rows;
    }

    // Resultado interno para el Service: incluye BYTEA sin descifrar y no debe
    // enviarse directamente al cliente HTTP. No consulta huellas documentales.
    async obtenerInscripcionAdministracion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en, i.actualizado_en, i.aprobado_por, i.aprobado_en,
                d.nombre_confirmando, d.tipo_documento, d.numero_documento_cifrado,
                d.edad_declarada, d.fecha_bautismo_cifrada, d.parroquia_bautismo,
                d.celular_contacto, d.version_clave
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN confirmacion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'CONFIRMACION'
        `, [parroquiaId, inscripcionId]);
        if (!rows.length) return null;
        const { rows: padrinos } = await this.db.query(`
            SELECT rol, nombre_completo, cedula_cifrada, ciudad_expedicion, version_clave
            FROM confirmacion_padrinos
            WHERE parroquia_id = $1 AND inscripcion_id = $2
        `, [parroquiaId, inscripcionId]);
        // La PK de confirmacion_padrinos permite como máximo una persona.
        return { ...rows[0], padrino: padrinos[0] ?? null };
    }

    // El Service mantendrá este bloqueo hasta COMMIT/ROLLBACK. No se cargan
    // documentos ni datos personales para decidir una aprobación.
    async bloquearInscripcionParaAprobacion(client, parroquiaId, inscripcionId) {
        const { rows } = await client.query(`
            SELECT i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN confirmacion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'CONFIRMACION'
            FOR UPDATE OF i
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

    // Parroquia y aprobador provendrán de la sesión verificada en el Service.
    // Una sola actualización guarda estado y auditoría sin crear otro cupo.
    async aprobarInscripcion(client, parroquiaId, inscripcionId, aprobadoPor) {
        const { rows } = await client.query(`
            UPDATE cursillo_inscripciones AS i
            SET estado = 'APROBADA', aprobado_por = $3,
                aprobado_en = NOW(), actualizado_en = NOW()
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2
                AND g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
                AND c.codigo = 'CONFIRMACION'
                AND i.estado = 'PENDIENTE_APROBACION'
                AND i.aprobado_por IS NULL AND i.aprobado_en IS NULL
                AND EXISTS (
                    SELECT 1 FROM confirmacion_detalles d
                    WHERE d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
                )
                AND EXISTS (
                    SELECT 1 FROM confirmacion_padrinos p
                    WHERE p.inscripcion_id = i.id AND p.parroquia_id = i.parroquia_id
                )
                AND EXISTS (
                    SELECT 1 FROM usuarios u
                    WHERE u.id = $3 AND u.parroquia_id = i.parroquia_id
                        AND u.activo = TRUE AND u.rol IN ('secretaria', 'parroco')
                )
            RETURNING i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
        `, [parroquiaId, inscripcionId, aprobadoPor]);
        // Una aprobación repetida no sobrescribe la auditoría original.
        return rows[0] ?? null;
    }

    // Consultar tras bloquear el grupo en la misma transacción del alta.
    async existeInscripcionActiva(client, parroquiaId, grupoId, documentoHmac, estados) {
        const { rowCount } = await client.query(`
            SELECT 1
            FROM confirmacion_detalles d
            INNER JOIN cursillo_inscripciones i
                ON i.id = d.inscripcion_id AND i.parroquia_id = d.parroquia_id
            WHERE i.parroquia_id = $1 AND i.grupo_id = $2
                AND d.numero_documento_hmac = $3
                AND i.estado = ANY($4::varchar[])
            LIMIT 1
        `, [parroquiaId, grupoId, documentoHmac, estados]);
        return rowCount > 0;
    }

    async crearDetalle(client, parroquiaId, inscripcionId, datos) {
        const { rows } = await client.query(`
            INSERT INTO confirmacion_detalles (
                inscripcion_id, parroquia_id, nombre_confirmando, tipo_documento,
                numero_documento_cifrado, numero_documento_hmac, edad_declarada,
                fecha_bautismo_cifrada, parroquia_bautismo, celular_contacto, version_clave
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING inscripcion_id
        `, [
            inscripcionId, parroquiaId, datos.nombreConfirmando, datos.tipoDocumento,
            datos.numeroDocumentoCifrado, datos.numeroDocumentoHmac, datos.edadDeclarada,
            datos.fechaBautismoCifrada, datos.parroquiaBautismo, datos.celularContacto, datos.versionClave
        ]);
        return rows[0];
    }

    // Un único objeto: padrino O madrina. La PK impide guardar una segunda
    // persona. El Service validará su existencia y los datos antes de cifrar.
    async crearPadrino(client, parroquiaId, inscripcionId, padrino) {
        const { rows } = await client.query(`
            INSERT INTO confirmacion_padrinos (
                inscripcion_id, parroquia_id, rol, nombre_completo,
                cedula_cifrada, ciudad_expedicion, version_clave
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING inscripcion_id, rol
        `, [
            inscripcionId, parroquiaId, padrino.rol, padrino.nombreCompleto,
            padrino.cedulaCifrada, padrino.ciudadExpedicion, padrino.versionClave
        ]);
        // No devolver documentos cifrados ni datos personales al Controller.
        // Los errores se propagan para revertir toda la inscripción.
        return rows[0];
    }
}
