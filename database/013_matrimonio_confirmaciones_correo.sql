-- Confirmación individual de los dos contrayentes. Requiere 001 a 012.
-- Ejecutar una sola vez con ON_ERROR_STOP=1 después de revisar el archivo.
-- No altera cursillo_notificaciones, sus restricciones ni sus registros.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE matrimonio_notificaciones (
    id BIGSERIAL PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    inscripcion_id BIGINT NOT NULL,
    posicion SMALLINT NOT NULL CHECK (posicion IN (1, 2)),
    canal VARCHAR(15) NOT NULL DEFAULT 'EMAIL' CHECK (canal = 'EMAIL'),
    proposito VARCHAR(40) NOT NULL DEFAULT 'CONFIRMACION_INSCRIPCION'
        CHECK (proposito = 'CONFIRMACION_INSCRIPCION'),
    -- Destinatario fijado al programar la confirmación. No leer un correo
    -- diferente al recuperar un intento cuyo resultado quedó incierto.
    correo_destinatario VARCHAR(254) NOT NULL CHECK (
        correo_destinatario = btrim(correo_destinatario)
        AND correo_destinatario ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    ),
    estado VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE'
        CHECK (estado IN ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'INCIERTA')),
    intentos INTEGER NOT NULL DEFAULT 0 CHECK (intentos >= 0),
    ultimo_intento_en TIMESTAMPTZ,
    intento_token UUID,
    enviado_en TIMESTAMPTZ,
    mensaje_id TEXT,
    error_codigo VARCHAR(64),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_matrimonio_notificacion_detalle_parroquia
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES matrimonio_detalles(inscripcion_id, parroquia_id) ON DELETE RESTRICT,
    CONSTRAINT fk_matrimonio_notificacion_contrayente
        FOREIGN KEY (inscripcion_id, posicion)
        REFERENCES matrimonio_contrayentes(inscripcion_id, posicion) ON DELETE RESTRICT,
    CONSTRAINT uq_matrimonio_notificacion_confirmacion
        UNIQUE (inscripcion_id, posicion, canal, proposito),
    CONSTRAINT ck_matrimonio_notificacion_intentos CHECK (
        (intentos = 0 AND ultimo_intento_en IS NULL AND intento_token IS NULL)
        OR (intentos > 0 AND ultimo_intento_en IS NOT NULL AND intento_token IS NOT NULL)
    ),
    CONSTRAINT ck_matrimonio_notificacion_resultado CHECK (
        (estado = 'PENDIENTE' AND intentos = 0 AND enviado_en IS NULL)
        OR (estado IN ('ENVIANDO', 'FALLIDA', 'INCIERTA') AND intentos > 0 AND enviado_en IS NULL)
        OR (estado = 'ENVIADA' AND intentos > 0 AND enviado_en IS NOT NULL)
    )
);

CREATE INDEX ix_matrimonio_notificaciones_parroquia_estado
    ON matrimonio_notificaciones(parroquia_id, estado, creado_en);

-- El Service programará ambas notificaciones con el client de aprobación.
-- El correo de cada persona procederá de matrimonio_contrayentes, nunca de
-- parámetros enviados por quien aprueba. SMTP ocurre después del COMMIT.
-- UNIQUE impide programar otra confirmación para la misma persona al repetir.
-- Los intentos se reclaman de forma atómica para evitar envíos simultáneos.
-- ENVIADA significa aceptación SMTP, no entrega ni lectura confirmadas.
-- FALLIDA, INCIERTA y ENVIANDO interrumpido no se reenvían automáticamente.
-- Un fallo de correo no revierte la aprobación ni el resultado del otro envío.
-- No guardar documentos, secretos SMTP, cuerpo del mensaje ni errores crudos.
-- No se crean notificaciones retroactivas para parejas ya aprobadas.
-- La lista de documentos presenciales sigue pendiente de definición funcional.
-- Esta migración no habilita el envío: falta conectar Repository y Services.

COMMIT;
