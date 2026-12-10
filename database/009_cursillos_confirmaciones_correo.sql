-- Registro de la confirmación por correo después de aprobar una inscripción.
-- Requiere 001 a 008. Ejecutar una sola vez con ON_ERROR_STOP=1.
-- No envía correos ni crea notificaciones para inscripciones históricas.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE cursillo_notificaciones (
    id BIGSERIAL PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    inscripcion_id BIGINT NOT NULL,
    canal VARCHAR(15) NOT NULL DEFAULT 'EMAIL' CHECK (canal = 'EMAIL'),
    proposito VARCHAR(40) NOT NULL DEFAULT 'CONFIRMACION_INSCRIPCION'
        CHECK (proposito = 'CONFIRMACION_INSCRIPCION'),
    estado VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE'
        CHECK (estado IN ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'INCIERTA')),
    intentos INTEGER NOT NULL DEFAULT 0 CHECK (intentos >= 0),
    ultimo_intento_en TIMESTAMPTZ,
    -- Identifica el intento que puede registrar su resultado; evita que una
    -- respuesta antigua sobrescriba otro intento. Lo generará el backend.
    intento_token UUID,
    enviado_en TIMESTAMPTZ,
    mensaje_id TEXT,
    -- Solo código controlado por el servidor, no texto completo del error SMTP.
    error_codigo VARCHAR(64),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cursillo_notificacion_inscripcion_parroquia
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES cursillo_inscripciones(id, parroquia_id) ON DELETE RESTRICT,
    CONSTRAINT uq_cursillo_notificacion_confirmacion
        UNIQUE (inscripcion_id, canal, proposito),
    CONSTRAINT ck_cursillo_notificacion_intentos
        CHECK (
            (intentos = 0 AND ultimo_intento_en IS NULL AND intento_token IS NULL)
            OR (intentos > 0 AND ultimo_intento_en IS NOT NULL AND intento_token IS NOT NULL)
        ),
    CONSTRAINT ck_cursillo_notificacion_resultado
        CHECK (
            (estado = 'PENDIENTE' AND intentos = 0 AND enviado_en IS NULL)
            OR (estado IN ('ENVIANDO', 'FALLIDA', 'INCIERTA') AND intentos > 0 AND enviado_en IS NULL)
            OR (estado = 'ENVIADA' AND intentos > 0 AND enviado_en IS NOT NULL)
        )
);

CREATE INDEX ix_cursillo_notificaciones_parroquia_estado
    ON cursillo_notificaciones(parroquia_id, estado, creado_en);

-- El Service creará una confirmación lógica en la transacción de aprobación.
-- El envío SMTP se realizará después del COMMIT, fuera de esa transacción.
-- UNIQUE evita duplicar el registro al repetir la aprobación; no garantiza
-- que un proveedor externo no entregue dos mensajes ante un fallo de red.
-- ENVIADA significa aceptada por SMTP, no entrega ni lectura confirmadas.
-- FALLIDA permite reintento controlado tras un rechazo confirmado.
-- INCIERTA representa resultado desconocido: no reenviar automáticamente.
-- Un ENVIANDO interrumpido requiere revisión/recuperación, no reenvío ciego.
-- El servidor comprobará inscripción APROBADA y correo de contacto válido;
-- no copia documentos personales, secretos SMTP ni cuerpo del correo aquí.
-- El fallo de envío nunca revierte la aprobación de la inscripción.

COMMIT;
