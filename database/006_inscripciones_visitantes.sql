-- Visitantes con correo de contacto, sin cuenta ni permisos administrativos.
-- Requiere 001 a 005. No modifica ni elimina las inscripciones anteriores.
BEGIN;
ALTER TABLE cursillo_inscripciones ALTER COLUMN usuario_id DROP NOT NULL;
ALTER TABLE cursillo_inscripciones ADD COLUMN correo_contacto VARCHAR(254);
ALTER TABLE cursillo_inscripciones ADD CONSTRAINT ck_inscripcion_contacto
  CHECK (usuario_id IS NOT NULL OR correo_contacto IS NOT NULL);
ALTER TABLE cursillo_inscripciones ADD CONSTRAINT ck_inscripcion_correo
  CHECK (correo_contacto IS NULL OR (
    correo_contacto = btrim(correo_contacto)
    AND correo_contacto ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ));
-- La FK de usuario/parroquia continúa aplicándose a las altas con usuario.
-- Correo sin verificar: no otorga identidad, sesión, rol ni acceso a consultas.
COMMIT;
