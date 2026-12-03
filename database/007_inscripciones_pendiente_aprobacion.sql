-- Cambio de alcance: los documentos se presentan físicamente en el curso.
-- Requiere 001 a 006. Preparada para ejecutar una sola vez con ON_ERROR_STOP=1.
-- IMPORTANTE: aplicar después de adaptar el Service y los filtros al nuevo
-- estado. El código anterior no lo cuenta al calcular ocupación/duplicados.
-- Esta migración no habilita la aprobación ni el envío de WhatsApp.

BEGIN;

-- Evitar escrituras entre el cambio de restricción y la conversión de datos.
-- Si la tabla está ocupada, abortar para reprogramar el cambio sin espera larga.
SET LOCAL lock_timeout = '5s';
LOCK TABLE cursillo_inscripciones IN ACCESS EXCLUSIVE MODE;

-- Nombre generado por PostgreSQL para el CHECK de estado de la migración 004.
-- No se usa IF EXISTS: un esquema inesperado debe detener la migración.
ALTER TABLE cursillo_inscripciones
    DROP CONSTRAINT cursillo_inscripciones_estado_check;

UPDATE cursillo_inscripciones
SET estado = 'PENDIENTE_APROBACION', actualizado_en = NOW()
WHERE estado = 'PENDIENTE_DOCUMENTOS';

ALTER TABLE cursillo_inscripciones
    ALTER COLUMN estado SET DEFAULT 'PENDIENTE_APROBACION';

-- Mantener los otros estados para conservar registros históricos.
-- Su presencia en este CHECK no habilita nuevas transiciones en la API.
ALTER TABLE cursillo_inscripciones
    ADD CONSTRAINT cursillo_inscripciones_estado_check
    CHECK (estado IN (
        'PENDIENTE_APROBACION', 'EN_REVISION', 'APROBADA', 'RECHAZADA', 'CANCELADA'
    ));

-- No cambian ids, radicados, grupos, contactos ni formularios relacionados.
-- EN_REVISION, APROBADA, RECHAZADA y CANCELADA se conservan sin modificaciones.
COMMIT;
