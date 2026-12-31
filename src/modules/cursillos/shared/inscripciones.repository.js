import { pool } from '../../../database/pool.js';

// Persistencia común: el Service coordina estas operaciones y el Repository
// específico del formulario usando siempre el client recibido del callback.
export class InscripcionesRepository {
    constructor(db = pool) {
        this.db = db;
    }

    async enTransaccion(operacion) {
        const client = await this.db.connect();
        try {
            await client.query('BEGIN');
            const resultado = await operacion(client);
            await client.query('COMMIT');
            return resultado;
        } catch (error) {
            // Conservar el fallo original incluso si la conexión no permite
            // ejecutar ROLLBACK. Nunca devolver éxito después de un error.
            try { await client.query('ROLLBACK'); } catch { /* conexión fallida */ }
            throw error;
        } finally {
            client.release();
        }
    }

    // El bloqueo dura hasta COMMIT/ROLLBACK. El Service decidirá si el estado
    // y catálogo permiten inscribir. null no revela grupos de otras parroquias.
    async bloquearGrupo(client, parroquiaId, grupoId, codigo) {
        const sql = `
            SELECT
                g.id, g.parroquia_id, g.cursillo_id, g.estado,
                g.cupo_maximo, c.codigo, c.activo AS cursillo_activo
            FROM cursillo_grupos g
            INNER JOIN cursillos c
                ON c.id = g.cursillo_id
               AND c.parroquia_id = g.parroquia_id
            WHERE g.parroquia_id = $1
              AND g.id = $2
              AND c.codigo = $3
            FOR UPDATE OF g
        `;
        const { rows } = await client.query(sql, [parroquiaId, grupoId, codigo]);
        return rows[0] ?? null;
    }

    // Devuelve cantidad de SOLICITUDES, no asistentes. Los estados que
    // reservan cupo son una política del Service, por eso se reciben explícitos.
    // Debe llamarse después de bloquearGrupo, dentro de la misma transacción.
    async contarInscripciones(client, parroquiaId, grupoId, estados) {
        const sql = `
            SELECT COUNT(*)::integer AS cantidad
            FROM cursillo_inscripciones
            WHERE parroquia_id = $1
              AND grupo_id = $2
              AND estado = ANY($3::varchar[])
        `;
        const { rows } = await client.query(sql, [parroquiaId, grupoId, estados]);
        return rows[0].cantidad;
    }

    // Secuencia de PostgreSQL: segura frente a concurrencia. Puede dejar
    // saltos tras un rollback; no se utiliza MAX(id)+1 ni se promete continuidad.
    async reservarIdentificador(client) {
        const { rows } = await client.query(`
            SELECT nextval(pg_get_serial_sequence('cursillo_inscripciones', 'id')) AS id
        `);
        return rows[0].id;
    }

    // id y radicado se preparan en el servidor; usuario/parroquia de sesión.
    // El estado inicial pertenece a la base (PENDIENTE_DOCUMENTOS).
    async crearInscripcion(client, { id, parroquiaId, grupoId, usuarioId, radicado, correoContacto = null }) {
        const sql = `
            INSERT INTO cursillo_inscripciones (
                id, parroquia_id, grupo_id, usuario_id, radicado, correo_contacto
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, grupo_id, radicado, estado, creado_en
        `;
        const { rows } = await client.query(sql, [id, parroquiaId, grupoId, usuarioId, radicado, correoContacto]);
        return rows[0];
    }
}
