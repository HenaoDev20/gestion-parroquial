import { pool } from '../../../database/pool.js';

// Las escrituras reciben el client de la inscripción común; las lecturas
// independientes usan el pool. No valida formularios ni cifra documentos.
export class PrimeraComunionRepository {
    constructor(db = pool) { this.db = db; }

    async listarInscripcionesAdministracion(parroquiaId, {
        grupoId = null, estado = null, limite = 50, offset = 0
    } = {}) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                concat_ws(' ', d.primer_nombre_nino, d.segundo_nombre_nino,
                    d.primer_apellido_nino, d.segundo_apellido_nino) AS nombre_nino,
                COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN primera_comunion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND c.codigo = 'PRIMERA_COMUNION'
                AND ($2::bigint IS NULL OR i.grupo_id = $2)
                AND ($3::varchar IS NULL OR i.estado = $3)
            ORDER BY i.creado_en DESC, i.id DESC
            LIMIT $4 OFFSET $5
        `, [parroquiaId, grupoId, estado, limite, offset]);
        return rows;
    }

    // Uso interno del Service: contiene sobres BYTEA, nunca devolver directamente
    // al cliente HTTP. No carga HMAC ni documentos de otras parroquias.
    async obtenerInscripcionAdministracion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                COALESCE(i.correo_contacto, u.correo) AS correo_contacto,
                i.creado_en, i.actualizado_en, i.aprobado_por, i.aprobado_en,
                d.primer_nombre_nino, d.segundo_nombre_nino,
                d.primer_apellido_nino, d.segundo_apellido_nino, d.sexo_nino,
                d.documento_nino_cifrado, d.fecha_nacimiento_cifrada, d.version_clave,
                d.parroquia_bautismo, d.ciudad_depto_bautismo, d.telefono_contacto
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN primera_comunion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'PRIMERA_COMUNION'
        `, [parroquiaId, inscripcionId]);
        if (!rows.length) return null;
        const { rows: progenitores } = await this.db.query(`
            SELECT id, rol, nombre_completo, documento_cifrado, version_clave,
                expedicion_documento
            FROM primera_comunion_progenitores
            WHERE parroquia_id = $1 AND inscripcion_id = $2
            ORDER BY CASE rol WHEN 'PADRE' THEN 1 WHEN 'MADRE' THEN 2 END, id
        `, [parroquiaId, inscripcionId]);
        return { ...rows[0], progenitores };
    }

    // El Service mantendrá este bloqueo hasta confirmar o revertir la aprobación.
    // Solo lee estado y auditoría, sin cargar documentos personales.
    async bloquearInscripcionParaAprobacion(client, parroquiaId, inscripcionId) {
        const { rows } = await client.query(`
            SELECT i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN primera_comunion_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'PRIMERA_COMUNION'
            FOR UPDATE OF i
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

    // Parroquia y aprobador provendrán de la sesión validada por el Service.
    // Estado y auditoría cambian juntos; repetir no reemplaza la aprobación.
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
                AND c.codigo = 'PRIMERA_COMUNION'
                AND i.estado = 'PENDIENTE_APROBACION'
                AND i.aprobado_por IS NULL AND i.aprobado_en IS NULL
                AND EXISTS (
                    SELECT 1 FROM primera_comunion_detalles d
                    WHERE d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
                )
                AND EXISTS (
                    SELECT 1 FROM usuarios u
                    WHERE u.id = $3 AND u.parroquia_id = i.parroquia_id
                        AND u.activo = TRUE AND u.rol IN ('secretaria', 'parroco')
                )
            RETURNING i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
        `, [parroquiaId, inscripcionId, aprobadoPor]);
        // null: no cumplía las condiciones. No inserta otra inscripción ni cupo.
        return rows[0] ?? null;
    }

    // Ejecutar después de bloquear el grupo dentro de la misma transacción.
    async existeInscripcionActiva(client, parroquiaId, grupoId, documentoHmac, estados) {
        const { rowCount } = await client.query(`
            SELECT 1
            FROM primera_comunion_detalles d
            INNER JOIN cursillo_inscripciones i
                ON i.id = d.inscripcion_id AND i.parroquia_id = d.parroquia_id
            WHERE i.parroquia_id = $1 AND i.grupo_id = $2
                AND d.documento_nino_hmac = $3
                AND i.estado = ANY($4::varchar[])
            LIMIT 1
        `, [parroquiaId, grupoId, documentoHmac, estados]);
        return rowCount > 0;
    }

    async crearDetalle(client, parroquiaId, inscripcionId, datos) {
        const { rows } = await client.query(`
            INSERT INTO primera_comunion_detalles (
                inscripcion_id, parroquia_id,
                primer_nombre_nino, segundo_nombre_nino,
                primer_apellido_nino, segundo_apellido_nino,
                sexo_nino, documento_nino_cifrado, documento_nino_hmac,
                fecha_nacimiento_cifrada, version_clave,
                parroquia_bautismo, ciudad_depto_bautismo, telefono_contacto
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            RETURNING inscripcion_id
        `, [
            inscripcionId, parroquiaId,
            datos.primerNombreNino, datos.segundoNombreNino ?? null,
            datos.primerApellidoNino, datos.segundoApellidoNino ?? null,
            datos.sexoNino, datos.documentoNinoCifrado, datos.documentoNinoHmac,
            datos.fechaNacimientoCifrada, datos.versionClave,
            datos.parroquiaBautismo, datos.ciudadDeptoBautismo, datos.telefonoContacto
        ]);
        return rows[0];
    }

    // El Service exigirá al menos un progenitor completo y roles únicos.
    // Los documentos deben llegar cifrados; no reciben claves ni texto plano.
    async crearProgenitores(client, parroquiaId, inscripcionId, progenitores) {
        const sql = `
            INSERT INTO primera_comunion_progenitores (
                inscripcion_id, parroquia_id, rol, nombre_completo,
                documento_cifrado, version_clave, expedicion_documento
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id, rol
        `;
        const creados = [];
        for (const progenitor of progenitores) {
            const { rows } = await client.query(sql, [
                inscripcionId, parroquiaId, progenitor.rol, progenitor.nombreCompleto,
                progenitor.documentoCifrado, progenitor.versionClave, progenitor.expedicionDocumento
            ]);
            creados.push(rows[0]);
        }
        // Un fallo se propaga para revertir inscripción, detalle y progenitores.
        return creados;
    }
}
