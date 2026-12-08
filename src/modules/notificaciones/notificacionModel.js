const db = require('../../config/db');
const {
  NOTIFICATION_STATUS,
  MISSING_RESOURCE_STRATEGY,
} = require('./notificaciones.constants');
const { getNotificationConfig } = require('./notificaciones.registry');

function parseJsonField(val) {
  if (!val) return null;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return null;
}

function serializeJsonField(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch {
    return null;
  }
}

const NotificationModel = {

  /**
   * Obtiene las notificaciones pertenecientes al usuario autenticado.
   * Detecta recursos asociados eliminados (reclamos/instituciones) y aplica la estrategia del registro.
   * @param {number} idUsuario
   * @param {Object} [filtros]
   * @param {number} [filtros.limite=20]
   * @param {boolean} [filtros.soloNoLeidas=false]
   * @param {boolean} [filtros.soloLeidas=false]
   */
  async getByUsuario(idUsuario, { limite = 20, soloNoLeidas = false, soloLeidas = false } = {}) {
    const limitNum = Math.max(1, Math.min(Number(limite) || 20, 100));
    let whereClause = 'WHERE n.id_usuario = ?';
    const params = [Number(idUsuario)];

    if (soloNoLeidas) {
      whereClause += " AND n.leida = 0 AND COALESCE(n.status, 'ACTIVE') = 'ACTIVE'";
    } else if (soloLeidas) {
      whereClause += ' AND n.leida = 1';
    }

    params.push(limitNum);

    const [rows] = await db.query(`
      SELECT
        n.id_notificacion AS id,
        n.id_notificacion,
        n.id_usuario,
        n.id_actor,
        COALESCE(n.tipo, 'CLAIM_STATUS_CHANGED') AS tipo,
        COALESCE(n.titulo, 'Notificación') AS titulo,
        n.mensaje,
        n.id_reclamo,
        n.id_institucion,
        n.group_key,
        n.leida,
        COALESCE(n.status, 'ACTIVE') AS status,
        COALESCE(n.is_stale, 0) AS is_stale,
        n.stale_reason,
        COALESCE(n.fecha_creacion, n.fecha) AS fecha_creacion,
        COALESCE(n.fecha_creacion, n.fecha) AS fecha,
        n.fecha_lectura,
        COALESCE(n.fecha_modificacion, n.fecha_creacion, n.fecha) AS fecha_modificacion,
        n.rollup_json,
        n.metadata_json,
        r.id_reclamo AS reclamo_id_actual,
        r.titulo AS reclamo_titulo,
        i.id_institucion AS institucion_id_actual,
        i.nombre AS institucion_nombre
      FROM notificaciones n
      LEFT JOIN reclamos r ON r.id_reclamo = n.id_reclamo
      LEFT JOIN instituciones i ON i.id_institucion = n.id_institucion
      ${whereClause}
      ORDER BY COALESCE(n.fecha_modificacion, n.fecha_creacion, n.fecha) DESC
      LIMIT ?
    `, params);

    const list = Array.isArray(rows) ? rows : [];
    const idsToRevoke = [];
    const idsToDelete = [];
    const result = [];

    for (const r of list) {
      const config = getNotificationConfig(r.tipo);
      const reclamoMissing = r.id_reclamo != null && r.reclamo_id_actual === null;
      const institucionMissing = r.id_institucion != null && r.institucion_id_actual === null;
      const missingResource = reclamoMissing || institucionMissing;

      let status = r.status || NOTIFICATION_STATUS.ACTIVE;
      let isStale = Boolean(r.is_stale);
      let staleReason = r.stale_reason || null;
      let leida = Boolean(r.leida);

      if (missingResource && status === NOTIFICATION_STATUS.ACTIVE) {
        if (config.missingResourceStrategy === MISSING_RESOURCE_STRATEGY.DELETE) {
          idsToDelete.push(r.id_notificacion || r.id);
          continue;
        }
        status = NOTIFICATION_STATUS.REVOKED;
        isStale = true;
        staleReason = 'RESOURCE_NOT_FOUND';
        leida = true;
        idsToRevoke.push(r.id_notificacion || r.id);
      }

      const recursoDisponible = !missingResource && status !== NOTIFICATION_STATUS.REVOKED && !isStale;
      const rollup = parseJsonField(r.rollup_json);
      const metadata = parseJsonField(r.metadata_json);

      result.push({
        ...r,
        leida,
        status,
        is_stale: isStale,
        stale_reason: staleReason,
        recurso_existe: !missingResource,
        recursoDisponible,
        rollup,
        metadata,
      });
    }

    // Persistir revocaciones/eliminaciones detectadas en segundo plano sin romper la lectura
    if (idsToRevoke.length > 0) {
      const placeholders = idsToRevoke.map(() => '?').join(',');
      db.query(
        `UPDATE notificaciones
         SET status = 'REVOKED', is_stale = 1, stale_reason = 'RESOURCE_NOT_FOUND', leida = 1
         WHERE id_notificacion IN (${placeholders}) AND status = 'ACTIVE'`,
        idsToRevoke
      ).catch(() => {});
    }

    if (idsToDelete.length > 0) {
      const placeholders = idsToDelete.map(() => '?').join(',');
      db.query(
        `DELETE FROM notificaciones WHERE id_notificacion IN (${placeholders})`,
        idsToDelete
      ).catch(() => {});
    }

    return result;
  },

  /**
   * Obtiene una notificación por su ID y valida destinatario si se provee idUsuario.
   */
  async getById(idNotificacion, idUsuario = null) {
    const params = [Number(idNotificacion)];
    let sql = `
      SELECT
        n.*,
        r.id_reclamo AS reclamo_id_actual,
        r.titulo AS reclamo_titulo,
        i.id_institucion AS institucion_id_actual,
        i.nombre AS institucion_nombre
      FROM notificaciones n
      LEFT JOIN reclamos r ON r.id_reclamo = n.id_reclamo
      LEFT JOIN instituciones i ON i.id_institucion = n.id_institucion
      WHERE n.id_notificacion = ?
    `;
    if (idUsuario !== null) {
      sql += ' AND n.id_usuario = ?';
      params.push(Number(idUsuario));
    }
    const [[row]] = await db.query(sql, params);
    if (!row) return null;
    return {
      ...row,
      id: row.id_notificacion,
      leida: Boolean(row.leida),
      status: row.status || NOTIFICATION_STATUS.ACTIVE,
      is_stale: Boolean(row.is_stale),
      rollup: parseJsonField(row.rollup_json),
      metadata: parseJsonField(row.metadata_json),
    };
  },

  /**
   * Busca una notificación activa no leída del mismo usuario y group_key dentro de la ventana horaria.
   */
  async findActiveUnreadByGroupKey(idUsuario, groupKey, windowHours = 48, connection = db) {
    if (!idUsuario || !groupKey) return null;
    const hours = Math.max(1, Number(windowHours) || 48);
    const [rows] = await connection.query(`
      SELECT
        n.*,
        COALESCE(n.fecha_creacion, n.fecha) AS fecha_creacion,
        COALESCE(n.fecha_modificacion, n.fecha_creacion, n.fecha) AS fecha_modificacion
      FROM notificaciones n
      WHERE n.id_usuario = ?
        AND n.group_key = ?
        AND n.leida = 0
        AND COALESCE(n.status, 'ACTIVE') = 'ACTIVE'
        AND COALESCE(n.fecha_modificacion, n.fecha_creacion, n.fecha) >= DATE_SUB(NOW(), INTERVAL ? HOUR)
      ORDER BY COALESCE(n.fecha_modificacion, n.fecha_creacion, n.fecha) DESC
      LIMIT 1
    `, [Number(idUsuario), String(groupKey), hours]);

    const row = rows?.[0];
    if (!row) return null;
    return {
      ...row,
      id: row.id_notificacion,
      leida: Boolean(row.leida),
      status: row.status || NOTIFICATION_STATUS.ACTIVE,
      is_stale: Boolean(row.is_stale),
      rollup: parseJsonField(row.rollup_json),
      metadata: parseJsonField(row.metadata_json),
    };
  },

  /**
   * Actualiza in-place una notificación agrupada (rollup).
   */
  async updateRollup(idNotificacion, { titulo, mensaje, idActor = null, rollup = null, metadata = null }, connection = db) {
    const [result] = await connection.query(`
      UPDATE notificaciones
      SET
        titulo = ?,
        mensaje = ?,
        id_actor = COALESCE(?, id_actor),
        rollup_json = ?,
        metadata_json = ?,
        fecha_modificacion = NOW()
      WHERE id_notificacion = ?
    `, [
      titulo,
      mensaje,
      idActor ? Number(idActor) : null,
      serializeJsonField(rollup),
      serializeJsonField(metadata),
      Number(idNotificacion),
    ]);
    return result?.affectedRows || 0;
  },

  /**
   * Marca una notificación como REVOKED / stale (ej. recurso eliminado).
   */
  async marcarRevocada(idNotificacion, staleReason = 'RESOURCE_NOT_FOUND', connection = db) {
    const [result] = await connection.query(`
      UPDATE notificaciones
      SET status = 'REVOKED', is_stale = 1, stale_reason = ?, leida = 1
      WHERE id_notificacion = ?
    `, [staleReason, Number(idNotificacion)]);
    return result?.affectedRows || 0;
  },

  /**
   * Marca una notificación específica como leída si pertenece al usuario.
   * @returns {number} Cantidad de filas afectadas (1 si fue actualizada, 0 si no existe o no pertenece al usuario)
   */
  async marcarLeida(idNotificacion, idUsuario) {
    const [result] = await db.query(`
      UPDATE notificaciones
      SET leida = 1, fecha_lectura = NOW()
      WHERE id_notificacion = ? AND id_usuario = ?
    `, [Number(idNotificacion), Number(idUsuario)]);
    return result.affectedRows;
  },

  /**
   * Marca todas las notificaciones pendientes del usuario como leídas.
   * @returns {number} Cantidad de notificaciones actualizadas
   */
  async marcarTodasLeidas(idUsuario) {
    const [result] = await db.query(`
      UPDATE notificaciones
      SET leida = 1, fecha_lectura = NOW()
      WHERE id_usuario = ? AND leida = 0
    `, [Number(idUsuario)]);
    return result.affectedRows;
  },

  /**
   * Cuenta las notificaciones no leídas y activas de un usuario.
   */
  async countNoLeidas(idUsuario) {
    const [[row]] = await db.query(`
      SELECT COUNT(*) AS total
      FROM notificaciones
      WHERE id_usuario = ? AND leida = 0 AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
    `, [Number(idUsuario)]);
    return row ? Number(row.total) : 0;
  },

  /**
   * Registra una nueva notificación en la base de datos.
   * Soporta inyección de connection para operaciones transaccionales.
   * Mantiene el orden de los primeros 5 parámetros para compatibilidad histórica.
   */
  async crear({
    id_usuario,
    idUsuario,
    tipo = 'CLAIM_STATUS_CHANGED',
    titulo = 'Notificación',
    mensaje,
    id_reclamo = null,
    idReclamo = null,
    id_actor = null,
    idActor = null,
    id_institucion = null,
    idInstitucion = null,
    group_key = null,
    groupKey = null,
    status = NOTIFICATION_STATUS.ACTIVE,
    is_stale = 0,
    stale_reason = null,
    rollup_json = null,
    rollup = null,
    metadata_json = null,
    metadata = null,
  }, connection = db) {
    const uid = id_usuario !== undefined ? id_usuario : idUsuario;
    const cid = id_reclamo !== undefined ? id_reclamo : idReclamo;
    const actor = id_actor !== undefined ? id_actor : idActor;
    const inst = id_institucion !== undefined ? id_institucion : idInstitucion;
    const gKey = group_key !== undefined ? group_key : groupKey;
    const rollupPayload = rollup_json !== undefined ? rollup_json : rollup;
    const metadataPayload = metadata_json !== undefined ? metadata_json : metadata;

    if (!uid) {
      throw new Error('id_usuario es obligatorio para crear una notificación');
    }
    if (!mensaje || !mensaje.trim()) {
      throw new Error('mensaje es obligatorio para crear una notificación');
    }

    const [result] = await connection.query(`
      INSERT INTO notificaciones (
        id_usuario, tipo, titulo, mensaje, id_reclamo,
        id_actor, id_institucion, group_key, status, is_stale, stale_reason,
        rollup_json, metadata_json, leida, fecha_creacion, fecha_modificacion
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NOW(), NOW())
    `, [
      Number(uid),
      tipo,
      titulo,
      mensaje.trim(),
      cid ? Number(cid) : null,
      actor ? Number(actor) : null,
      inst ? Number(inst) : null,
      gKey || null,
      status || NOTIFICATION_STATUS.ACTIVE,
      is_stale ? 1 : 0,
      stale_reason || null,
      serializeJsonField(rollupPayload),
      serializeJsonField(metadataPayload),
    ]);

    return result?.insertId || 1;
  },
};

module.exports = NotificationModel;
