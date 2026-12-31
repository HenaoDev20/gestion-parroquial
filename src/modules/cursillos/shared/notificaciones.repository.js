import { pool } from '../../../database/pool.js';

export class NotificacionesCursillosRepository {
    constructor(db = pool) {
        this.db = db;
    }

    // Se llama con el client de la transacción de aprobación. Un conflicto
    // conserva el registro original; el Service puede consultarlo después.
    async crearConfirmacion(client, parroquiaId, inscripcionId) {
        const { rows } = await client.query(`
            INSERT INTO cursillo_notificaciones (parroquia_id, inscripcion_id)
            SELECT i.parroquia_id, i.id FROM cursillo_inscripciones i
            WHERE i.parroquia_id = $1 AND i.id = $2 AND i.estado = 'APROBADA'
            ON CONFLICT (inscripcion_id, canal, proposito) DO NOTHING
            RETURNING id, inscripcion_id, estado, intentos
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

    async obtenerConfirmacion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT id, inscripcion_id, estado, intentos, ultimo_intento_en,
                enviado_en, error_codigo, actualizado_en
            FROM cursillo_notificaciones
            WHERE parroquia_id = $1 AND inscripcion_id = $2
                AND canal = 'EMAIL' AND proposito = 'CONFIRMACION_INSCRIPCION'
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }

    // Una sola sentencia reclama el envío. Las llamadas simultáneas no pueden
    // reclamar la misma fila. FALLIDA se reclama solo en un reintento explícito.
    async iniciarIntento(parroquiaId, notificacionId, token, { reintento = false } = {}) {
        const { rows } = await this.db.query(`
            UPDATE cursillo_notificaciones n
            SET estado = 'ENVIANDO', intentos = n.intentos + 1,
                ultimo_intento_en = NOW(), intento_token = $3,
                error_codigo = NULL, mensaje_id = NULL, actualizado_en = NOW()
            WHERE n.parroquia_id = $1 AND n.id = $2
                AND n.canal = 'EMAIL' AND n.proposito = 'CONFIRMACION_INSCRIPCION'
                AND (n.estado = 'PENDIENTE' OR (n.estado = 'FALLIDA' AND $4::boolean))
                AND EXISTS (
                    SELECT 1 FROM cursillo_inscripciones i
                    WHERE i.id = n.inscripcion_id AND i.parroquia_id = n.parroquia_id
                        AND i.estado = 'APROBADA'
                )
            RETURNING n.id, n.inscripcion_id, n.estado, n.intentos, n.intento_token
        `, [parroquiaId, notificacionId, token, reintento]);
        return rows[0] ?? null;
    }

    // El Service clasifica el resultado y entrega códigos de error controlados.
    // Un intento anterior o ya finalizado no puede modificar el resultado.
    async finalizarIntento(parroquiaId, notificacionId, token, {
        estado, mensajeId = null, errorCodigo = null
    }) {
        if (!['ENVIADA', 'FALLIDA', 'INCIERTA'].includes(estado)) {
            throw new RangeError('Resultado de notificación inválido');
        }
        const { rows } = await this.db.query(`
            UPDATE cursillo_notificaciones
            SET estado = $4,
                enviado_en = CASE WHEN $4 = 'ENVIADA' THEN NOW() ELSE NULL END,
                mensaje_id = CASE WHEN $4 = 'ENVIADA' THEN $5::text ELSE NULL END,
                error_codigo = CASE WHEN $4 = 'ENVIADA' THEN NULL ELSE $6::varchar END,
                actualizado_en = NOW()
            WHERE parroquia_id = $1 AND id = $2 AND intento_token = $3
                AND estado = 'ENVIANDO'
                AND canal = 'EMAIL' AND proposito = 'CONFIRMACION_INSCRIPCION'
            RETURNING id, inscripcion_id, estado, intentos, enviado_en, error_codigo
        `, [parroquiaId, notificacionId, token, estado, mensajeId, errorCodigo]);
        return rows[0] ?? null;
    }

    // Datos mínimos del mensaje; no lee ni descifra documentos del formulario.
    async obtenerDatosConfirmacion(parroquiaId, inscripcionId) {
        const { rows } = await this.db.query(`
            SELECT i.id, i.radicado, COALESCE(i.correo_contacto, u.correo) AS correo,
                c.codigo AS cursillo_codigo, c.nombre AS cursillo_nombre,
                g.nombre AS grupo_nombre, g.fecha_inicio::text, g.fecha_fin::text,
                g.hora_inicio::text, g.hora_fin::text, g.aula
            FROM cursillo_inscripciones i
            INNER JOIN cursillo_grupos g
                ON g.id = i.grupo_id AND g.parroquia_id = i.parroquia_id
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id AND c.parroquia_id = g.parroquia_id
            LEFT JOIN usuarios u
                ON u.id = i.usuario_id AND u.parroquia_id = i.parroquia_id
            WHERE i.parroquia_id = $1 AND i.id = $2 AND i.estado = 'APROBADA'
        `, [parroquiaId, inscripcionId]);
        return rows[0] ?? null;
    }
}
