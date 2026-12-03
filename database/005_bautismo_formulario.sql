-- PASO 3 DE DATOS: formulario del CURSILLO de Bautismo.
-- Requiere 001 a 004 aplicadas. Ejecutar una sola vez con ON_ERROR_STOP=1
-- después de revisar el archivo. No contiene datos personales ni semillas.
-- Radicado, usuario, grupo y estado se mantienen en cursillo_inscripciones.

BEGIN;

-- Una inscripción de Bautismo tiene un único formulario del niño o niña.
CREATE TABLE bautismo_detalles (
  inscripcion_id BIGINT PRIMARY KEY,
  parroquia_id BIGINT NOT NULL,
  nombre_nino VARCHAR(100) NOT NULL
    CHECK (char_length(btrim(nombre_nino)) BETWEEN 2 AND 100),
  sexo CHAR(1) NOT NULL CHECK (sexo IN ('M', 'F')),
  -- La aplicación cifrará estos valores antes de enviarlos a PostgreSQL.
  -- BYTEA almacena el resultado binario, no el NUIP/fecha en texto plano.
  nuip_cifrado BYTEA NOT NULL CHECK (octet_length(nuip_cifrado) > 0),
  fecha_nacimiento_cifrada BYTEA NOT NULL
    CHECK (octet_length(fecha_nacimiento_cifrada) > 0),
  -- HMAC-SHA256 para buscar duplicados sin descifrar el NUIP.
  -- No es UNIQUE: el mismo niño puede aparecer en solicitudes históricas.
  nuip_hmac BYTEA NOT NULL CHECK (octet_length(nuip_hmac) = 32),
  -- Identifica la versión de claves usada; no contiene ninguna clave secreta.
  version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bautismo_detalles_id_parroquia UNIQUE (inscripcion_id, parroquia_id),
  CONSTRAINT fk_bautismo_detalles_inscripcion_parroquia
    FOREIGN KEY (inscripcion_id, parroquia_id)
    REFERENCES cursillo_inscripciones(id, parroquia_id) ON DELETE RESTRICT
);

CREATE INDEX ix_bautismo_detalles_parroquia_nuip
  ON bautismo_detalles(parroquia_id, nuip_hmac);

-- Solo se registra cada familiar que se haya incluido en el formulario.
CREATE TABLE bautismo_familiares (
  id BIGSERIAL PRIMARY KEY,
  inscripcion_id BIGINT NOT NULL,
  parroquia_id BIGINT NOT NULL,
  rol VARCHAR(12) NOT NULL CHECK (rol IN ('PADRE', 'MADRE', 'PADRINO', 'MADRINA')),
  nombre_completo VARCHAR(100) NOT NULL
    CHECK (char_length(btrim(nombre_completo)) BETWEEN 2 AND 100),
  cedula_cifrada BYTEA NOT NULL CHECK (octet_length(cedula_cifrada) > 0),
  version_clave VARCHAR(30) NOT NULL CHECK (btrim(version_clave) <> ''),
  ciudad_expedicion VARCHAR(80)
    CHECK (ciudad_expedicion IS NULL OR btrim(ciudad_expedicion) <> ''),
  celular VARCHAR(10) CHECK (celular IS NULL OR celular ~ '^3[0-9]{9}$'),
  estado_civil VARCHAR(30) NOT NULL CHECK (btrim(estado_civil) <> ''),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bautismo_familiares_inscripcion_rol UNIQUE (inscripcion_id, rol),
  CONSTRAINT ck_bautismo_progenitor_contacto CHECK (
    rol NOT IN ('PADRE', 'MADRE')
    OR (ciudad_expedicion IS NOT NULL AND celular IS NOT NULL)
  ),
  CONSTRAINT fk_bautismo_familiares_detalle_parroquia
    FOREIGN KEY (inscripcion_id, parroquia_id)
    REFERENCES bautismo_detalles(inscripcion_id, parroquia_id) ON DELETE RESTRICT
);

-- Consulta de familiares de inscripciones dentro de una parroquia.
CREATE INDEX ix_bautismo_familiares_parroquia_inscripcion
  ON bautismo_familiares(parroquia_id, inscripcion_id);

-- RESPONSABILIDADES DEL FUTURO SERVICE/REPOSITORY:
-- * Validar formato del NUIP/cédula y fecha anterior a hoy antes de cifrar.
-- * Exigir al menos un PADRE/MADRE y un PADRINO/MADRINA; un CHECK de una
--   sola fila no puede garantizar esos mínimos entre varias filas.
-- * Verificar que la inscripción apunta a un cursillo con codigo BAUTISMO.
-- * Guardar inscripción, detalle y familiares en una misma transacción.
-- * Comprobar duplicados por NUIP HMAC, grupo y estados activos, con el
--   bloqueo de grupo compartido por todas las operaciones de inscripción.
-- * Definir el formato del sobre AES-256-GCM (nonce, tag y ciphertext),
--   claves/versiones y HMAC antes de habilitar el guardado. Estas columnas
--   no cifran automáticamente ni validan la autenticidad de los datos.
-- * No registrar documentos ni fecha de nacimiento en logs o mensajes.
-- * No hay ON DELETE CASCADE; se preservan relaciones y registros.

COMMIT;
