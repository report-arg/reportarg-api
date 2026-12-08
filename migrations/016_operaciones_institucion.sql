-- =========================================================================
-- MIGRACIÓN 016: Operaciones habilitadas por institución
-- Permite configurar independientemente si una institución puede gestionar
-- reclamos y/o publicar comunicados oficiales (ambas activas por defecto
-- para preservar compatibilidad con las instituciones ya registradas).
-- =========================================================================

ALTER TABLE instituciones
  ADD COLUMN puede_gestionar_reclamos TINYINT(1) NOT NULL DEFAULT 1 AFTER es_principal,
  ADD COLUMN puede_publicar_comunicados TINYINT(1) NOT NULL DEFAULT 1 AFTER puede_gestionar_reclamos;

