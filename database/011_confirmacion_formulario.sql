-- Formulario del CURSILLO de Confirmación. Requiere migraciones 001 a 010.
-- Ejecutar una sola vez con ON_ERROR_STOP=1 después de revisar este archivo.
-- Inscripción, correo, grupo, radicado, estado y aprobación siguen en las
-- tablas comunes. No modifica datos de Bautismo ni de Primera Comunión.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE confirmacion_detalles (
    inscripcion_id BIGINT PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    nombre_confirmando VARCHAR(100) NOT NULL
        CHECK (char_length(btrim(nombre_confirmando)) BETWEEN 2 AND 100),
    tipo_documento VARCHAR(4) NOT NULL CHECK (tipo_documento IN ('TI', 'CC', 'NUIP')),
    -- El Validator comprobará 7 a 10 dígitos como texto antes de cifrar,
    -- conservando ceros iniciales. No convertir documentos a números.
    numero_documento_cifrado BYTEA NOT NULL CHECK (octet_length(numero_documento_cifrado) > 0),
    numero_documento_hmac BYTEA NOT NULL CHECK (octet_length(numero_documento_hmac) = 32),
    -- Edad declarada AL INSCRIBIRSE; no representa una edad actual calculada.
    -- Se conserva el rango 10-99 del diccionario, sujeto a revisión funcional.
    edad_declarada SMALLINT NOT NULL CHECK (edad_declarada BETWEEN 10 AND 99),
    fecha_bautismo_cifrada BYTEA NOT NULL CHECK (octet_length(fecha_bautismo_cifrada) > 0),
    parroquia_bautismo VARCHAR(150) NOT NULL
        CHECK (char_length(btrim(parroquia_bautismo)) BETWEEN 2 AND 150),
    celular_contacto VARCHAR(10) NOT NULL CHECK (celular_contacto ~ '^3[0-9]{9}$'),
    version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_confirmacion_detalle_parroquia UNIQUE (inscripcion_id, parroquia_id),
    CONSTRAINT fk_confirmacion_inscripcion_parroquia
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES cursillo_inscripciones(id, parroquia_id) ON DELETE RESTRICT
);

-- No UNIQUE: los registros históricos se conservan. El Service comprobará
-- duplicidad en el grupo para los estados activos usando el bloqueo común.
CREATE INDEX ix_confirmacion_parroquia_documento
    ON confirmacion_detalles(parroquia_id, numero_documento_hmac);

CREATE TABLE confirmacion_padrinos (
    -- PK por inscripción: como máximo UNA persona, padrino O madrina.
    inscripcion_id BIGINT PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    rol VARCHAR(7) NOT NULL CHECK (rol IN ('PADRINO', 'MADRINA')),
    nombre_completo VARCHAR(100) NOT NULL
        CHECK (char_length(btrim(nombre_completo)) BETWEEN 2 AND 100),
    cedula_cifrada BYTEA NOT NULL CHECK (octet_length(cedula_cifrada) > 0),
    ciudad_expedicion VARCHAR(100) NOT NULL
        CHECK (char_length(btrim(ciudad_expedicion)) BETWEEN 2 AND 100),
    version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_confirmacion_padrino_detalle
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES confirmacion_detalles(inscripcion_id, parroquia_id) ON DELETE RESTRICT
);

CREATE INDEX ix_confirmacion_padrinos_parroquia
    ON confirmacion_padrinos(parroquia_id, inscripcion_id);

-- Responsabilidades del Service/Validator, a implementar paso a paso:
-- * Exigir exactamente un padrino o madrina con bloque completo; la PK impide
--   un segundo, pero la existencia obligatoria se coordina en la transacción.
-- * Validar la cédula del padrino como texto de 6 a 10 dígitos.
-- * Comprobar fecha de Bautismo real y anterior al día actual de Bogotá.
-- * Verificar grupo CONFIRMACION de la parroquia, estado ABIERTO y cupo.
-- * Una inscripción/confirmando ocupa un cupo; no sumar al padrino/madrina.
-- * Guardar inscripción, detalle y padrino en una sola transacción.
-- * Cifrar documentos y fecha con claves/contextos propios de Confirmación.
-- * El estado inicial común es PENDIENTE_APROBACION tras migración 007.
-- * Mantener acceso público por correo de contacto y aprobación con sesión;
--   el envío de confirmación ocurre después de guardar la aprobación.
-- * No añadir padres/acudientes ni carga de documentos sin acordar requisitos.
-- Esta migración no habilita rutas, formularios ni envíos de correo.

COMMIT;
