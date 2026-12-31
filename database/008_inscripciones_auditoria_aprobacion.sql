-- Auditoría de la aprobación administrativa de inscripciones.
-- Requiere 001 a 007. Ejecutar una sola vez con ON_ERROR_STOP=1.
-- No aprueba solicitudes ni envía mensajes. No modifica filas existentes.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE cursillo_inscripciones
    ADD COLUMN aprobado_por BIGINT,
    ADD COLUMN aprobado_en TIMESTAMPTZ,
    ADD CONSTRAINT fk_inscripcion_aprobador_parroquia
        FOREIGN KEY (aprobado_por, parroquia_id)
        REFERENCES usuarios(id, parroquia_id) ON DELETE RESTRICT,
    ADD CONSTRAINT ck_inscripcion_auditoria_aprobacion
        CHECK (
            (aprobado_por IS NULL AND aprobado_en IS NULL)
            OR (
                aprobado_por IS NOT NULL
                AND aprobado_en IS NOT NULL
                AND estado = 'APROBADA'
            )
        );

-- NULL conserva la información histórica sin inventar quién o cuándo aprobó.
-- Una APROBADA histórica puede carecer de auditoría; las nuevas aprobaciones
-- deberán escribir estado, usuario y fecha juntos desde el backend.
-- El Service verificará sesión, rol secretaria/parroco y usuario activo.
-- La FK valida pertenencia a la parroquia, no rol ni actividad del usuario.
-- La aprobación será atómica y no reemplazará auditoría si ya está aprobada.
-- Este diseño cubre una aprobación, no un historial general de transiciones.

COMMIT;
