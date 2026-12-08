const {
  NOTIFICATION_TYPES,
  NOTIFICATION_CATEGORIES,
  MISSING_RESOURCE_STRATEGY,
} = require('./notificaciones.constants');

/**
 * Resuelve la ruta del reclamo según el rol del destinatario.
 */
function buildClaimPath({ role, id_reclamo }) {
  if (!id_reclamo) return null;
  if (role === 'institucion') return `/institucion/reclamos/${id_reclamo}`;
  if (role === 'admin') return `/admin/reclamos/${id_reclamo}`;
  return `/ciudadano/reclamos/${id_reclamo}`;
}

/**
 * Formatea un mensaje de rollup según la cardinalidad (N=1, 2, >=3).
 */
function formatActorsSummary(actors = [], totalCount = 1, fallbackSingular = 'Un usuario') {
  const names = (Array.isArray(actors) ? actors : [])
    .map((a) => a?.name)
    .filter(Boolean);

  if (totalCount <= 1) {
    return names[0] || fallbackSingular;
  }
  if (totalCount === 2) {
    if (names.length >= 2) return `${names[0]} y ${names[1]}`;
    if (names.length === 1) return `${names[0]} y otra persona`;
    return '2 personas';
  }
  const others = totalCount - 1;
  if (names.length >= 1) {
    return `${names[0]} y ${others} más`;
  }
  return `${totalCount} personas`;
}

/**
 * Registro centralizado y declarativo de tipos de notificación.
 * Agregar nuevos tipos aquí evita dispersar condicionales en controladores, servicios y UI.
 */
const NOTIFICATION_REGISTRY = Object.freeze({
  [NOTIFICATION_TYPES.CLAIM_STATUS_CHANGED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Cambio de estado en tu reclamo',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_RESOLVED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Tu reclamo fue resuelto',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_CANCELLED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Tu reclamo fue cancelado',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_UPDATE]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Actualización en tu reclamo',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: {
      enabled: true,
      windowHours: 48,
      formatMessage: ({ count, entityName }) => {
        const ref = entityName ? `"${entityName}"` : 'el reclamo';
        if (count <= 1) return `Se agregó una novedad en ${ref}.`;
        return `Hay ${count} novedades recientes en ${ref}.`;
      },
    },
  },
  [NOTIFICATION_TYPES.CLAIM_REASSIGNED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Organismo responsable reasignado',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_ASSIGNED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Nuevo reclamo asignado',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_REOPENED]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Reclamo reabierto',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.CLAIM_SUPPORT]: {
    categoria: NOTIFICATION_CATEGORIES.CLAIMS,
    tituloDefault: 'Nuevo apoyo a tu reclamo',
    entityType: 'reclamo',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: buildClaimPath,
    rollup: {
      enabled: true,
      windowHours: 48,
      formatMessage: ({ count, actors, entityName }) => {
        const ref = entityName ? `"${entityName}"` : 'tu reclamo';
        if (count <= 1) {
          const who = actors?.[0]?.name || 'Un vecino';
          return `${who} indicó que también le pasa en ${ref}.`;
        }
        const summary = formatActorsSummary(actors, count, 'Un vecino');
        return `${summary} indicaron que también les pasa en ${ref}.`;
      },
    },
  },
  [NOTIFICATION_TYPES.INSTITUTION_REGISTERED]: {
    categoria: NOTIFICATION_CATEGORIES.INSTITUTIONS,
    tituloDefault: 'Nueva solicitud institucional pendiente',
    entityType: 'institucion',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: ({ role, id_institucion }) => {
      if (role === 'admin') {
        return id_institucion ? `/admin/solicitudes?institucion=${id_institucion}` : '/admin/solicitudes';
      }
      return '/institucion';
    },
    rollup: {
      enabled: true,
      windowHours: 48,
      formatMessage: ({ count, entityName }) => {
        if (count <= 1) {
          return `La institución "${entityName || 'Nueva institución'}" solicitó verificación para operar en la plataforma.`;
        }
        return `Hay ${count} solicitudes institucionales pendientes de verificación.`;
      },
    },
  },
  [NOTIFICATION_TYPES.INSTITUTION_VERIFIED]: {
    categoria: NOTIFICATION_CATEGORIES.INSTITUTIONS,
    tituloDefault: 'Tu institución fue verificada',
    entityType: 'institucion',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: ({ role }) => (role === 'admin' ? '/admin/institutions' : '/institucion'),
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.INSTITUTION_REJECTED]: {
    categoria: NOTIFICATION_CATEGORIES.INSTITUTIONS,
    tituloDefault: 'Solicitud institucional rechazada',
    entityType: 'institucion',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.MARK_STALE,
    buildTargetPath: ({ role }) => (role === 'admin' ? '/admin/solicitudes' : '/institucion'),
    rollup: { enabled: false, windowHours: 0 },
  },
  [NOTIFICATION_TYPES.GENERAL]: {
    categoria: NOTIFICATION_CATEGORIES.GENERAL,
    tituloDefault: 'Notificación',
    entityType: 'general',
    missingResourceStrategy: MISSING_RESOURCE_STRATEGY.DELETE,
    buildTargetPath: ({ metadata }) => metadata?.targetPath || null,
    rollup: { enabled: false, windowHours: 0 },
  },
});

/**
 * Devuelve la configuración declarativa para un tipo de notificación.
 */
function getNotificationConfig(tipo) {
  return NOTIFICATION_REGISTRY[tipo] || NOTIFICATION_REGISTRY[NOTIFICATION_TYPES.GENERAL];
}

/**
 * Resuelve la ruta destino aplicando metadata.targetPath como override si existe.
 */
function resolveNotificationTargetPath(notif, role) {
  if (!notif) return null;
  if (notif.metadata?.targetPath) {
    return notif.metadata.targetPath;
  }
  const config = getNotificationConfig(notif.tipo);
  return config.buildTargetPath({
    role,
    id_reclamo: notif.id_reclamo || null,
    id_institucion: notif.id_institucion || null,
    metadata: notif.metadata || null,
  });
}

module.exports = {
  NOTIFICATION_REGISTRY,
  getNotificationConfig,
  resolveNotificationTargetPath,
  formatActorsSummary,
};
