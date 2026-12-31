-- PASO 1: catálogo y grupos del módulo general de Cursillos y Formación.
-- Fuente: 01_Especificacion_Modulo_General_Cursillos.docx, secciones 5.1 y 5.2.
-- Preparado para revisión; no ejecutar automáticamente desde la aplicación.
-- Prerrequisitos: 001_schema.sql y 002_reservas_extension.sql aplicados.
-- Ejecutar una sola vez, con el cliente SQL configurado para detenerse ante errores.
-- No modifica tablas existentes ni crea datos de ejemplo.

BEGIN;

-- 1. CATÁLOGO
-- Representa un tipo de formación por parroquia, no una celebración sacramental.
-- Cada parroquia puede tener como máximo un registro de cada código.
CREATE TABLE cursillos (
  id BIGSERIAL PRIMARY KEY,
  parroquia_id BIGINT NOT NULL REFERENCES parroquias(id) ON DELETE RESTRICT,
  codigo VARCHAR(30) NOT NULL
    CHECK (codigo IN ('BAUTISMO', 'PRIMERA_COMUNION', 'CONFIRMACION', 'MATRIMONIO')),
  nombre VARCHAR(120) NOT NULL CHECK (btrim(nombre) <> ''),
  descripcion TEXT,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cursillos_parroquia_codigo UNIQUE (parroquia_id, codigo),
  -- Permite que los grupos referencien catálogo y parroquia conjuntamente.
  CONSTRAINT uq_cursillos_id_parroquia UNIQUE (id, parroquia_id)
);

-- 2. GRUPOS
-- Un cursillo puede ofrecer varios grupos. La capacidad no es un contador de
-- inscritos: la ocupación se calculará cuando exista el modelo de inscripciones.
CREATE TABLE cursillo_grupos (
  id BIGSERIAL PRIMARY KEY,
  parroquia_id BIGINT NOT NULL,
  cursillo_id BIGINT NOT NULL,
  nombre VARCHAR(100) NOT NULL CHECK (btrim(nombre) <> ''),
  descripcion TEXT,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  -- Horario local de referencia para una jornada del grupo.
  -- Puede omitirse completo si aún no está definido; no admite solo una hora.
  -- Las sesiones concretas y su zona horaria se abordarán en otro paso.
  hora_inicio TIME,
  hora_fin TIME,
  dias_semana VARCHAR(70),
  aula VARCHAR(100),
  responsable_nombre VARCHAR(120),
  cupo_maximo INTEGER NOT NULL CHECK (cupo_maximo > 0),
  estado VARCHAR(20) NOT NULL DEFAULT 'BORRADOR'
    CHECK (estado IN ('BORRADOR', 'ABIERTO', 'CERRADO', 'FINALIZADO')),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ck_cursillo_grupos_fechas CHECK (fecha_fin >= fecha_inicio),
  CONSTRAINT ck_cursillo_grupos_horas CHECK (
    (hora_inicio IS NULL AND hora_fin IS NULL)
    OR (hora_inicio IS NOT NULL AND hora_fin IS NOT NULL AND hora_fin > hora_inicio)
  ),
  -- Impide vincular un grupo de una parroquia con el catálogo de otra.
  CONSTRAINT fk_cursillo_grupos_cursillo_parroquia
    FOREIGN KEY (cursillo_id, parroquia_id)
    REFERENCES cursillos(id, parroquia_id) ON DELETE RESTRICT,
  CONSTRAINT uq_cursillo_grupos_id_parroquia UNIQUE (id, parroquia_id)
);

-- Consultas habituales: grupos de un cursillo filtrados por estado.
CREATE INDEX ix_cursillo_grupos_cursillo_estado
  ON cursillo_grupos(cursillo_id, estado);

-- Consultas administrativas de grupos dentro de una parroquia.
CREATE INDEX ix_cursillo_grupos_parroquia_estado
  ON cursillo_grupos(parroquia_id, estado);

-- ACLARACIONES PARA LAS SIGUIENTES CAPAS:
-- * actualizado_en tiene valor inicial; los futuros UPDATE del Repository deben
--   asignar NOW(). No hay un trigger de actualización automática en este paso.
-- * dias_semana es un resumen visual, no un calendario de recurrencia.
-- * aula y responsable_nombre son textos conforme al documento; todavía no
--   reservan espacios ni conceden permisos a un catequista.
-- * ABIERTO no garantiza disponibilidad: faltan inscripciones, unidad de cupo
--   y estados que consumen capacidad. No se promete control de sobrecupos aquí.
-- * El período de inscripción, cancelaciones y cambios de capacidad requieren
--   reglas acordadas antes de implementar la operación de inscripción.
-- * No se agregan estados de inscripciones, radicados ni reglas de Bautismo.

COMMIT;
