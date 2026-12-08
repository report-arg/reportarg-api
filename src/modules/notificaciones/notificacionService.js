const NotificationModel = require('./notificacionModel');
const {
  NOTIFICATION_TYPES,
  NOTIFICATION_STATUS,
} = require('./notificaciones.constants');
const {
  getNotificationConfig,
  resolveNotificationTargetPath,
} = require('./notificaciones.registry');
const sseManager = require('./sseManager');

const MAX_ROLLUP_ACTORS = 5;

function mergeRollupActors(existingActors = [], actor = null) {
  const list = Array.isArray(existingActors) ? [...existingActors] : [];
  if (!actor || (!actor.id && !actor.name)) {
    return list.slice(0, MAX_ROLLUP_ACTORS);
  }
  const normalized = {
    id: actor.id ? Number(actor.id) : null,
    name: actor.name ? String(actor.name).trim() : null,
  };
  const alreadyExists = list.some(
    (a) => (normalized.id && Number(a.id) === normalized.id) || (normalized.name && a.name === normalized.name)
  );
  if (!alreadyExists) {
    list.unshift(normalized);
  }
  return list.slice(0, MAX_ROLLUP_ACTORS);
}

function buildSsePayload({
  id,
  idUsuario,
  actorId,
  tipo,
  titulo,
  mensaje,
  idReclamo,
  idInstitucion,
  groupKey,
  status = NOTIFICATION_STATUS.ACTIVE,
  isStale = false,
  leida = false,
  rollup = null,
  metadata = null,
  fechaCreacion = null,
  fechaModificacion = null,
}) {
  const nowIso = new Date().toISOString();
  const notif = {
    id,
    id_notificacion: id,
    id_usuario: Number(idUsuario),
    id_actor: actorId ? Number(actorId) : null,
    tipo,
    titulo,
    mensaje,
    sub: mensaje,
    id_reclamo: idReclamo ? Number(idReclamo) : null,
    id_institucion: idInstitucion ? Number(idInstitucion) : null,
    group_key: groupKey || null,
    status,
    is_stale: Boolean(isStale),
    recursoDisponible: status === NOTIFICATION_STATUS.ACTIVE && !isStale,
    leida: Boolean(leida),
    rollup,
    metadata,
    fecha_creacion: fechaCreacion || nowIso,
    fecha: fechaModificacion || fechaCreacion || nowIso,
    fecha_modificacion: fechaModificacion || nowIso,
    tiempo: 'Hace instantes',
    targetPath: resolveNotificationTargetPath({
      tipo,
      id_reclamo: idReclamo,
      id_institucion: idInstitucion,
      metadata,
    }),
  };
  return notif;
}

/**
 * Servicio centralizado para generación, rollup y despacho SSE de notificaciones internas.
 */
const NotificationService = {
  /**
   * Emite eventos SSE al destinatario de forma segura (sin fallar si no hay clientes conectados).
   */
  async emitirEventosTiempoReal(idUsuario, eventName, payload) {
    try {
      sseManager.emitToUser(idUsuario, eventName, payload);
      const noLeidas = await NotificationModel.countNoLeidas(idUsuario);
      sseManager.emitUnreadCount(idUsuario, noLeidas);
    } catch {
      // No bloquear la operación principal si SSE falla o no hay BD activa en mocks
    }
  },

  /**
   * Crea una notificación aplicando la regla de exclusión de auto-notificación.
   * Si actorId coincide con idUsuarioDestino, la notificación no se genera.
   */
  async crear({
    idUsuarioDestino,
    actorId = null,
    tipo = NOTIFICATION_TYPES.GENERAL,
    titulo,
    mensaje,
    idReclamo = null,
    idInstitucion = null,
    groupKey = null,
    rollup = null,
    metadata = null,
  }, connection = null) {
    if (actorId !== null && actorId !== undefined && Number(actorId) === Number(idUsuarioDestino)) {
      return null;
    }

    if (!idUsuarioDestino) {
      return null;
    }

    const nowIso = new Date().toISOString();
    const enrichedMetadata = {
      firstCreatedAt: nowIso,
      ...(metadata || {}),
    };

    try {
      const idNotificacion = await NotificationModel.crear({
        id_usuario: idUsuarioDestino,
        id_actor: actorId,
        tipo,
        titulo,
        mensaje,
        id_reclamo: idReclamo,
        id_institucion: idInstitucion,
        group_key: groupKey,
        rollup_json: rollup,
        metadata_json: enrichedMetadata,
      }, connection || undefined);

      if (!connection && idNotificacion) {
        const ssePayload = buildSsePayload({
          id: idNotificacion,
          idUsuario: idUsuarioDestino,
          actorId,
          tipo,
          titulo,
          mensaje,
          idReclamo,
          idInstitucion,
          groupKey,
          rollup,
          metadata: enrichedMetadata,
          fechaCreacion: nowIso,
          fechaModificacion: nowIso,
        });
        await this.emitirEventosTiempoReal(idUsuarioDestino, 'notification', ssePayload);
      }

      return idNotificacion;
    } catch (err) {
      if (connection) {
        throw err;
      }
      console.warn('Advertencia en NotificationService al registrar notificación:', err.message);
      return null;
    }
  },

  /**
   * Crea una notificación o acumula (rollup) in-place sobre una activa no leída
   * con el mismo (id_usuario, group_key) dentro de la ventana configurada (48h).
   */
  async crearOAgrupar({
    idUsuarioDestino,
    actorId = null,
    actorName = null,
    tipo,
    titulo,
    mensaje,
    idReclamo = null,
    idInstitucion = null,
    groupKey,
    entityName = null,
    entityType = null,
    metadata = null,
  }, connection = null) {
    if (actorId !== null && actorId !== undefined && Number(actorId) === Number(idUsuarioDestino)) {
      return null;
    }
    if (!idUsuarioDestino) {
      return null;
    }

    const config = getNotificationConfig(tipo);
    const rollupCfg = config.rollup || { enabled: false, windowHours: 0 };

    if (!rollupCfg.enabled || !groupKey) {
      return this.crear({
        idUsuarioDestino,
        actorId,
        tipo,
        titulo: titulo || config.tituloDefault,
        mensaje,
        idReclamo,
        idInstitucion,
        groupKey,
        metadata,
      }, connection);
    }

    try {
      const dbClient = connection || require('../../config/db');
      const existing = await NotificationModel.findActiveUnreadByGroupKey(
        idUsuarioDestino,
        groupKey,
        rollupCfg.windowHours || 48,
        dbClient
      );

      if (!existing) {
        const initialActors = actorId || actorName ? [{ id: actorId || null, name: actorName || null }] : [];
        const initialRollup = {
          count: 1,
          actors: initialActors,
          entityName: entityName || null,
          entityType: entityType || config.entityType,
        };
        const formattedMsg = mensaje || (config.rollup?.formatMessage
          ? config.rollup.formatMessage({ count: 1, actors: initialActors, entityName, metadata })
          : config.tituloDefault);

        return await this.crear({
          idUsuarioDestino,
          actorId,
          tipo,
          titulo: titulo || config.tituloDefault,
          mensaje: formattedMsg,
          idReclamo,
          idInstitucion,
          groupKey,
          rollup: initialRollup,
          metadata,
        }, connection);
      }

      const prevRollup = existing.rollup || { count: 1, actors: [] };
      const nextCount = (Number(prevRollup.count) || 1) + 1;
      const nextActors = mergeRollupActors(
        prevRollup.actors,
        actorId || actorName ? { id: actorId, name: actorName } : null
      );
      const resolvedEntityName = entityName || prevRollup.entityName || null;
      const nextRollup = {
        count: nextCount,
        actors: nextActors,
        entityName: resolvedEntityName,
        entityType: entityType || prevRollup.entityType || config.entityType,
      };

      const nowIso = new Date().toISOString();
      const prevMeta = existing.metadata || {};
      const nextMetadata = {
        ...prevMeta,
        ...(metadata || {}),
        firstCreatedAt: prevMeta.firstCreatedAt || existing.fecha_creacion || nowIso,
        lastRollupAt: nowIso,
      };

      const nextTitulo = titulo || existing.titulo || config.tituloDefault;
      const nextMensaje = config.rollup?.formatMessage
        ? config.rollup.formatMessage({
            count: nextCount,
            actors: nextActors,
            entityName: resolvedEntityName,
            metadata: nextMetadata,
          })
        : (mensaje || existing.mensaje);

      await NotificationModel.updateRollup(
        existing.id_notificacion || existing.id,
        {
          titulo: nextTitulo,
          mensaje: nextMensaje,
          idActor: actorId,
          rollup: nextRollup,
          metadata: nextMetadata,
        },
        dbClient
      );

      if (!connection) {
        const ssePayload = buildSsePayload({
          id: existing.id_notificacion || existing.id,
          idUsuario: idUsuarioDestino,
          actorId,
          tipo,
          titulo: nextTitulo,
          mensaje: nextMensaje,
          idReclamo: idReclamo ?? existing.id_reclamo,
          idInstitucion: idInstitucion ?? existing.id_institucion,
          groupKey,
          rollup: nextRollup,
          metadata: nextMetadata,
          fechaCreacion: nextMetadata.firstCreatedAt,
          fechaModificacion: nowIso,
        });
        await this.emitirEventosTiempoReal(idUsuarioDestino, 'notification_updated', ssePayload);
      }

      return existing.id_notificacion || existing.id;
    } catch (err) {
      if (connection) throw err;
      console.warn('Advertencia en NotificationService.crearOAgrupar:', err.message);
      return null;
    }
  },

  /**
   * Notifica al autor del reclamo sobre un avance o cambio de estado.
   */
  async notificarCambioEstado({ idReclamo, idUsuarioAutor, tituloReclamo, estadoAnterior, estadoNuevo, actorId }, connection = null) {
    return this.crear({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_STATUS_CHANGED,
      titulo: 'Cambio de estado en tu reclamo',
      mensaje: `Tu reclamo "${tituloReclamo || 'Reclamo'}" pasó a estado "${estadoNuevo}".`,
      idReclamo,
      metadata: { estadoAnterior, estadoNuevo },
    }, connection);
  },

  /**
   * Notifica al autor cuando el reclamo es resuelto por la institución responsable.
   */
  async notificarResolucion({ idReclamo, idUsuarioAutor, tituloReclamo, mensajeResolucion, actorId }, connection = null) {
    const detalleResolucion = mensajeResolucion ? ` Mensaje institucional: "${mensajeResolucion}"` : '';
    return this.crear({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_RESOLVED,
      titulo: 'Tu reclamo fue resuelto',
      mensaje: `Tu reclamo "${tituloReclamo || 'Reclamo'}" fue marcado como resuelto por la institución.${detalleResolucion}`,
      idReclamo,
    }, connection);
  },

  /**
   * Notifica al autor cuando el reclamo es cancelado por institución o administración.
   */
  async notificarCancelacion({ idReclamo, idUsuarioAutor, tituloReclamo, motivo, actorId, canceladoPorTipo = 'institucion' }, connection = null) {
    const origen = canceladoPorTipo === 'institucion' ? 'la institución responsable' : 'la administración';
    const detalleMotivo = motivo ? ` Motivo: ${motivo}` : '';
    return this.crear({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_CANCELLED,
      titulo: 'Tu reclamo fue cancelado',
      mensaje: `Tu reclamo "${tituloReclamo || 'Reclamo'}" fue cancelado por ${origen}.${detalleMotivo}`,
      idReclamo,
      metadata: motivo ? { motivo } : null,
    }, connection);
  },

  /**
   * Notifica al autor cuando la institución agrega una actualización en la bitácora (con rollup).
   */
  async notificarActualizacion({ idReclamo, idUsuarioAutor, tituloReclamo, texto, actorId }, connection = null) {
    const resumen = texto && texto.length > 80 ? `${texto.slice(0, 77)}...` : (texto || '');
    return this.crearOAgrupar({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_UPDATE,
      titulo: 'Actualización institucional en tu reclamo',
      mensaje: `La institución responsable agregó una novedad: "${resumen}"`,
      idReclamo,
      groupKey: idReclamo ? `claim_update:${idReclamo}` : null,
      entityName: tituloReclamo || 'Reclamo',
      entityType: 'reclamo',
    }, connection);
  },

  /**
   * Notifica a la institución asignada cuando el ciudadano autor agrega novedades en estado pendiente.
   */
  async notificarActualizacionCiudadano({ idReclamo, idUsuarioDestino, tituloReclamo, texto, actorId }, connection = null) {
    const resumen = texto && texto.length > 80 ? `${texto.slice(0, 77)}...` : (texto || '');
    return this.crearOAgrupar({
      idUsuarioDestino,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_UPDATE,
      titulo: 'Nueva actualización del ciudadano',
      mensaje: `El autor del reclamo "${tituloReclamo || 'Reclamo'}" agregó novedades: "${resumen}"`,
      idReclamo,
      groupKey: idReclamo ? `claim_update:${idReclamo}` : null,
      entityName: tituloReclamo || 'Reclamo',
      entityType: 'reclamo',
    }, connection);
  },

  /**
   * Notifica al autor cuando la administración reasigna la institución responsable.
   */
  async notificarReasignacion({ idReclamo, idUsuarioAutor, tituloReclamo, nombreInstitucionDestino, actorId }, connection = null) {
    const instTexto = nombreInstitucionDestino ? ` a ${nombreInstitucionDestino}` : '';
    return this.crear({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_REASSIGNED,
      titulo: 'Organismo responsable reasignado',
      mensaje: `Tu reclamo "${tituloReclamo || 'Reclamo'}" fue reasignado${instTexto}.`,
      idReclamo,
    }, connection);
  },

  /**
   * Notifica cuando un reclamo es reabierto.
   */
  async notificarReapertura({ idReclamo, idUsuarioDestino, tituloReclamo, actorId, estadoNuevo = 'En revisión' }, connection = null) {
    const detalleEstado = estadoNuevo === 'Pendiente' ? 'volvió a estado Pendiente.' : 'volvió a revisión.';
    return this.crear({
      idUsuarioDestino,
      actorId,
      tipo: NOTIFICATION_TYPES.CLAIM_REOPENED,
      titulo: 'Reclamo reabierto',
      mensaje: `El reclamo "${tituloReclamo || 'Reclamo'}" fue reabierto y ${detalleEstado}`,
      idReclamo,
    }, connection);
  },

  /**
   * Notifica a la institución responsable cuando se le asigna un reclamo nuevo o reasignado.
   */
  async notificarAsignacionInstitucional({ idReclamo, idInstitucion, idUsuarioInstitucion = null, tituloReclamo, actorId = null, motivo = null }, connection = null) {
    if (!idInstitucion && !idUsuarioInstitucion) return null;
    try {
      let idUsuarioDestino = idUsuarioInstitucion;
      if (!idUsuarioDestino) {
        const dbClient = connection || require('../../config/db');
        const [[institucion]] = await dbClient.query(
          'SELECT id_usuario, nombre FROM instituciones WHERE id_institucion = ?',
          [idInstitucion]
        );
        if (!institucion || !institucion.id_usuario) return null;
        idUsuarioDestino = institucion.id_usuario;
      }

      const detalleMotivo = motivo ? ` Motivo: ${motivo}` : '';
      return await this.crear({
        idUsuarioDestino,
        actorId,
        tipo: NOTIFICATION_TYPES.CLAIM_ASSIGNED,
        titulo: 'Nuevo reclamo asignado',
        mensaje: `Se ha asignado el reclamo "${tituloReclamo || 'Reclamo'}" a tu institución para su gestión.${detalleMotivo}`,
        idReclamo,
        idInstitucion,
      }, connection);
    } catch (err) {
      if (connection) throw err;
      console.warn('Advertencia en NotificationService al notificar asignación institucional:', err.message);
      return null;
    }
  },

  /**
   * Notifica al autor del reclamo cuando un vecino indica "A mí también me pasa" (con rollup).
   */
  async notificarApoyoComunitario({ idReclamo, idUsuarioAutor, tituloReclamo, actorId, actorName = null }, connection = null) {
    return this.crearOAgrupar({
      idUsuarioDestino: idUsuarioAutor,
      actorId,
      actorName,
      tipo: NOTIFICATION_TYPES.CLAIM_SUPPORT,
      titulo: 'Nuevo apoyo a tu reclamo',
      mensaje: `Un vecino indicó que también le pasa en tu reclamo "${tituloReclamo || 'Reclamo'}".`,
      idReclamo,
      groupKey: idReclamo ? `claim_support:${idReclamo}` : null,
      entityName: tituloReclamo || 'Reclamo',
      entityType: 'reclamo',
    }, connection);
  },

  /**
   * Notifica a los administradores activos cuando una institución se registra o reenvía su solicitud.
   */
  async notificarInstitucionRegistrada({ idInstitucion = null, nombreInstitucion, ciudadNombre = null, actorId = null }, connection = null) {
    try {
      const dbClient = connection || require('../../config/db');
      const [admins] = await dbClient.query(
        "SELECT id_usuario FROM usuarios WHERE tipo_usuario = 'admin' AND activo = 1"
      );
      if (!Array.isArray(admins) || admins.length === 0) return [];

      const ciudadTxt = ciudadNombre ? ` (${ciudadNombre})` : '';
      const ids = [];
      for (const admin of admins) {
        const resId = await this.crearOAgrupar({
          idUsuarioDestino: admin.id_usuario,
          actorId,
          actorName: nombreInstitucion || 'Institución',
          tipo: NOTIFICATION_TYPES.INSTITUTION_REGISTERED,
          titulo: 'Nueva solicitud institucional pendiente',
          mensaje: `La institución "${nombreInstitucion || 'Nueva institución'}"${ciudadTxt} solicitó verificación para operar en la plataforma.`,
          idInstitucion,
          groupKey: 'institution_registered',
          entityName: nombreInstitucion || 'Nueva institución',
          entityType: 'institucion',
          metadata: { nombreInstitucion, ciudadNombre },
        }, connection);
        if (resId) ids.push(resId);
      }
      return ids;
    } catch (err) {
      if (connection) throw err;
      console.warn('Advertencia en NotificationService al notificar registro institucional:', err.message);
      return [];
    }
  },

  /**
   * Notifica a la institución cuando un administrador aprueba/verifica su cuenta.
   */
  async notificarInstitucionVerificada({ idInstitucion = null, idUsuarioInstitucion = null, nombreInstitucion, actorId = null }, connection = null) {
    if (!idInstitucion && !idUsuarioInstitucion) return null;
    try {
      let idUsuarioDestino = idUsuarioInstitucion;
      if (!idUsuarioDestino) {
        const dbClient = connection || require('../../config/db');
        const [[inst]] = await dbClient.query(
          'SELECT id_usuario, nombre FROM instituciones WHERE id_institucion = ?',
          [idInstitucion]
        );
        if (!inst || !inst.id_usuario) return null;
        idUsuarioDestino = inst.id_usuario;
      }

      return await this.crear({
        idUsuarioDestino,
        actorId,
        tipo: NOTIFICATION_TYPES.INSTITUTION_VERIFIED,
        titulo: 'Tu institución fue verificada',
        mensaje: `¡Felicitaciones! La institución "${nombreInstitucion || 'tu institución'}" fue aprobada y ya podés gestionar reclamos y comunicados.`,
        idInstitucion,
        metadata: { nombreInstitucion },
      }, connection);
    } catch (err) {
      if (connection) throw err;
      console.warn('Advertencia en NotificationService al notificar verificación institucional:', err.message);
      return null;
    }
  },

  /**
   * Notifica a la institución cuando un administrador rechaza su solicitud, incluyendo el motivo.
   */
  async notificarInstitucionRechazada({ idInstitucion = null, idUsuarioInstitucion = null, nombreInstitucion, motivo, actorId = null }, connection = null) {
    if (!idInstitucion && !idUsuarioInstitucion) return null;
    try {
      let idUsuarioDestino = idUsuarioInstitucion;
      if (!idUsuarioDestino) {
        const dbClient = connection || require('../../config/db');
        const [[inst]] = await dbClient.query(
          'SELECT id_usuario, nombre FROM instituciones WHERE id_institucion = ?',
          [idInstitucion]
        );
        if (!inst || !inst.id_usuario) return null;
        idUsuarioDestino = inst.id_usuario;
      }

      const motivoLimpio = motivo ? String(motivo).trim() : '';
      const detalleMotivo = motivoLimpio ? ` Motivo: ${motivoLimpio}` : '';

      return await this.crear({
        idUsuarioDestino,
        actorId,
        tipo: NOTIFICATION_TYPES.INSTITUTION_REJECTED,
        titulo: 'Solicitud institucional rechazada',
        mensaje: `Tu solicitud para "${nombreInstitucion || 'la institución'}" fue rechazada.${detalleMotivo}`,
        idInstitucion,
        metadata: {
          nombreInstitucion,
          motivo: motivoLimpio || null,
          motivoRechazo: motivoLimpio || null,
        },
      }, connection);
    } catch (err) {
      if (connection) throw err;
      console.warn('Advertencia en NotificationService al notificar rechazo institucional:', err.message);
      return null;
    }
  },
};

module.exports = NotificationService;
