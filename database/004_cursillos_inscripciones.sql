-- PASO 2 DE DATOS: inscripción común a los submódulos de cursillos.
-- Flujo: elegir cursillo -> formulario -> grupo -> confirmar inscripción.
-- No representa la celebración de un sacramento.
-- Requiere 001, 002 y 003 aplicadas. Ejecutar una sola vez con
-- ON_ERROR_STOP=1, después de revisar este archivo. No contiene semillas.

BEGIN;

-- El id ya es único por su PK. Esta clave compuesta permite que PostgreSQL
-- compruebe también que el solicitante pertenece a la parroquia inscrita.
-- Agrega una restricción; no altera usuarios ni datos existentes.
ALTER TABLE usuarios
  ADD CONSTRAINT uq_usuarios_id_parroquia UNIQUE (id, parroquia_id);

CREATE TABLE cursillo_inscripciones (
  id BIGSERIAL PRIMARY KEY,
  parroquia_id BIGINT NOT NULL REFERENCES parroquias(id) ON DELETE RESTRICT,
  grupo_id BIGINT NOT NULL,
  usuario_id BIGINT NOT NULL,
  -- Lo generará el servidor durante la confirmación, nunca el formulario.
  -- UNIQUE garantiza que no se repita; el formato se implementará después.
  radicado VARCHAR(64) NOT NULL CHECK (btrim(radicado) <> ''),
  -- Estados de INSCRIPCIÓN, independientes de los estados de los grupos.
  -- Se adopta el estado inicial indicado en el documento de Bautismo.
  estado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE_DOCUMENTOS'
    CHECK (estado IN (
      'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA', 'RECHAZADA', 'CANCELADA'
    )),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cursillo_inscripciones_radicado UNIQUE (radicado),
  CONSTRAINT uq_cursillo_inscripciones_id_parroquia UNIQUE (id, parroquia_id),
  CONSTRAINT fk_cursillo_inscripciones_grupo_parroquia
    FOREIGN KEY (grupo_id, parroquia_id)
    REFERENCES cursillo_grupos(id, parroquia_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cursillo_inscripciones_usuario_parroquia
    FOREIGN KEY (usuario_id, parroquia_id)
    REFERENCES usuarios(id, parroquia_id) ON DELETE RESTRICT
);

-- Consulta del solicitante: sus inscripciones dentro de su parroquia.
CREATE INDEX ix_cursillo_inscripciones_usuario
  ON cursillo_inscripciones(parroquia_id, usuario_id, creado_en DESC);

-- Consulta administrativa y futura comprobación de ocupación por grupo.
CREATE INDEX ix_cursillo_inscripciones_grupo_estado
  ON cursillo_inscripciones(parroquia_id, grupo_id, estado);

-- Los datos del niño, progenitores y padrinos irán en tablas de Bautismo.
-- La confirmación deberá insertar inscripción y formulario con el mismo
-- client y transacción. Esta tabla por sí sola no implementa ese proceso.
-- No se impone UNIQUE(usuario_id, grupo_id): una cuenta puede representar
-- a varios niños. La duplicidad se verificará por participante y grupo.
-- Aún no hay cálculo/reserva de cupos ni rutas para crear inscripciones.
-- La política de ocupación deberá acordarse antes de habilitar el guardado.
-- actualizado_en se mantendrá explícitamente en los futuros UPDATE.
-- No hay borrados en cascada: se conservan las relaciones de las solicitudes.

COMMIT;
