const CategoriaModel = require('../../categorias/categoriaModel');
const ReclamoModel    = require('../models/reclamoModel');
const HistorialModel = require('../models/historialModel');
const ActualizacionModel = require('../models/actualizacionModel');
const NotificacionService = require('../../notificaciones/notificacionService');
const { NOTIFICATION_TYPES } = require('../../notificaciones/notificaciones.constants');
const { resolverInstitucionAsignada } = require('../services/asignacionService');
const { CATEGORY_TYPES, HISTORIAL_EVENTS, CLAIM_STATUSES } = require('../../../constants/publication');

const { ROLES } = require('../../../constants/roles');
const { BUSINESS_RULES } = require('../../../constants/businessRules');
const { filtrosReclamo } = require('../services/reclamoFilterService');
const ciudadService = require('../../../services/ciudadService');
const InstitucionModel = require('../../instituciones/institucionModel');
const reclamoWorkflowService = require('../services/reclamoWorkflowService');

const reclamoController = {

  /**
   * Obtiene las categorías habilitadas para crear reclamos
   * Resolviendo la institución asignada automáticamente según la ciudad (HU-04, HU-05)
   */
  async categoriasParaReclamo(req, res, next) {
    try {
      const data = await CategoriaModel.getParaReclamo();
      // Sin ciudad de contexto no se resuelve institución responsable (nunca se asume una ciudad fija)
      const id_ciudad = Number(req.query.id_ciudad || req.user?.id_ciudad) || null;

      const principal = id_ciudad ? await InstitucionModel.getPrincipalDeCiudad(id_ciudad) : null;
      const nombrePrincipal = principal?.nombre || null;

      const categoriasConInstitucion = await Promise.all(
        data.map(async (cat) => {
          const direct = id_ciudad ? await InstitucionModel.getPorCategoriaYCiudad(cat.id, id_ciudad) : null;
          return {
            ...cat,
            institucion_responsable: direct?.nombre || nombrePrincipal
          };
        })
      );

      res.json({ ok: true, data: categoriasConInstitucion });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Crea un nuevo reclamo (Público o Privado) — HU-01, HU-02, HU-03
   */
  async crear(req, res, next) {
    try {
      const id_usuario = req.user.id;
      let id_ciudad = req.user.id_ciudad;
      if (req.user.role === ROLES.ADMIN) {
        id_ciudad = req.body.id_ciudad || req.user.id_ciudad;
      } else if (req.user.role === ROLES.CIUDADANO) {
        if (
          req.body.id_ciudad !== undefined &&
          req.body.id_ciudad !== null &&
          Number(req.body.id_ciudad) !== Number(req.user.id_ciudad)
        ) {
          return res.status(403).json({
            ok: false,
            codigo: 'CIUDAD_VISITANTE_SIN_PERMISOS',
            mensaje: 'No tenés permisos para crear reclamos en una ciudad distinta a tu ciudad de residencia. El cambio de ciudad solo modifica el contexto de consulta.',
          });
        }
        if (!req.user.id_ciudad) {
          return res.status(403).json({
            ok: false,
            codigo: 'CIUDAD_RESIDENCIA_INACTIVA',
            mensaje: 'Tu ciudad de residencia no se encuentra activa en ReportARG. No se pueden registrar nuevos reclamos.',
          });
        }
      }

      const id = await reclamoWorkflowService.crearReclamo({
        ...req.body,
        imagen: req.body.imagen ?? req.body.imagen_url ?? null,
        id_usuario,
        id_ciudad,
        role: req.user.role
      });

      res.status(201).json({
        ok: true,
        mensaje: 'Reclamo registrado exitosamente.',
        id,
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },

  /**
   * Obtiene los reclamos creados por el ciudadano logueado (HU-06)
   */
  async misReclamos(req, res, next) {
    try {
      const data = await ReclamoModel.getByUsuario(req.user.id, filtrosReclamo(req.query));
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Obtiene los reclamos públicos de la ciudad activa (HU-07)
   */
  async reclamosPublicos(req, res, next) {
    try {
      const filtros = filtrosReclamo(req.query);
      let id_ciudad = req.user?.id_ciudad;
      const id_usuario = req.user?.id;

      if (req.user?.role !== ROLES.INSTITUCION && req.query.id_ciudad !== undefined && req.query.id_ciudad !== '') {
        const queryCiudadId = Number(req.query.id_ciudad);
        if (!Number.isSafeInteger(queryCiudadId) || queryCiudadId <= 0) {
          return res.status(400).json({ ok: false, mensaje: 'ID de ciudad inválido.' });
        }
        const ciudadConsultada = await ciudadService.getActiveById(queryCiudadId);
        if (!ciudadConsultada) {
          return res.json({
            ok: true,
            data: [],
            ciudad_inactiva: true,
            mensaje: 'La ciudad seleccionada no se encuentra activa actualmente en ReportARG.',
          });
        }
        id_ciudad = ciudadConsultada.id_ciudad || queryCiudadId;
      }

      if (!id_ciudad) {
        return res.json({ ok: true, data: [] });
      }
      const data = await ReclamoModel.getPublicosPorCiudad(id_ciudad, id_usuario, filtros);
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Obtiene el detalle completo de un reclamo con historial y restricción de privacidad (HU-08)
   */
  async obtenerDetalle(req, res, next) {
    try {
      const { id } = req.params;
      const reclamo = await ReclamoModel.getById(id);

      if (!reclamo) {
        return res.status(404).json({ ok: false, mensaje: 'Reclamo no encontrado' });
      }

      const esAutor = Boolean(req.user?.id && Number(req.user.id) === Number(reclamo.id_usuario));
      const esAdmin = req.user?.role === ROLES.ADMIN;
      const esInstitucionAsignada =
        req.user?.role === ROLES.INSTITUCION &&
        Boolean(req.user.institucion_verificada) &&
        Number(req.user.id_institucion) === Number(reclamo.id_institucion);

      // Restricción de seguridad para reclamos privados (HU-02 Criterios 5, 6 y 7)
      if (reclamo.visibilidad === 'privado' && !esAutor && !esAdmin && !esInstitucionAsignada) {
        return res.status(403).json({
          ok: false,
          mensaje: 'Acceso denegado: Este reclamo es privado y solo puede ser consultado por su autor o la institución responsable.'
        });
      }

      // Cargar historial inmutable del reclamo (HU-18)
      const historial = await HistorialModel.getByReclamo(id);
      const actualizaciones = await ActualizacionModel.getByReclamo(id);
      
      let isAfectado = false;
      if (req.user?.id) {
        isAfectado = await ReclamoModel.isAfectado(id, req.user.id);
      }

      const dataReclamo = (esAutor || esAdmin || esInstitucionAsignada)
        ? reclamo
        : (({ autorEmail: _autorEmail, ...resto }) => resto)(reclamo);

      res.json({
        ok: true,
        data: {
          ...dataReclamo,
          historial,
          actualizaciones,
          isAfectado
        }
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Obtiene las actualizaciones públicas de un reclamo para su consulta en el feed
   */
  async obtenerActualizaciones(req, res, next) {
    try {
      const { id } = req.params;
      const reclamo = await ReclamoModel.getById(id);
      if (reclamo && reclamo.visibilidad === 'privado') {
        const esAutor = req.user?.id && Number(req.user.id) === Number(reclamo.id_usuario);
        const esAdmin = req.user?.role === ROLES.ADMIN;
        const esInstitucionAsignada =
          req.user?.role === ROLES.INSTITUCION &&
          Boolean(req.user?.institucion_verificada) &&
          Number(req.user?.id_institucion) === Number(reclamo.id_institucion);

        if (!esAutor && !esAdmin && !esInstitucionAsignada) {
          return res.status(403).json({
            ok: false,
            mensaje: 'Acceso denegado: Este reclamo es privado y sus actualizaciones solo pueden ser consultadas por personas autorizadas.',
          });
        }
      }

      const data = await ActualizacionModel.getByReclamo(id);
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },


  /**
   * Permite al autor editar su propio reclamo en estado Pendiente
   */
  async editar(req, res, next) {
    try {
      const { id } = req.params;
      await reclamoWorkflowService.editarReclamo(id, req.user.id, req.body);
      res.json({ ok: true, mensaje: 'Reclamo editado correctamente.' });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },

  /**
   * Permite al autor cancelar su propio reclamo en estado Pendiente
   */
  async cancelar(req, res, next) {
    try {
      const { id } = req.params;
      const { motivo } = req.body;
      await reclamoWorkflowService.cancelarReclamo(id, req.user.id, motivo);
      res.json({ ok: true, mensaje: 'Reclamo cancelado exitosamente.' });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },

  /**
   * Obtiene datos de geolocalización para el mapa comunitario público
   */
  async reclamosParaMapa(req, res, next) {
    try {
      let id_ciudad = req.user?.id_ciudad;
      if (req.user?.role !== ROLES.INSTITUCION && req.query.id_ciudad !== undefined && req.query.id_ciudad !== '') {
        const queryCiudadId = Number(req.query.id_ciudad);
        if (!Number.isSafeInteger(queryCiudadId) || queryCiudadId <= 0) {
          return res.status(400).json({ ok: false, mensaje: 'ID de ciudad inválido.' });
        }
        const ciudadConsultada = await ciudadService.getActiveById(queryCiudadId);
        if (!ciudadConsultada) {
          return res.json({
            ok: true,
            data: [],
            ciudad_inactiva: true,
            mensaje: 'La ciudad seleccionada no se encuentra activa actualmente en ReportARG.',
          });
        }
        id_ciudad = ciudadConsultada.id_ciudad || queryCiudadId;
      }
      if (!id_ciudad) {
        return res.json({ ok: true, data: [] });
      }
      const data = await ReclamoModel.getParaMapa(id_ciudad);
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },
  /**
   * Permite al autor reabrir su propio reclamo en estado Resuelto o Cancelado
   */
  async reabrir(req, res, next) {
    try {
      const { id } = req.params;
      const { motivo } = req.body;
      const estadoDestino = await reclamoWorkflowService.reabrirReclamo(id, req.user.id, motivo);
      res.json({ ok: true, mensaje: 'Reclamo reabierto exitosamente.', estado: estadoDestino });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },


  /**
   * Permite agregar una actualización al reclamo (HU-17)
   * - En estado 'Pendiente': solo el ciudadano creador puede publicar actualizaciones.
   * - A partir de 'En revisión': solo la institución responsable asignada puede publicar actualizaciones.
   * - En estados terminales ('Resuelto', 'Cancelado'): bloqueado.
   */
  async agregarActualizacion(req, res, next) {
    try {
      const { id } = req.params;
      const { texto } = req.body;
      const idUsuario = req.user.id;
      const rolUsuario = req.user.role;
      const idInstitucionUsuario = req.user.id_institucion;

      if (rolUsuario === ROLES.INSTITUCION && !req.user.institucion_verificada) {
        return res.status(403).json({
          ok: false,
          error: 'Institución pendiente de verificación o inhabilitada. Las capacidades operativas institucionales requieren aprobación previa.',
          codigo: 'INSTITUCION_NO_VERIFICADA',
        });
      }

      await reclamoWorkflowService.agregarActualizacion(id, idUsuario, rolUsuario, idInstitucionUsuario, texto);
      res.json({ ok: true, mensaje: 'Actualización agregada correctamente' });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },

  /**
   * Permite a un ciudadano marcar/desmarcar "A mí también me pasa" (HU-16)
   */
  async toggleAfectado(req, res, next) {
    try {
      const { id } = req.params;
      const afectado = await reclamoWorkflowService.toggleAfectado(id, req.user.id, req.user.role, req.user.id_ciudad);
      const mensaje = afectado ? 'Has sido marcado como afectado por este reclamo' : 'Has dejado de estar afectado por este reclamo';
      res.json({ ok: true, mensaje, afectado });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  }
};
module.exports = reclamoController;

