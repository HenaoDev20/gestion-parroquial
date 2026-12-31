-- Formulario del CURSILLO de Matrimonio. Requiere migraciones 001 a 011.
-- Ejecutar una sola vez con ON_ERROR_STOP=1 después de revisar el archivo.
-- Inscripción, grupo, radicado, estado y aprobación reutilizan las tablas
-- comunes. Esta migración únicamente agrega las tablas de Matrimonio.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE matrimonio_detalles (
    inscripcion_id BIGINT PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    fecha_probable_boda DATE NOT NULL CHECK (
        fecha_probable_boda BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
    ),
    -- Nombre y municipio de la parroquia donde se prevé celebrar la boda.
    parroquia_boda VARCHAR(150) NOT NULL
        CHECK (char_length(btrim(parroquia_boda)) BETWEEN 2 AND 150),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_matrimonio_detalle_parroquia UNIQUE (inscripcion_id, parroquia_id),
    CONSTRAINT fk_matrimonio_inscripcion_parroquia
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES cursillo_inscripciones(id, parroquia_id) ON DELETE RESTRICT
);

CREATE TABLE matrimonio_contrayentes (
    inscripcion_id BIGINT NOT NULL,
    parroquia_id BIGINT NOT NULL,
    posicion SMALLINT NOT NULL CHECK (posicion IN (1, 2)),
    nombre_completo VARCHAR(100) NOT NULL
        CHECK (char_length(btrim(nombre_completo)) BETWEEN 2 AND 100),
    -- El Validator comprobará 6 a 10 dígitos como texto antes de cifrar.
    -- Conservar los ceros iniciales y utilizar el mismo contexto de HMAC
    -- para ambas posiciones: cambiar de posición no elude el duplicado.
    cedula_cifrada BYTEA NOT NULL CHECK (octet_length(cedula_cifrada) > 0),
    cedula_hmac BYTEA NOT NULL CHECK (octet_length(cedula_hmac) = 32),
    version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
    celular VARCHAR(10) NOT NULL CHECK (celular ~ '^3[0-9]{9}$'),
    correo VARCHAR(254) NOT NULL CHECK (
        correo = btrim(correo)
        AND correo ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    ),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Máximo dos personas y sin repetir posiciones dentro de la solicitud.
    CONSTRAINT pk_matrimonio_contrayentes PRIMARY KEY (inscripcion_id, posicion),
    -- Ambos documentos deben ser distintos dentro de la misma solicitud.
    CONSTRAINT uq_matrimonio_contrayente_documento UNIQUE (inscripcion_id, cedula_hmac),
    CONSTRAINT fk_matrimonio_contrayente_detalle
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES matrimonio_detalles(inscripcion_id, parroquia_id) ON DELETE RESTRICT
);

-- No UNIQUE global: permite conservar históricos y solicitudes canceladas.
CREATE INDEX ix_matrimonio_parroquia_documento
    ON matrimonio_contrayentes(parroquia_id, cedula_hmac);

-- Responsabilidades del Service/Validator, a implementar paso a paso:
-- * Exigir exactamente dos contrayentes completos, posiciones 1 y 2. La PK
--   limita el máximo; el mínimo se garantiza al guardar en una transacción.
-- * Validar nombres, documentos distintos, celulares y ambos correos.
-- * Obtener la parroquia de operación del servidor, nunca del formulario.
-- * Verificar grupo MATRIMONIO de esa parroquia, catálogo activo, ABIERTO
--   y cupo bajo el bloqueo del grupo utilizado por las inscripciones comunes.
-- * Una inscripción/pareja consume UN cupo, no uno por contrayente.
-- * Comprobar ambos HMAC contra inscripciones activas del mismo grupo.
-- * Validar fecha de boda real y estrictamente posterior a fecha_fin del
--   grupo seleccionado. No imponer una antelación mínima no acordada.
-- * Guardar inscripción, detalle y ambas personas con el mismo client y
--   transacción. No devolver éxito antes del COMMIT.
-- * Cifrar cédulas con claves y contextos propios de Matrimonio. No exponer
--   documentos, HMAC ni sobres cifrados en respuestas públicas o logs.
-- * Mantener PENDIENTE_APROBACION como estado inicial común (migración 007).
-- * Reutilizar el correo de entrada como contacto del primer contrayente;
--   guardar ambos correos en esta tabla y el contacto en la inscripción.
-- * Notificar a ambos correos después de la aprobación. El soporte de dos
--   destinatarios y su seguimiento se implementará en una etapa posterior;
--   esta migración no modifica cursillo_notificaciones ni sus restricciones.
-- * Documentos presenciales: pendiente concretar la lista de seis requisitos
--   citada por el diccionario. No solicitar archivos en el formulario web.
-- * Campos opcionales del diccionario quedan fuera de esta versión mínima.
-- Esta migración no habilita rutas, formulario ni envíos de correo.

COMMIT;
