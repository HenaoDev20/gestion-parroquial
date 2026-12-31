import { pool } from '../../../database/pool.js';

// Persistencia específica del formulario. El Service proporcionará el client
// de la transacción común, las identidades verificadas y los datos cifrados.
export class MatrimonioRepository {
    constructor(db = pool) { this.db = db; }

    async listarInscripcionesAdministracion(parroquiaId, {
        grupoId = null, estado = null, limite = 50, offset = 0
    } = {}) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                p1.nombre_completo AS nombre_contrayente_1,
                p2.nombre_completo AS nombre_contrayente_2,
                p1.correo AS correo_contrayente_1, p2.correo AS correo_contrayente_2,
                d.fecha_probable_boda::text AS fecha_probable_boda, d.parroquia_boda,
                i.creado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN matrimonio_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            INNER JOIN matrimonio_contrayentes p1
                ON p1.inscripcion_id = i.id AND p1.parroquia_id = i.parroquia_id AND p1.posicion = 1
            INNER JOIN matrimonio_contrayentes p2
                ON p2.inscripcion_id = i.id AND p2.parroquia_id = i.parroquia_id AND p2.posicion = 2
            WHERE i.parroquia_id = $1 AND c.codigo = 'MATRIMONIO'
                AND ($2::bigint IS NULL OR i.grupo_id = $2)
                AND ($3::varchar IS NULL OR i.estado = $3)
            ORDER BY i.creado_en DESC, i.id DESC
            LIMIT $4 OFFSET $5
        `, [parroquiaId, grupoId, estado, limite, offset]);
        // Una fila por pareja. Conservar el histórico de grupos cerrados o
        // catálogos inactivos; no consultar cédulas, HMAC ni claves.
        return rows;
    }

    // Resultado interno: el Service validará permisos y descifrará las cédulas.
    // No enviar directamente este objeto al cliente HTTP.
    async obtenerInscripcionAdministracion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, i.estado, i.grupo_id, g.nombre AS grupo_nombre,
                i.correo_contacto, i.creado_en, i.actualizado_en, i.aprobado_por, i.aprobado_en,
                d.fecha_probable_boda::text AS fecha_probable_boda, d.parroquia_boda
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN matrimonio_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'MATRIMONIO'
        `, [parroquiaId, inscripcionId]);
        if (!rows.length) return null;
        const { rows: contrayentes } = await this.db.query(`
            SELECT posicion, nombre_completo, cedula_cifrada, version_clave, celular, correo
            FROM matrimonio_contrayentes
            WHERE parroquia_id = $1 AND inscripcion_id = $2
            ORDER BY posicion
        `, [parroquiaId, inscripcionId]);
        // Conservar un formulario incompleto como tal para que el Service
        // lo detecte; no inventar una persona ni devolver datos parciales.
        return { ...rows[0], contrayentes };
    }

    // El Service mantendrá el bloqueo hasta COMMIT/ROLLBACK. No hace falta
    // consultar ni descifrar documentos para decidir la aprobación.
    async bloquearInscripcionParaAprobacion(client, parroquiaId, inscripcionId) {
        const { rows } = await client.query(`
            SELECT i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            INNER JOIN matrimonio_detalles d
                ON d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND c.codigo = 'MATRIMONIO'
            FOR UPDATE OF i
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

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
                AND c.codigo = 'MATRIMONIO'
                AND i.estado = 'PENDIENTE_APROBACION'
                AND i.aprobado_por IS NULL AND i.aprobado_en IS NULL
                AND EXISTS (
                    SELECT 1 FROM matrimonio_detalles d
                    WHERE d.inscripcion_id = i.id AND d.parroquia_id = i.parroquia_id
                )
                AND EXISTS (
                    SELECT 1 FROM matrimonio_contrayentes p
                    WHERE p.inscripcion_id = i.id AND p.parroquia_id = i.parroquia_id AND p.posicion = 1
                )
                AND EXISTS (
                    SELECT 1 FROM matrimonio_contrayentes p
                    WHERE p.inscripcion_id = i.id AND p.parroquia_id = i.parroquia_id AND p.posicion = 2
                )
                AND EXISTS (
                    SELECT 1 FROM usuarios u
                    WHERE u.id = $3 AND u.parroquia_id = i.parroquia_id
                        AND u.activo = TRUE AND u.rol IN ('secretaria', 'parroco')
                )
            RETURNING i.id, i.grupo_id, i.radicado, i.estado,
                i.aprobado_por, i.aprobado_en, i.actualizado_en
        `, [parroquiaId, inscripcionId, aprobadoPor]);
        // No sobrescribir auditoría ni alterar el cupo que ya ocupa la pareja.
        return rows[0] ?? null;
    }

    // Consultar después de bloquear el grupo, dentro de la misma transacción.
    // No filtrar posición: cualquiera de los dos contrayentes puede aparecer
    // en otra solicitud activa aunque cambie de posición o de pareja.
    async existeInscripcionActiva(client, parroquiaId, grupoId, cedulaHmac, estados) {
        const { rowCount } = await client.query(`
            SELECT 1
            FROM matrimonio_contrayentes p
            INNER JOIN cursillo_inscripciones i
                ON i.id = p.inscripcion_id AND i.parroquia_id = p.parroquia_id
            WHERE i.parroquia_id = $1 AND i.grupo_id = $2
                AND p.cedula_hmac = $3
                AND i.estado = ANY($4::varchar[])
            LIMIT 1
        `, [parroquiaId, grupoId, cedulaHmac, estados]);
        return rowCount > 0;
    }

    // El bloqueo común permanece adquirido al consultar esta fecha.
    // ::text conserva la fecha calendario sin conversiones de zona horaria.
    async obtenerFechaFinGrupo(client, parroquiaId, grupoId) {
        const { rows } = await client.query(`
            SELECT g.fecha_fin::text AS fecha_fin
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            WHERE g.parroquia_id = $1 AND g.id = $2 AND c.codigo = 'MATRIMONIO'
        `, [parroquiaId, grupoId]);
        return rows[0]?.fecha_fin ?? null;
    }

    async crearDetalle(client, parroquiaId, inscripcionId, datos) {
        const { rows } = await client.query(`
            INSERT INTO matrimonio_detalles (
                inscripcion_id, parroquia_id, fecha_probable_boda, parroquia_boda
            ) VALUES ($1, $2, $3, $4)
            RETURNING inscripcion_id
        `, [inscripcionId, parroquiaId, datos.fechaProbableBoda, datos.parroquiaBoda]);
        return rows[0];
    }

    // Se llamará dos veces con el mismo client. El Service exigirá ambas
    // personas completas antes de guardar; la tabla limita posiciones a 1 y 2.
    async crearContrayente(client, parroquiaId, inscripcionId, persona) {
        const { rows } = await client.query(`
            INSERT INTO matrimonio_contrayentes (
                inscripcion_id, parroquia_id, posicion, nombre_completo,
                cedula_cifrada, cedula_hmac, version_clave, celular, correo
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING inscripcion_id, posicion
        `, [inscripcionId, parroquiaId, persona.posicion, persona.nombreCompleto,
            persona.cedulaCifrada, persona.cedulaHmac, persona.versionClave, persona.celular, persona.correo]);
        // No devolver datos personales, HMAC ni documentos cifrados.
        // Los errores se propagan para revertir la inscripción completa.
        return rows[0];
    }
}
