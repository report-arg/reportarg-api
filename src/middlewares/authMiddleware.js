const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { ROLES, normalizeRole, getCanonicalRole } = require('../constants/roles');

const getUserFromToken = async (req) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return null;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id) return null;

    const [rows] = await db.query(
      `SELECT u.id_usuario, u.email, u.activo, u.tipo_usuario, u.id_ciudad, c.activa AS ciudad_activa,
              i.id_institucion, i.verificada AS institucion_verificada,
              i.status AS institucion_status, i.fecha_rechazo,
              i.es_principal AS institucion_es_principal,
              i.puede_gestionar_reclamos,
              i.puede_publicar_comunicados
       FROM usuarios u
       LEFT JOIN ciudades c ON c.id_ciudad = u.id_ciudad
       LEFT JOIN instituciones i ON i.id_usuario = u.id_usuario
       WHERE u.id_usuario = ?`,
      [decoded.id]
    );
    const userDb = rows && rows[0];

    // Si el usuario no existe en BD o fue inhabilitado (activo = 0), denegar acceso inmediatamente
    if (!userDb || !userDb.activo) return null;

    // Regla ADMIN-01: si la institución fue rechazada y superó la ventana de gracia de 7 días, desactivar cuenta
    if (
      userDb.id_institucion &&
      userDb.institucion_status === 'rejected' &&
      userDb.fecha_rechazo
    ) {
      const elapsedMs = Date.now() - new Date(userDb.fecha_rechazo).getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      if (Number.isFinite(elapsedMs) && elapsedMs > sevenDaysMs) {
        await db.query('UPDATE usuarios SET activo = 0 WHERE id_usuario = ?', [userDb.id_usuario]);
        return null;
      }
    }

    // El rol autorizado DEBE provenir del usuario actual en base de datos y no del token JWT
    let normalizedDbRole = getCanonicalRole(userDb.tipo_usuario);

    // Regla estricta: No utilizar el rol del token como fallback cuando el rol de base de datos sea inexistente o inválido
    if (!normalizedDbRole) {
      return null;
    }

    // Si la cuenta está vinculada a una entidad institucional (y no es admin), su identidad es institucional
    // aunque el registro inicial tuviera un alias legacy ('usuario'), evitando que opere como ciudadano
    if (userDb.id_institucion && normalizedDbRole !== ROLES.ADMIN) {
      normalizedDbRole = ROLES.INSTITUCION;
    }

    // Determinamos si la institución está formalmente verificada sin alterar el rol ni la identidad de la cuenta
    const isInstitucionVerificada = Boolean(userDb.id_institucion) &&
      userDb.institucion_verificada !== undefined &&
      userDb.institucion_verificada !== null
      ? Number(userDb.institucion_verificada) === 1
      : false;

    // Si la ciudad asociada fue desactivada en BD (ciudad_activa = 0), la residencia no está operativa
    const isCiudadInactiva =
      userDb.ciudad_activa !== undefined &&
      userDb.ciudad_activa !== null &&
      Number(userDb.ciudad_activa) === 0;

    const puedeGestionarReclamos =
      userDb.puede_gestionar_reclamos !== undefined && userDb.puede_gestionar_reclamos !== null
        ? Number(userDb.puede_gestionar_reclamos) === 1
        : true;

    const puedePublicarComunicados =
      userDb.puede_publicar_comunicados !== undefined && userDb.puede_publicar_comunicados !== null
        ? Number(userDb.puede_publicar_comunicados) === 1
        : true;

    return {
      id: userDb.id_usuario,
      email: userDb.email,
      role: normalizedDbRole, // Conserva la identidad real en BD ('admin', 'institucion', 'ciudadano')
      id_ciudad: isCiudadInactiva ? null : (userDb.id_ciudad || null),
      id_ciudad_declarada: userDb.id_ciudad || null,
      ciudad_activa: userDb.id_ciudad ? !isCiudadInactiva : false,
      id_institucion: userDb.id_institucion || null,
      institucion_verificada: isInstitucionVerificada,
      institucion_status: userDb.institucion_status || null,
      fecha_rechazo: userDb.fecha_rechazo || null,
      es_principal: Number(userDb.institucion_es_principal) === 1,
      puede_gestionar_reclamos: puedeGestionarReclamos,
      puede_publicar_comunicados: puedePublicarComunicados,
    };
  } catch (error) {
    return null;
  }
};

const verifyToken = async (req, res, next) => {
  const user = await getUserFromToken(req);

  if (!user) {
    return res.status(401).json({ error: 'Acceso denegado. Token no proporcionado o inválido.' });
  }

  req.user = user;
  next();
};

const optionalToken = async (req, res, next) => {
  const user = await getUserFromToken(req);
  req.user = user;
  next();
};

const requireRole = (...allowedRoles) => {
  const allowed = allowedRoles.map(normalizeRole);

  return (req, res, next) => {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'Acceso denegado. No se proporcionó un token.' });
    }

    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({
        error: 'No tenés permisos para realizar esta acción.',
        codigo: 'ROL_NO_AUTORIZADO',
        rolActual: req.user.role,
      });
    }

    // Regla transversal: ninguna institución no verificada o en ciudad inactiva puede ejecutar acciones protegidas
    if (req.user.role === ROLES.INSTITUCION && !req.user.institucion_verificada) {
      return res.status(403).json({
        error: 'Institución pendiente de verificación o inhabilitada. Las capacidades operativas institucionales requieren aprobación previa.',
        codigo: 'INSTITUCION_NO_VERIFICADA',
      });
    }

    if (req.user.role === ROLES.INSTITUCION && req.user.ciudad_activa === false) {
      return res.status(403).json({
        error: 'Tu ciudad operativa no se encuentra activa actualmente en ReportARG. Solicitá su activación antes de operar.',
        codigo: 'CIUDAD_INACTIVA',
      });
    }

    next();
  };
};

const requireAdmin = requireRole(ROLES.ADMIN);
const requireCiudadano = requireRole(ROLES.CIUDADANO);

/**
 * Middleware para capacidades institucionales operativas.
 * Requiere identidad institucional Y estado verificado (aprobado formalmente).
 * No permite que instituciones no verificadas o pendientes operen reclamos o comunicados.
 */
const requireInstitucion = (req, res, next) => {
  if (!req.user?.id) {
    return res.status(401).json({ error: 'Acceso denegado. No se proporcionó un token.' });
  }

  if (req.user.role !== ROLES.INSTITUCION) {
    return res.status(403).json({
      error: 'No tenés permisos para realizar esta acción.',
      codigo: 'ROL_NO_AUTORIZADO',
      rolActual: req.user.role,
    });
  }

  if (!req.user.institucion_verificada) {
    return res.status(403).json({
      error: 'Institución pendiente de verificación o inhabilitada. Las capacidades operativas institucionales requieren aprobación previa.',
      codigo: 'INSTITUCION_NO_VERIFICADA',
    });
  }

  if (req.user.ciudad_activa === false) {
    return res.status(403).json({
      error: 'Tu ciudad operativa no se encuentra activa actualmente en ReportARG. Solicitá su activación antes de operar.',
      codigo: 'CIUDAD_INACTIVA',
    });
  }

  next();
};

const requireOperacionReclamos = (req, res, next) => {
  if (req.user?.role === ROLES.INSTITUCION && req.user.puede_gestionar_reclamos === false) {
    return res.status(403).json({
      error: 'Tu institución no está habilitada para gestionar reclamos.',
      mensaje: 'Tu institución no está habilitada para gestionar reclamos.',
      codigo: 'OPERACION_NO_HABILITADA',
    });
  }
  next();
};

const requireOperacionComunicados = (req, res, next) => {
  if (req.user?.role === ROLES.INSTITUCION && req.user.puede_publicar_comunicados === false) {
    return res.status(403).json({
      error: 'Tu institución no está habilitada para publicar comunicados.',
      mensaje: 'Tu institución no está habilitada para publicar comunicados.',
      codigo: 'OPERACION_NO_HABILITADA',
    });
  }
  next();
};

module.exports = {
  getUserFromToken,
  verifyToken,
  optionalToken,
  requireRole,
  requireAdmin,
  requireCiudadano,
  requireInstitucion,
  requireOperacionReclamos,
  requireOperacionComunicados,
};


