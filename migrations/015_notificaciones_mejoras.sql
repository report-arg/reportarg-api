-- ============================================================
-- SCRIPT DE MIGRACIÓN 015: MEJORAS AL SISTEMA DE NOTIFICACIONES
-- ReportARG - Extensión de tabla notificaciones (Rollup, SSE, Estado, Actores)
-- ============================================================

SET FOREIGN_KEY_CHECKS = 0;

DROP PROCEDURE IF EXISTS upgrade_notificaciones_mejoras;
DELIMITER $$
CREATE PROCEDURE upgrade_notificaciones_mejoras()
BEGIN
  -- 1. id_actor: usuario que originó la acción
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'id_actor'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN id_actor INT NULL AFTER id_usuario;
  END IF;

  -- 2. id_institucion: FK nullable para notificaciones institucionales sin reclamo
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'id_institucion'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN id_institucion INT NULL AFTER id_reclamo;
    ALTER TABLE notificaciones
      ADD CONSTRAINT fk_notificaciones_institucion
      FOREIGN KEY (id_institucion) REFERENCES instituciones (id_institucion) ON DELETE SET NULL;
  END IF;

  -- 3. group_key: clave de agrupación para rollup
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'group_key'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN group_key VARCHAR(150) NULL AFTER id_institucion;
  END IF;

  -- 4. status: ACTIVE | REVOKED
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'status'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' AFTER leida;
  END IF;

  -- 5. is_stale y stale_reason
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'is_stale'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN is_stale TINYINT(1) NOT NULL DEFAULT 0 AFTER status;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'stale_reason'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN stale_reason VARCHAR(60) NULL AFTER is_stale;
  END IF;

  -- 6. fecha_modificacion
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'fecha_modificacion'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN fecha_modificacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER fecha_lectura;
  END IF;

  -- 7. rollup_json y metadata_json
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'rollup_json'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN rollup_json JSON NULL AFTER fecha_modificacion;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND COLUMN_NAME = 'metadata_json'
  ) THEN
    ALTER TABLE notificaciones ADD COLUMN metadata_json JSON NULL AFTER rollup_json;
  END IF;

  -- 8. Índice compuesto para rollup eficiente
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND INDEX_NAME = 'idx_notif_rollup'
  ) THEN
    CREATE INDEX idx_notif_rollup ON notificaciones (id_usuario, group_key, leida, fecha_modificacion);
  END IF;

  -- 9. Índice por institución
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notificaciones' AND INDEX_NAME = 'idx_notif_institucion'
  ) THEN
    CREATE INDEX idx_notif_institucion ON notificaciones (id_institucion);
  END IF;
END $$
DELIMITER ;

CALL upgrade_notificaciones_mejoras();
DROP PROCEDURE IF EXISTS upgrade_notificaciones_mejoras;

SET FOREIGN_KEY_CHECKS = 1;
