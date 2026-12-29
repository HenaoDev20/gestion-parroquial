-- Formulario del cursillo de Primera Comunión. Requiere migraciones 001 a 009.
-- Ejecutar una sola vez con ON_ERROR_STOP=1, después de revisar el archivo.
-- No modifica tablas existentes ni inscripciones, grupos o datos de Bautismo.
-- La inscripción, el radicado, correo, estado y aprobación siguen en la tabla común.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE primera_comunion_detalles (
    inscripcion_id BIGINT PRIMARY KEY,
    parroquia_id BIGINT NOT NULL,
    primer_nombre_nino VARCHAR(40) NOT NULL
        CHECK (char_length(btrim(primer_nombre_nino)) BETWEEN 2 AND 40),
    segundo_nombre_nino VARCHAR(40)
        CHECK (segundo_nombre_nino IS NULL OR char_length(btrim(segundo_nombre_nino)) BETWEEN 2 AND 40),
    primer_apellido_nino VARCHAR(40) NOT NULL
        CHECK (char_length(btrim(primer_apellido_nino)) BETWEEN 2 AND 40),
    segundo_apellido_nino VARCHAR(40)
        CHECK (segundo_apellido_nino IS NULL OR char_length(btrim(segundo_apellido_nino)) BETWEEN 2 AND 40),
    sexo_nino CHAR(1) NOT NULL CHECK (sexo_nino IN ('M', 'F')),
    -- Identificación de texto: validar/normalizar antes de cifrar, conservando
    -- ceros iniciales. El diccionario admite 8 a 12 caracteres alfanuméricos.
    documento_nino_cifrado BYTEA NOT NULL CHECK (octet_length(documento_nino_cifrado) > 0),
    documento_nino_hmac BYTEA NOT NULL CHECK (octet_length(documento_nino_hmac) = 32),
    -- Calcular edad desde nacimiento; no almacenar una edad que quede desactualizada.
    fecha_nacimiento_cifrada BYTEA NOT NULL CHECK (octet_length(fecha_nacimiento_cifrada) > 0),
    version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
    parroquia_bautismo VARCHAR(120) NOT NULL CHECK (btrim(parroquia_bautismo) <> ''),
    ciudad_depto_bautismo VARCHAR(120) NOT NULL CHECK (btrim(ciudad_depto_bautismo) <> ''),
    -- El Validator definirá la normalización de fijo/celular antes del alta.
    telefono_contacto VARCHAR(20) NOT NULL
        CHECK (char_length(btrim(telefono_contacto)) BETWEEN 7 AND 20),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_primera_comunion_detalle_parroquia UNIQUE (inscripcion_id, parroquia_id),
    CONSTRAINT fk_primera_comunion_inscripcion_parroquia
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES cursillo_inscripciones(id, parroquia_id) ON DELETE RESTRICT
);

CREATE INDEX ix_primera_comunion_parroquia_documento
    ON primera_comunion_detalles(parroquia_id, documento_nino_hmac);

CREATE TABLE primera_comunion_progenitores (
    id BIGSERIAL PRIMARY KEY,
    inscripcion_id BIGINT NOT NULL,
    parroquia_id BIGINT NOT NULL,
    rol VARCHAR(5) NOT NULL CHECK (rol IN ('PADRE', 'MADRE')),
    nombre_completo VARCHAR(120) NOT NULL
        CHECK (char_length(btrim(nombre_completo)) BETWEEN 3 AND 120),
    documento_cifrado BYTEA NOT NULL CHECK (octet_length(documento_cifrado) > 0),
    version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
    expedicion_documento VARCHAR(80) NOT NULL
        CHECK (char_length(btrim(expedicion_documento)) BETWEEN 3 AND 80),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_primera_comunion_progenitor_rol UNIQUE (inscripcion_id, rol),
    CONSTRAINT fk_primera_comunion_progenitor_detalle
        FOREIGN KEY (inscripcion_id, parroquia_id)
        REFERENCES primera_comunion_detalles(inscripcion_id, parroquia_id) ON DELETE RESTRICT
);

CREATE INDEX ix_primera_comunion_progenitores_parroquia
    ON primera_comunion_progenitores(parroquia_id, inscripcion_id);

-- Reglas que implementará el Service:
-- * Exigir al menos un progenitor completo; no solicitar padrinos.
-- * Verificar grupo PRIMERA_COMUNION de la parroquia y disponibilidad/cupo.
-- * Una inscripción/niño ocupa un cupo. Duplicidad por documento, grupo y
--   estados activos; el índice HMAC no es UNIQUE para conservar históricos.
-- * Guardar inscripción, detalle y progenitores en una sola transacción.
-- * Validar nacimiento anterior a hoy; rango de edad pendiente de confirmación.
-- * Cifrar documentos y nacimiento con contexto propio de PRIMERA_COMUNION;
--   no reutilizar el contexto ni la validación de NUIP numérico de Bautismo.
-- * La fecha de celebración sacramental no forma parte de este cursillo.
-- * Catequista se representa inicialmente mediante responsable_nombre del grupo.
--   No inventar FK de catequista/párroco ni duplicar estos datos en cada niño.
-- * El correo y aprobación comunes se conectarán en etapas posteriores.
-- Esta migración por sí sola no habilita formulario, rutas ni envío de correo.

COMMIT;
