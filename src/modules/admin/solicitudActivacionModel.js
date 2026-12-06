const db = require('../../config/db');
const AuditoriaModel = require('./auditoriaModel');

const SolicitudActivacionModel = {
  /**
   * Busca una ciudad en la tabla `ciudades` por nombre y provincia (activa o inactiva).
   */
  async getCiudadByNombreProvincia(nombreCiudad, provincia, connection = db) {
    if (!nombreCiudad || !provincia) return null;
    const [rows] = await connection.query(
      `SELECT id_ciudad, nombre, provincia, activa
       FROM ciudades
       WHERE LOWER(TRIM(nombre)) = LOWER(TRIM(?))
         AND LOWER(TRIM(provincia)) = LOWER(TRIM(?))
       LIMIT 1`,
      [String(nombreCiudad).trim(), String(provincia).trim()]
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return null;
    return {
      id_ciudad: row.id_ciudad,
      nombre: row.nombre,
      provincia: row.provincia,
      activa: Number(row.activa) === 1,
    };
  },

  /**
   * Determina en el servidor si la ciudad requiere 'activacion' (nunca operó)
   * o 'reactivacion' (ya operó antes o fue desactivada por un administrador).
   */
  async determinarTipoSolicitudCiudad(idCiudad, connection = db) {
    if (!idCiudad) return 'activacion';

    try {
      const [auditoriaRows] = await connection.query(
        `SELECT id_auditoria
         FROM admin_auditoria
         WHERE entidad_tipo = 'ciudad'
           AND entidad_id = ?
           AND accion IN ('ACTIVAR_CIUDAD', 'DESACTIVAR_CIUDAD')
         LIMIT 1`,
        [Number(idCiudad)]
      );
      if (Array.isArray(auditoriaRows) && auditoriaRows.length > 0) {
        return 'reactivacion';
      }

      const [reclamoRows] = await connection.query(
        `SELECT id_reclamo FROM reclamos WHERE id_ciudad = ? LIMIT 1`,
        [Number(idCiudad)]
      );
      if (Array.isArray(reclamoRows) && reclamoRows.length > 0) {
        return 'reactivacion';
      }
    } catch (_) {
      // Fallback seguro si alguna tabla auxiliar no está disponible
    }

    return 'activacion';
  },

  /**
   * Obtiene el historial de solicitudes de activación de un usuario (opcionalmente filtrado por localidad).
   */
  async getHistorialUsuario(idUsuario, { nombreCiudad = null, provincia = null, limite = 10 } = {}) {
    if (!idUsuario) return [];
    const params = [Number(idUsuario)];
    let where = 'WHERE s.id_usuario = ?';

    if (nombreCiudad && provincia) {
      where += ' AND LOWER(TRIM(s.nombre_ciudad)) = LOWER(TRIM(?)) AND LOWER(TRIM(s.provincia)) = LOWER(TRIM(?))';
      params.push(String(nombreCiudad).trim(), String(provincia).trim());
    }

    const limiteNum = Math.min(20, Math.max(1, Number(limite) || 10));
    params.push(limiteNum);

    const [rows] = await db.query(
      `SELECT
         s.id_solicitud AS id,
         s.id_solicitud,
         s.id_ciudad,
         s.nombre_ciudad,
         s.provincia,
         s.id_usuario,
         s.id_institucion,
         s.tipo_solicitante,
         s.tipo_solicitud,
         s.postula_principal,
         s.comentario,
         s.estado,
         s.motivo_rechazo,
         s.fecha_resolucion,
         s.fecha_creacion
       FROM solicitudes_activacion_ciudad s
       ${where}
       ORDER BY s.fecha_creacion DESC, s.id_solicitud DESC
       LIMIT ?`,
      params
    );

    return Array.isArray(rows) ? rows : [];
  },

  /**
   * Cuenta solicitudes pendientes comunitarias para una localidad determinada.
   */
  async contarPendientesLocalidad(nombreCiudad, provincia) {
    if (!nombreCiudad || !provincia) return 0;
    const [rows] = await db.query(
      `SELECT COUNT(*) AS total
       FROM solicitudes_activacion_ciudad
       WHERE estado = 'pendiente'
         AND LOWER(TRIM(nombre_ciudad)) = LOWER(TRIM(?))
         AND LOWER(TRIM(provincia)) = LOWER(TRIM(?))`,
      [String(nombreCiudad).trim(), String(provincia).trim()]
    );
    return Number(rows?.[0]?.total || 0);
  },

  /**
   * Crea una nueva solicitud de activación o reactivación de ciudad evitando duplicados pendientes
   * del mismo usuario y conservando intacto cualquier historial de rechazos anteriores.
   */
  async crear({
    idCiudad = null,
    nombreCiudad,
    provincia,
    idUsuario,
    idInstitucion = null,
    tipoSolicitante = 'ciudadano',
    tipoSolicitud = 'activacion',
    postulaPrincipal = false,
    comentario = null,
  }) {
    const nombreClean = String(nombreCiudad || '').trim();
    const provinciaClean = String(provincia || '').trim();
    const comentarioClean = comentario && String(comentario).trim() ? String(comentario).trim() : null;

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [existentes] = await connection.query(
        `SELECT id_solicitud, estado
         FROM solicitudes_activacion_ciudad
         WHERE id_usuario = ?
           AND LOWER(TRIM(nombre_ciudad)) = LOWER(TRIM(?))
           AND LOWER(TRIM(provincia)) = LOWER(TRIM(?))
           AND estado = 'pendiente'
         LIMIT 1
         FOR UPDATE`,
        [Number(idUsuario), nombreClean, provinciaClean]
      );

      if (Array.isArray(existentes) && existentes.length > 0) {
        const err = new Error(
          `Ya tenés una solicitud pendiente en revisión para ${nombreClean}, ${provinciaClean}.`
        );
        err.status = 409;
        err.codigo = 'SOLICITUD_YA_PENDIENTE';
        throw err;
      }

      const [result] = await connection.query(
        `INSERT INTO solicitudes_activacion_ciudad
          (id_ciudad, nombre_ciudad, provincia, id_usuario, id_institucion,
           tipo_solicitante, tipo_solicitud, postula_principal, comentario, estado)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`,
        [
          idCiudad ? Number(idCiudad) : null,
          nombreClean,
          provinciaClean,
          Number(idUsuario),
          idInstitucion ? Number(idInstitucion) : null,
          tipoSolicitante,
          tipoSolicitud,
          postulaPrincipal ? 1 : 0,
          comentarioClean,
        ]
      );

      const idSolicitud = result?.insertId || null;

      await AuditoriaModel.registrar(
        {
          idActor: Number(idUsuario),
          entidadTipo: 'solicitud_activacion_ciudad',
          entidadId: idSolicitud || 0,
          accion: 'CREAR_SOLICITUD_ACTIVACION_CIUDAD',
          datosNuevos: {
            id_solicitud: idSolicitud,
            id_ciudad: idCiudad ? Number(idCiudad) : null,
            nombre_ciudad: nombreClean,
            provincia: provinciaClean,
            tipo_solicitante: tipoSolicitante,
            tipo_solicitud: tipoSolicitud,
            postula_principal: Boolean(postulaPrincipal),
          },
        },
        connection
      );

      await connection.commit();

      return {
        id: idSolicitud,
        id_solicitud: idSolicitud,
        id_ciudad: idCiudad ? Number(idCiudad) : null,
        nombre_ciudad: nombreClean,
        provincia: provinciaClean,
        id_usuario: Number(idUsuario),
        id_institucion: idInstitucion ? Number(idInstitucion) : null,
        tipo_solicitante: tipoSolicitante,
        tipo_solicitud: tipoSolicitud,
        postula_principal: postulaPrincipal ? 1 : 0,
        comentario: comentarioClean,
        estado: 'pendiente',
        motivo_rechazo: null,
        fecha_resolucion: null,
        fecha_creacion: new Date().toISOString(),
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  /**
   * Lista solicitudes de activación de ciudades para el panel administrativo,
   * priorizando postulaciones a institución principal y solicitudes institucionales.
   */
  async listarAdmin({ estado = 'pendiente', busqueda = '', pagina = 1, limite = 20 } = {}) {
    let where = 'WHERE 1=1';
    const params = [];

    if (estado && estado !== 'todas') {
      where += ' AND s.estado = ?';
      params.push(String(estado).trim().toLowerCase());
    }

    if (busqueda && String(busqueda).trim()) {
      const term = `%${String(busqueda).trim()}%`;
      where += ` AND (
        s.nombre_ciudad LIKE ?
        OR s.provincia LIKE ?
        OR u.email LIKE ?
        OR i.nombre LIKE ?
        OR CONCAT(COALESCE(c.nombre, ''), ' ', COALESCE(c.apellido, '')) LIKE ?
      )`;
      params.push(term, term, term, term, term);
    }

    const [[countRow]] = await db.query(
      `SELECT COUNT(*) AS total
       FROM solicitudes_activacion_ciudad s
       INNER JOIN usuarios u ON u.id_usuario = s.id_usuario
       LEFT JOIN ciudadanos c ON c.id_usuario = s.id_usuario
       LEFT JOIN instituciones i ON i.id_institucion = s.id_institucion
       ${where}`,
      params
    );
    const total = Number(countRow?.total || 0);

    const parsedPagina = Math.max(1, parseInt(pagina, 10) || 1);
    const parsedLimite = Math.min(100, Math.max(1, parseInt(limite, 10) || 20));
    const offset = (parsedPagina - 1) * parsedLimite;

    const [rows] = await db.query(
      `SELECT
         s.id_solicitud AS id,
         s.id_solicitud,
         s.id_ciudad,
         s.nombre_ciudad,
         s.provincia,
         s.id_usuario,
         s.id_institucion,
         s.tipo_solicitante,
         s.tipo_solicitud,
         s.postula_principal,
         s.comentario,
         s.estado,
         s.motivo_rechazo,
         s.fecha_resolucion,
         s.fecha_creacion,
         u.email AS solicitante_email,
         COALESCE(i.nombre, CONCAT(c.nombre, ' ', c.apellido), u.email) AS solicitante_nombre,
         i.verificada AS institucion_verificada,
         ci.activa AS ciudad_activa
       FROM solicitudes_activacion_ciudad s
       INNER JOIN usuarios u ON u.id_usuario = s.id_usuario
       LEFT JOIN ciudadanos c ON c.id_usuario = s.id_usuario
       LEFT JOIN instituciones i ON i.id_institucion = s.id_institucion
       LEFT JOIN ciudades ci ON ci.id_ciudad = s.id_ciudad
       ${where}
       ORDER BY
         CASE WHEN s.estado = 'pendiente' THEN 0 ELSE 1 END ASC,
         s.postula_principal DESC,
         CASE WHEN s.tipo_solicitante = 'institucion' THEN 0 ELSE 1 END ASC,
         s.fecha_creacion DESC
       LIMIT ? OFFSET ?`,
      [...params, parsedLimite, offset]
    );

    const [[statsRow]] = await db.query(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN estado = 'pendiente' THEN 1 ELSE 0 END) AS pendientes,
         SUM(CASE WHEN estado = 'aprobada' THEN 1 ELSE 0 END) AS aprobadas,
         SUM(CASE WHEN estado = 'rechazada' THEN 1 ELSE 0 END) AS rechazadas,
         SUM(CASE WHEN estado = 'pendiente' AND postula_principal = 1 THEN 1 ELSE 0 END) AS postulantes_principal
       FROM solicitudes_activacion_ciudad`
    );

    return {
      rows: Array.isArray(rows) ? rows : [],
      total,
      pagina: parsedPagina,
      limite: parsedLimite,
      totalPaginas: Math.ceil(total / parsedLimite) || 1,
      stats: {
        total: Number(statsRow?.total || 0),
        pendientes: Number(statsRow?.pendientes || 0),
        aprobadas: Number(statsRow?.aprobadas || 0),
        rechazadas: Number(statsRow?.rechazadas || 0),
        postulantes_principal: Number(statsRow?.postulantes_principal || 0),
      },
    };
  },

  /**
   * Rechaza una solicitud de activación de ciudad con motivo obligatorio y auditoría.
   */
  async rechazar(idSolicitud, { motivo, idAdmin = null }) {
    const idNum = Number(idSolicitud);
    const motivoLimpio = String(motivo || '').trim();
    if (!Number.isSafeInteger(idNum) || idNum <= 0) {
      const err = new Error('Identificador de solicitud inválido.');
      err.status = 400;
      throw err;
    }
    if (!motivoLimpio) {
      const err = new Error('El motivo de rechazo es obligatorio.');
      err.status = 400;
      err.codigo = 'MOTIVO_OBLIGATORIO';
      throw err;
    }

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id_solicitud, id_ciudad, nombre_ciudad, provincia, estado
         FROM solicitudes_activacion_ciudad
         WHERE id_solicitud = ?
         FOR UPDATE`,
        [idNum]
      );
      const solicitud = Array.isArray(rows) ? rows[0] : null;
      if (!solicitud) {
        const err = new Error('Solicitud de activación no encontrada.');
        err.status = 404;
        throw err;
      }
      if (solicitud.estado !== 'pendiente') {
        const err = new Error('Solo se pueden rechazar solicitudes en estado pendiente.');
        err.status = 409;
        throw err;
      }

      await connection.query(
        `UPDATE solicitudes_activacion_ciudad
         SET estado = 'rechazada',
             motivo_rechazo = ?,
             id_admin_resolucion = ?,
             fecha_resolucion = NOW()
         WHERE id_solicitud = ?`,
        [motivoLimpio, idAdmin || null, idNum]
      );

      await AuditoriaModel.registrar(
        {
          idActor: idAdmin || null,
          entidadTipo: 'solicitud_activacion_ciudad',
          entidadId: idNum,
          accion: 'RECHAZAR_SOLICITUD_ACTIVACION_CIUDAD',
          motivo: motivoLimpio,
          datosPrevios: { estado: solicitud.estado },
          datosNuevos: { estado: 'rechazada', motivo_rechazo: motivoLimpio },
        },
        connection
      );

      await connection.commit();
      return {
        id: idNum,
        id_solicitud: idNum,
        nombre_ciudad: solicitud.nombre_ciudad,
        provincia: solicitud.provincia,
        estado: 'rechazada',
        motivo_rechazo: motivoLimpio,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  /**
   * Marca automáticamente como aprobadas las solicitudes pendientes cuando una ciudad se activa.
   */
  async aprobarPendientesDeCiudad({ idCiudad, nombreCiudad, provincia, idAdmin = null }, connection = db) {
    if (!idCiudad || !nombreCiudad || !provincia) return 0;
    try {
      const [result] = await connection.query(
        `UPDATE solicitudes_activacion_ciudad
         SET estado = 'aprobada',
             id_ciudad = ?,
             id_admin_resolucion = ?,
             fecha_resolucion = NOW()
         WHERE estado = 'pendiente'
           AND (
             id_ciudad = ?
             OR (
               LOWER(TRIM(nombre_ciudad)) = LOWER(TRIM(?))
               AND LOWER(TRIM(provincia)) = LOWER(TRIM(?))
             )
           )`,
        [Number(idCiudad), idAdmin || null, Number(idCiudad), String(nombreCiudad).trim(), String(provincia).trim()]
      );
      return result?.affectedRows || 0;
    } catch (_) {
      // Compatibilidad con entornos o mocks donde la tabla aún no fue creada
      return 0;
    }
  },
};

module.exports = SolicitudActivacionModel;

