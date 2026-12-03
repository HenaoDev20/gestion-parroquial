-- Ejecutar SOLO en una base temporal, después de las migraciones 001 a 005.
-- Datos ficticios. Los bytes de prueba NO son un cifrado real.
\set ON_ERROR_STOP on

BEGIN;

CREATE FUNCTION pg_temp.esperar_error(sentencia TEXT, codigo TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE sentencia;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = codigo THEN RETURN; END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'La sentencia debía fallar con SQLSTATE %', codigo;
END;
$$;

INSERT INTO parroquias(id, nombre) VALUES (9002, 'Parroquia ficticia de pruebas');
INSERT INTO usuarios(id, parroquia_id, nombre, correo, password_hash, rol)
VALUES (9001, 1, 'Solicitante ficticio', 'sql-test@example.com', 'NO_ES_UN_HASH_REAL', 'feligrés');
INSERT INTO cursillos(id, parroquia_id, codigo, nombre)
VALUES (9001, 1, 'BAUTISMO', 'Bautismo de prueba');
INSERT INTO cursillo_grupos(id, parroquia_id, cursillo_id, nombre, fecha_inicio, fecha_fin, cupo_maximo)
VALUES (9001, 1, 9001, 'Grupo ficticio', '2030-01-01', '2030-01-01', 20);
INSERT INTO cursillo_inscripciones(id, parroquia_id, grupo_id, usuario_id, radicado)
VALUES (9001, 1, 9001, 9001, 'CUR-TEST-9001');

-- Radicado único y estados válidos.
SELECT pg_temp.esperar_error($q$
  INSERT INTO cursillo_inscripciones(parroquia_id, grupo_id, usuario_id, radicado)
  VALUES (1, 9001, 9001, 'CUR-TEST-9001')
$q$, '23505');
SELECT pg_temp.esperar_error($q$
  UPDATE cursillo_inscripciones SET estado = 'OTRO' WHERE id = 9001
$q$, '23514');

-- Crear un grupo en otra parroquia para comprobar usuario/parroquia.
INSERT INTO cursillos(id, parroquia_id, codigo, nombre)
VALUES (9002, 9002, 'BAUTISMO', 'Otra parroquia');
INSERT INTO cursillo_grupos(id, parroquia_id, cursillo_id, nombre, fecha_inicio, fecha_fin, cupo_maximo)
VALUES (9002, 9002, 9002, 'Grupo ajeno', '2030-01-01', '2030-01-01', 20);
SELECT pg_temp.esperar_error($q$
  INSERT INTO cursillo_inscripciones(parroquia_id, grupo_id, usuario_id, radicado)
  VALUES (1, 9002, 9001, 'CUR-TEST-GRUPO-AJENO')
$q$, '23503');
SELECT pg_temp.esperar_error($q$
  INSERT INTO cursillo_inscripciones(parroquia_id, grupo_id, usuario_id, radicado)
  VALUES (9002, 9002, 9001, 'CUR-TEST-USUARIO-AJENO')
$q$, '23503');

INSERT INTO bautismo_detalles(inscripcion_id, parroquia_id, nombre_nino, sexo,
  nuip_cifrado, fecha_nacimiento_cifrada, nuip_hmac, version_clave)
VALUES (9001, 1, 'Niño ficticio', 'M', decode('01', 'hex'), decode('02', 'hex'),
  decode(repeat('ab', 32), 'hex'), 'TEST');
SELECT pg_temp.esperar_error($q$
  UPDATE bautismo_detalles SET parroquia_id = 9002 WHERE inscripcion_id = 9001
$q$, '23503');
SELECT pg_temp.esperar_error($q$
  UPDATE bautismo_detalles SET nuip_hmac = decode('ab', 'hex') WHERE inscripcion_id = 9001
$q$, '23514');
SELECT pg_temp.esperar_error($q$
  UPDATE bautismo_detalles SET sexo = 'X' WHERE inscripcion_id = 9001
$q$, '23514');

INSERT INTO bautismo_familiares(inscripcion_id, parroquia_id, rol, nombre_completo,
  cedula_cifrada, version_clave, ciudad_expedicion, celular, estado_civil)
VALUES (9001, 1, 'MADRE', 'Madre ficticia', decode('03', 'hex'), 'TEST', 'Ciudad', '3000000000', 'Soltera');
INSERT INTO bautismo_familiares(inscripcion_id, parroquia_id, rol, nombre_completo,
  cedula_cifrada, version_clave, estado_civil)
VALUES (9001, 1, 'PADRINO', 'Padrino ficticio', decode('04', 'hex'), 'TEST', 'Soltero');
SELECT pg_temp.esperar_error($q$
  INSERT INTO bautismo_familiares(inscripcion_id, parroquia_id, rol, nombre_completo,
    cedula_cifrada, version_clave, estado_civil)
  VALUES (9001, 1, 'PADRINO', 'Otro padrino', decode('05', 'hex'), 'TEST', 'Soltero')
$q$, '23505');
SELECT pg_temp.esperar_error($q$
  UPDATE bautismo_familiares SET celular = NULL WHERE inscripcion_id = 9001 AND rol = 'MADRE'
$q$, '23514');
SELECT pg_temp.esperar_error($q$
  UPDATE bautismo_familiares SET parroquia_id = 9002 WHERE inscripcion_id = 9001
$q$, '23503');
SELECT pg_temp.esperar_error($q$
  DELETE FROM cursillo_inscripciones WHERE id = 9001
$q$, '23503');

-- Un fallo en una transacción/subtransacción no deja una inscripción huérfana.
DO $$
BEGIN
  IF (SELECT estado FROM cursillo_inscripciones WHERE id = 9001) <> 'PENDIENTE_DOCUMENTOS' THEN
    RAISE EXCEPTION 'Estado inicial incorrecto';
  END IF;
  BEGIN
    INSERT INTO cursillo_inscripciones(id, parroquia_id, grupo_id, usuario_id, radicado)
    VALUES (9009, 1, 9001, 9001, 'CUR-TEST-ROLLBACK');
    RAISE EXCEPTION USING ERRCODE = 'P9001', MESSAGE = 'Fallo simulado antes de guardar formulario';
  EXCEPTION WHEN SQLSTATE 'P9001' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM cursillo_inscripciones WHERE id = 9009) THEN
    RAISE EXCEPTION 'El rollback dejó una inscripción parcial';
  END IF;
END;
$$;

ROLLBACK;
SELECT 'OK: migraciones, relaciones, restricciones y rollback verificados' AS resultado;
