-- ============================================================
-- SCRIPT DE MIGRACIÓN 015: SOLICITUDES DE ACTIVACIÓN Y REACTIVACIÓN DE CIUDADES
-- ReportARG
-- ============================================================

CREATE TABLE IF NOT EXISTS solicitudes_activacion_ciudad (
  id_solicitud INT NOT NULL AUTO_INCREMENT,
  id_ciudad INT NULL DEFAULT NULL,
  nombre_ciudad VARCHAR(120) NOT NULL,
  provincia VARCHAR(120) NOT NULL,
  id_usuario INT NOT NULL,
  id_institucion INT NULL DEFAULT NULL,
  tipo_solicitante ENUM('ciudadano', 'institucion') NOT NULL DEFAULT 'ciudadano',
  tipo_solicitud ENUM('activacion', 'reactivacion') NOT NULL DEFAULT 'activacion',
  postula_principal TINYINT(1) NOT NULL DEFAULT 0,
  comentario TEXT NULL DEFAULT NULL,
  estado ENUM('pendiente', 'aprobada', 'rechazada') NOT NULL DEFAULT 'pendiente',
  motivo_rechazo TEXT NULL DEFAULT NULL,
  id_admin_resolucion INT NULL DEFAULT NULL,
  fecha_resolucion TIMESTAMP NULL DEFAULT NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_solicitud),
  KEY idx_sol_act_ciudad_estado (estado, postula_principal, fecha_creacion),
  KEY idx_sol_act_ciudad_localidad (nombre_ciudad, provincia),
  KEY idx_sol_act_ciudad_usuario (id_usuario, estado),
  KEY idx_sol_act_ciudad_id (id_ciudad),
  CONSTRAINT fk_sol_act_ciudad
    FOREIGN KEY (id_ciudad) REFERENCES ciudades (id_ciudad) ON DELETE SET NULL,
  CONSTRAINT fk_sol_act_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario) ON DELETE CASCADE,
  CONSTRAINT fk_sol_act_institucion
    FOREIGN KEY (id_institucion) REFERENCES instituciones (id_institucion) ON DELETE SET NULL,
  CONSTRAINT fk_sol_act_admin
    FOREIGN KEY (id_admin_resolucion) REFERENCES usuarios (id_usuario) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

