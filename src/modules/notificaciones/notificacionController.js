const NotificationModel = require('./notificacionModel');
const { resolveNotificationTargetPath } = require('./notificaciones.registry');
const sseManager = require('./sseManager');

const notificationController = {
  /**
   * Abre un stream Server-Sent Events (SSE) para el usuario autenticado.
   */
  async stream(req, res, next) {
    try {
      const idUsuario = req.user?.id;
      if (!idUsuario) {
        return res.status(401).json({ ok: false, mensaje: 'Usuario no autenticado' });
      }

      sseManager.addClient(idUsuario, res);

      // Enviar conteo inicial inmediatamente tras conectar
      NotificationModel.countNoLeidas(idUsuario)
        .then((count) => sseManager.emitUnreadCount(idUsuario, count))
        .catch(() => {});
    } catch (err) {
      next(err);
    }
  },

  /**
   * Lista las notificaciones del usuario autenticado (derivado de req.user.id).
   */
  async listar(req, res, next) {
    try {
      const idUsuario = req.user?.id;
      if (!idUsuario) {
        return res.status(401).json({ ok: false, mensaje: 'Usuario no autenticado' });
      }

      const { limite = 20, filtro } = req.query;
      const soloNoLeidas = filtro === 'no_leidas';
      const soloLeidas = filtro === 'leidas';

      const notifs = await NotificationModel.getByUsuario(idUsuario, {
        limite: Number(limite) || 20,
        soloNoLeidas,
        soloLeidas,
      });

      const noLeidas = await NotificationModel.countNoLeidas(idUsuario);
      const role = req.user?.role || 'ciudadano';

      const data = notifs.map((n) => {
        const isRevoked = n.status === 'REVOKED' || Boolean(n.is_stale) || n.recursoDisponible === false;
        const fechaRef = isRevoked
          ? (n.metadata?.firstCreatedAt || n.fecha_creacion || n.fecha)
          : (n.metadata?.lastRollupAt || n.fecha_modificacion || n.fecha_creacion || n.fecha);

        return {
          id: n.id || n.id_notificacion,
          id_notificacion: n.id_notificacion || n.id,
          id_actor: n.id_actor || null,
          tipo: n.tipo || 'CLAIM_STATUS_CHANGED',
          titulo: n.titulo || 'Notificación',
          mensaje: n.mensaje,
          sub: n.mensaje || (n.reclamo_titulo ? `Reclamo: ${n.reclamo_titulo}` : ''),
          id_reclamo: n.id_reclamo || null,
          reclamo_titulo: n.reclamo_titulo || null,
          id_institucion: n.id_institucion || null,
          institucion_nombre: n.institucion_nombre || null,
          group_key: n.group_key || null,
          status: n.status || 'ACTIVE',
          is_stale: Boolean(n.is_stale),
          stale_reason: n.stale_reason || null,
          recursoDisponible: !isRevoked,
          rollup: n.rollup || null,
          metadata: n.metadata || null,
          targetPath: isRevoked ? null : resolveNotificationTargetPath(n, role),
          tiempo: tiempoRelativo(fechaRef),
          fecha: fechaRef,
          fecha_creacion: n.fecha_creacion || n.fecha,
          fecha_modificacion: n.fecha_modificacion || n.fecha_creacion || n.fecha,
          fecha_lectura: n.fecha_lectura || null,
          leida: Boolean(n.leida),
        };
      });

      res.json({
        ok: true,
        data,
        noLeidas,
        total: data.length,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Obtiene la cantidad de notificaciones no leídas del usuario autenticado.
   */
  async countNoLeidas(req, res, next) {
    try {
      const idUsuario = req.user?.id;
      if (!idUsuario) {
        return res.status(401).json({ ok: false, mensaje: 'Usuario no autenticado' });
      }

      const count = await NotificationModel.countNoLeidas(idUsuario);
      res.json({ ok: true, noLeidas: count });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Marca una notificación propia como leída.
   * Si no pertenece al usuario o no existe, retorna 404.
   */
  async marcarLeida(req, res, next) {
    try {
      const idUsuario = req.user?.id;
      if (!idUsuario) {
        return res.status(401).json({ ok: false, mensaje: 'Usuario no autenticado' });
      }

      const { id } = req.params;
      const affected = await NotificationModel.marcarLeida(id, idUsuario);

      if (affected === 0) {
        return res.status(404).json({
          ok: false,
          mensaje: 'Notificación no encontrada o no pertenece al usuario autenticado',
        });
      }

      NotificationModel.countNoLeidas(idUsuario)
        .then((count) => sseManager.emitUnreadCount(idUsuario, count))
        .catch(() => {});

      res.json({ ok: true, mensaje: 'Notificación marcada como leída' });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Marca todas las notificaciones pendientes del usuario autenticado como leídas.
   */
  async marcarTodasLeidas(req, res, next) {
    try {
      const idUsuario = req.user?.id;
      if (!idUsuario) {
        return res.status(401).json({ ok: false, mensaje: 'Usuario no autenticado' });
      }

      const affected = await NotificationModel.marcarTodasLeidas(idUsuario);
      sseManager.emitUnreadCount(idUsuario, 0);

      res.json({
        ok: true,
        mensaje: 'Todas las notificaciones fueron marcadas como leídas',
        actualizadas: affected,
      });
    } catch (err) {
      next(err);
    }
  },
};

function tiempoRelativo(fecha) {
  if (!fecha) return '';
  const diff = Date.now() - new Date(fecha).getTime();
  const min = Math.floor(diff / 60000);
  const hs = Math.floor(diff / 3600000);
  const dias = Math.floor(diff / 86400000);
  if (min < 1) return 'Hace instantes';
  if (min < 60) return `Hace ${min} min`;
  if (hs < 24) return `Hace ${hs}h`;
  return `Hace ${dias} día${dias > 1 ? 's' : ''}`;
}

module.exports = notificationController;
