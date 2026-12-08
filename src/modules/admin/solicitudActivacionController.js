const cityService = require('../../services/ciudadService');
const UserModel = require('../usuarios/models/usuarioModel');
const SolicitudActivacionModel = require('./solicitudActivacionModel');
const { ROLES } = require('../../constants/roles');

const MAX_COMENTARIO_LENGTH = 600;

const solicitudActivacionController = {
  /**
   * GET /api/ciudades/solicitudes-activacion/estado
   * Devuelve el estado confiable de la ciudad y/o solicitud para la pantalla reutilizable.
   * Soporta acceso autenticado (fuente principal) e informativo sin sesión (por query params).
   */
  async consultarEstado(req, res, next) {
    try {
      const usuarioAuth = req.user || null;
      const rol = usuarioAuth?.role || null;
      const esInstitucion = rol === ROLES.INSTITUCION;
      const esCiudadano = rol === ROLES.CIUDADANO;

      let perfilDb = null;
      if (usuarioAuth?.id) {
        perfilDb = await UserModel.getById(usuarioAuth.id);
      }

      const queryCiudad = req.query?.ciudad ? String(req.query.ciudad).trim() : '';
      const queryProvincia = req.query?.provincia ? String(req.query.provincia).trim() : '';

      // Para instituciones, la localidad SIEMPRE proviene de su perfil registrado en BD
      const nombreCiudad = esInstitucion
        ? (perfilDb?.ciudad || perfilDb?.ciudad_declarada || null)
        : (queryCiudad || perfilDb?.ciudad_declarada || perfilDb?.ciudad || null);

      const provincia = esInstitucion
        ? (perfilDb?.provincia || perfilDb?.provincia_declarada || null)
        : (queryProvincia || perfilDb?.provincia_declarada || perfilDb?.provincia || null);

      let ciudadInfo = null;
      let tipoSolicitudSugerido = 'activacion';

      if (nombreCiudad && provincia) {
        const ciudadDb = await SolicitudActivacionModel.getCiudadByNombreProvincia(
          nombreCiudad,
          provincia
        );
        const existePadron = ciudadDb ? true : await cityService.existsCity(nombreCiudad, provincia);

        if (ciudadDb && !ciudadDb.activa) {
          tipoSolicitudSugerido = await SolicitudActivacionModel.determinarTipoSolicitudCiudad(
            ciudadDb.id_ciudad
          );
        }

        const pendientesLocalidad = ciudadDb?.activa
          ? 0
          : await SolicitudActivacionModel.contarPendientesLocalidad(nombreCiudad, provincia);

        ciudadInfo = {
          id: ciudadDb?.id_ciudad || null,
          nombre: ciudadDb?.nombre || nombreCiudad,
          provincia: ciudadDb?.provincia || provincia,
          activa: Boolean(ciudadDb?.activa),
          existe_en_padron: Boolean(existePadron),
          tipo_solicitud_sugerido: tipoSolicitudSugerido,
          solicitudes_pendientes_localidad: pendientesLocalidad,
        };
      }

      let historialSolicitudes = [];
      let solicitudActual = null;
      if (usuarioAuth?.id && nombreCiudad && provincia) {
        historialSolicitudes = await SolicitudActivacionModel.getHistorialUsuario(usuarioAuth.id, {
          nombreCiudad,
          provincia,
          limite: 10,
        });
        solicitudActual = historialSolicitudes[0] || null;
      } else if (usuarioAuth?.id) {
        historialSolicitudes = await SolicitudActivacionModel.getHistorialUsuario(usuarioAuth.id, {
          limite: 10,
        });
        solicitudActual = historialSolicitudes[0] || null;
      }

      // Información institucional confiable (solo si la cuenta es institucional)
      let institucionInfo = null;
      if (esInstitucion && perfilDb) {
        institucionInfo = {
          id_institucion: perfilDb.id_institucion || usuarioAuth.id_institucion || null,
          nombre: perfilDb.nombre || null,
          tipo: perfilDb.tipo || null,
          cuit: perfilDb.cuit || null,
          nombre_contacto: perfilDb.nombre_contacto || null,
          email: perfilDb.email || usuarioAuth.email || null,
          telefono: perfilDb.telefono || null,
          direccion: perfilDb.direccion || null,
          zona: perfilDb.zona || null,
          ciudad: perfilDb.ciudad || null,
          provincia: perfilDb.provincia || null,
          verificada: Boolean(Number(perfilDb.institucion_verificada) === 1),
          status: perfilDb.institucion_status || 'pending',
          motivo_rechazo: perfilDb.motivo_rechazo || null,
          fecha_rechazo: perfilDb.fecha_rechazo || null,
          es_principal: Boolean(Number(perfilDb.es_principal) === 1),
        };
      }

      // Determinar el contexto principal para la pantalla reutilizable
      let contexto = 'sin_ciudad';
      if (esInstitucion && institucionInfo && !institucionInfo.verificada) {
        contexto =
          institucionInfo.status === 'rejected' || Boolean(institucionInfo.motivo_rechazo)
            ? 'institucion_rechazada'
            : 'institucion_pendiente';
      } else if (ciudadInfo?.activa) {
        contexto = 'ciudad_activa';
      } else if (solicitudActual?.estado === 'pendiente') {
        contexto = 'solicitud_pendiente';
      } else if (solicitudActual?.estado === 'rechazada') {
        contexto = 'solicitud_rechazada';
      } else if (ciudadInfo) {
        contexto =
          ciudadInfo.tipo_solicitud_sugerido === 'reactivacion'
            ? 'ciudad_desactivada'
            : 'ciudad_inactiva';
      }

      const puedeSolicitarActivacion = Boolean(
        usuarioAuth?.id &&
          (esCiudadano || esInstitucion) &&
          ciudadInfo &&
          ciudadInfo.existe_en_padron &&
          !ciudadInfo.activa &&
          solicitudActual?.estado !== 'pendiente'
      );

      return res.json({
        ok: true,
        data: {
          autenticado: Boolean(usuarioAuth?.id),
          rol,
          contexto,
          ciudad: ciudadInfo,
          institucion: institucionInfo,
          solicitud_actual: solicitudActual,
          historial_solicitudes: historialSolicitudes,
          puede_solicitar_activacion: puedeSolicitarActivacion,
          // Las cuentas institucionales nunca disponen de opciones de visitante
          puede_explorar_visitante: Boolean(esCiudadano && !esInstitucion),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /api/ciudades/solicitudes-activacion
   * Registra una nueva solicitud de activación o reactivación de ciudad.
   */
  async crearSolicitud(req, res, next) {
    try {
      const rol = req.user?.role;
      if (rol !== ROLES.CIUDADANO && rol !== ROLES.INSTITUCION) {
        return res.status(403).json({
          ok: false,
          mensaje: 'Solo cuentas ciudadanas o institucionales pueden enviar solicitudes de activación de ciudad.',
        });
      }

      const esInstitucion = rol === ROLES.INSTITUCION;
      const perfilDb = await UserModel.getById(req.user.id);
      if (!perfilDb) {
        return res.status(404).json({ ok: false, mensaje: 'Usuario no encontrado.' });
      }

      const bodyCiudad = req.body?.ciudad ? String(req.body.ciudad).trim() : '';
      const bodyProvincia = req.body?.provincia ? String(req.body.provincia).trim() : '';
      const comentarioRaw = req.body?.comentario !== undefined ? String(req.body.comentario).trim() : '';

      if (comentarioRaw.length > MAX_COMENTARIO_LENGTH) {
        return res.status(400).json({
          ok: false,
          mensaje: `El comentario no puede superar los ${MAX_COMENTARIO_LENGTH} caracteres.`,
        });
      }

      // Para instituciones, la localidad siempre se toma de su registro oficial
      const nombreCiudad = esInstitucion
        ? (perfilDb.ciudad || perfilDb.ciudad_declarada || '')
        : (bodyCiudad || perfilDb.ciudad_declarada || perfilDb.ciudad || '');

      const provincia = esInstitucion
        ? (perfilDb.provincia || perfilDb.provincia_declarada || '')
        : (bodyProvincia || perfilDb.provincia_declarada || perfilDb.provincia || '');

      if (!nombreCiudad || !provincia) {
        return res.status(400).json({
          ok: false,
          mensaje: 'Debés indicar una ciudad y provincia válidas para enviar la solicitud.',
        });
      }

      const ciudadDb = await SolicitudActivacionModel.getCiudadByNombreProvincia(
        nombreCiudad,
        provincia
      );

      if (ciudadDb?.activa) {
        return res.status(409).json({
          ok: false,
          codigo: 'CIUDAD_YA_ACTIVA',
          mensaje: `${ciudadDb.nombre}, ${ciudadDb.provincia} ya se encuentra activa en ReportARG.`,
        });
      }

      const existeEnPadron = ciudadDb
        ? true
        : await cityService.existsCity(nombreCiudad, provincia);

      if (!existeEnPadron) {
        return res.status(400).json({
          ok: false,
          codigo: 'CIUDAD_INEXISTENTE',
          mensaje: 'La localidad indicada no pertenece al padrón oficial para la provincia seleccionada.',
        });
      }

      const tipoSolicitud = await SolicitudActivacionModel.determinarTipoSolicitudCiudad(
        ciudadDb?.id_ciudad || null
      );

      // Solo una cuenta institucional puede marcar postulación a institución principal
      const postulaPrincipal = esInstitucion && Boolean(req.body?.postula_principal);

      const creada = await SolicitudActivacionModel.crear({
        idCiudad: ciudadDb?.id_ciudad || null,
        nombreCiudad: ciudadDb?.nombre || nombreCiudad,
        provincia: ciudadDb?.provincia || provincia,
        idUsuario: req.user.id,
        idInstitucion: esInstitucion ? (perfilDb.id_institucion || req.user.id_institucion || null) : null,
        tipoSolicitante: esInstitucion ? 'institucion' : 'ciudadano',
        tipoSolicitud,
        postulaPrincipal,
        comentario: comentarioRaw || null,
      });

      return res.status(201).json({
        ok: true,
        mensaje:
          tipoSolicitud === 'reactivacion'
            ? `Tu solicitud de reactivación para ${creada.nombre_ciudad} fue enviada y quedó pendiente de revisión administrativa.`
            : `Tu solicitud de activación para ${creada.nombre_ciudad} fue enviada y quedó pendiente de revisión administrativa.`,
        data: creada,
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          ok: false,
          mensaje: err.message,
          ...(err.codigo ? { codigo: err.codigo } : {}),
        });
      }
      next(err);
    }
  },

  /**
   * GET /api/admin/ciudades/solicitudes-activacion
   * Con ?agrupado=1 devuelve 1 fila por ciudad con métricas de demanda y preparación territorial.
   */
  async listarAdmin(req, res, next) {
    try {
      const { estado = 'pendiente', busqueda = '', pagina = 1, limite = 20, agrupado } = req.query || {};
      const esAgrupado = agrupado === '1' || agrupado === 'true';

      if (esAgrupado) {
        const resultado = await SolicitudActivacionModel.listarAgrupadasAdmin({
          estado,
          busqueda,
        });
        return res.json({
          ok: true,
          data: resultado.rows,
          total: resultado.total,
          stats: resultado.stats,
        });
      }

      const resultado = await SolicitudActivacionModel.listarAdmin({
        estado,
        busqueda,
        pagina,
        limite,
      });
      return res.json({
        ok: true,
        data: resultado.rows,
        total: resultado.total,
        pagina: resultado.pagina,
        limite: resultado.limite,
        totalPaginas: resultado.totalPaginas,
        stats: resultado.stats,
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * PUT /api/admin/ciudades/solicitudes-activacion/:id/rechazar
   */
  async rechazarAdmin(req, res, next) {
    try {
      const { motivo } = req.body || {};
      if (!motivo || !String(motivo).trim()) {
        return res.status(400).json({
          ok: false,
          codigo: 'MOTIVO_OBLIGATORIO',
          mensaje: 'El motivo de rechazo es obligatorio.',
        });
      }

      const resultado = await SolicitudActivacionModel.rechazar(req.params.id, {
        motivo: String(motivo).trim(),
        idAdmin: req.user?.id || null,
      });

      return res.json({
        ok: true,
        mensaje: `La solicitud de ${resultado.nombre_ciudad} fue rechazada correctamente.`,
        data: resultado,
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          ok: false,
          mensaje: err.message,
          ...(err.codigo ? { codigo: err.codigo } : {}),
        });
      }
      next(err);
    }
  },
};

module.exports = solicitudActivacionController;

