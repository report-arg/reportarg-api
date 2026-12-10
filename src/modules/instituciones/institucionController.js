const InstitutionModel = require('./institucionModel');
const emailService     = require('../../services/emailService');
const cityService      = require('../../services/ciudadService');
const NotificationService = require('../notificaciones/notificacionService');

const institutionController = {

  async listar(req, res, next) {
    try {
      const { estado, id_ciudad, busqueda, pagina = 1, limite = 20 } = req.query;
      const result = await InstitutionModel.getAll({ estado, id_ciudad, busqueda, pagina, limite });
      res.json({
        ok: true,
        data: result.rows,
        total: result.total,
        pagina: result.pagina,
        limite: result.limite,
        totalPaginas: result.totalPaginas,
      });
    } catch (err) {
      next(err);
    }
  },

  async obtener(req, res, next) {
    try {
      const institucion = await InstitutionModel.getById(req.params.id);
      if (!institucion) {
        return res.status(404).json({ ok: false, mensaje: 'Institución no encontrada' });
      }
      res.json({ ok: true, data: institucion });
    } catch (err) {
      next(err);
    }
  },

  async verificar(req, res, next) {
    try {
      const institucion = await InstitutionModel.getById(req.params.id);
      if (!institucion) {
        return res.status(404).json({ ok: false, mensaje: 'Institución no encontrada' });
      }
      if (institucion.verificada) {
        return res.status(409).json({ ok: false, mensaje: 'La institución ya está verificada' });
      }

      const {
        categorias,
        es_principal,
        activar_ciudad,
        puede_gestionar_reclamos,
        puede_publicar_comunicados,
      } = req.body || {};

      const esPrincipalTarget = es_principal === true;
      const hayOperacionesPayload =
        puede_gestionar_reclamos !== undefined || puede_publicar_comunicados !== undefined;
      const gestionarReclamosTarget = esPrincipalTarget
        ? true
        : puede_gestionar_reclamos !== undefined
          ? Boolean(puede_gestionar_reclamos)
          : true;
      const publicarComunicadosTarget =
        puede_publicar_comunicados !== undefined ? Boolean(puede_publicar_comunicados) : true;

      if (!gestionarReclamosTarget && !publicarComunicadosTarget) {
        return res.status(400).json({
          ok: false,
          mensaje: 'Debés habilitar al menos una operación (gestionar reclamos o publicar comunicados).',
        });
      }

      // Verificación, principal, operaciones y categorías se aplican en una única transacción:
      // si algún paso falla no queda la institución a medio configurar.
      await InstitutionModel.verificarConfigurada(
        req.params.id,
        {
          idCiudad: institucion.id_ciudad,
          esPrincipal: esPrincipalTarget,
          operaciones: hayOperacionesPayload
            ? {
                puede_gestionar_reclamos: gestionarReclamosTarget,
                puede_publicar_comunicados: publicarComunicadosTarget,
              }
            : null,
          categorias:
            !esPrincipalTarget && gestionarReclamosTarget && Array.isArray(categorias) ? categorias : null,
        },
        req.user?.id || null
      );

      // Bonus opcional: si se designa como institución principal de una ciudad inactiva y el admin lo solicita,
      // activar también la ciudad en el mismo paso reutilizando el flujo oficial de cityService.
      let ciudadActivada = false;
      if (
        es_principal === true &&
        activar_ciudad === true &&
        institucion.id_ciudad &&
        Number(institucion.ciudad_activa ?? 0) === 0
      ) {
        await cityService.cambiarEstadoCiudad({
          idCiudad: institucion.id_ciudad,
          activa: true,
          idInstitucionPrincipal: req.params.id,
          idAdmin: req.user?.id || null,
        });
        ciudadActivada = true;
      }

      // Enviar email de aprobación
      try {
        await emailService.enviarAprobacionInstitucion(institucion.email, institucion.nombre);
      } catch (emailErr) {
        console.error('Error enviando email de aprobación:', emailErr.message);
      }

      // Notificación in-app a la institución aprobada
      await NotificationService.notificarInstitucionVerificada({
        idInstitucion: institucion.id_institucion || Number(req.params.id),
        idUsuarioInstitucion: institucion.id_usuario || null,
        nombreInstitucion: institucion.nombre,
        actorId: req.user?.id || null,
      });

      res.json({
        ok: true,
        mensaje: ciudadActivada
          ? 'Institución verificada y ciudad activada correctamente'
          : 'Institución verificada correctamente',
        ciudad_activada: ciudadActivada,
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

  async rechazar(req, res, next) {
    try {
      const { motivo } = req.body;

      if (!motivo?.trim()) {
        return res.status(400).json({ ok: false, mensaje: 'El motivo de rechazo es obligatorio' });
      }

      const institucion = await InstitutionModel.getById(req.params.id);
      if (!institucion) {
        return res.status(404).json({ ok: false, mensaje: 'Institución no encontrada' });
      }

      if (Number(institucion.verificada) === 1) {
        return res.status(409).json({
          ok: false,
          codigo: 'INSTITUCION_YA_VERIFICADA',
          mensaje: 'Una institución ya verificada no puede rechazarse. Para quitarle la operación usá la suspensión administrativa.',
        });
      }

      const motivoLimpio = motivo.trim();
      await InstitutionModel.rechazar(req.params.id, motivoLimpio, req.user?.id || null);

      // Revocar refresh tokens activos del usuario institucional rechazado/inhabilitado
      if (institucion.id_usuario) {
        try {
          const RefreshTokenModel = require('../usuarios/models/refreshTokenModel');
          await RefreshTokenModel.deleteByUserId(institucion.id_usuario);
        } catch (_) {}
      }

      // Enviar email de rechazo con motivo
      try {
        await emailService.enviarRechazoInstitucion(
          institucion.email,
          institucion.nombre,
          motivo
        );
      } catch (emailErr) {
        console.error('Error enviando email de rechazo:', emailErr.message);
      }

      // Notificación in-app a la institución rechazada incluyendo el motivo
      await NotificationService.notificarInstitucionRechazada({
        idInstitucion: institucion.id_institucion || Number(req.params.id),
        idUsuarioInstitucion: institucion.id_usuario || null,
        nombreInstitucion: institucion.nombre,
        motivo: motivoLimpio,
        actorId: req.user?.id || null,
      });

      res.json({ ok: true, mensaje: 'Institución rechazada correctamente' });
    } catch (err) {
      next(err);
    }
  },

  async stats(req, res, next) {
    try {
      const data = await InstitutionModel.getStats();
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },

  async cambiarEstado(req, res, next) {
    try {
      const { id } = req.params;
      let { activo, estado, motivo } = req.body || {};

      if (activo === undefined && estado !== undefined) {
        const est = String(estado).trim().toLowerCase();
        if (est === 'activa' || est === 'activo') activo = true;
        else if (est === 'suspendida' || est === 'inactiva' || est === 'inactivo') activo = false;
      }

      if (typeof activo !== 'boolean' && activo !== 0 && activo !== 1) {
        return res.status(400).json({
          ok: false,
          mensaje: 'Debe especificarse si la institución pasa a estado activo o suspendido.',
        });
      }

      const targetActivo = Boolean(Number(activo) === 1 || activo === true);
      if (!targetActivo && (!motivo || !String(motivo).trim())) {
        return res.status(400).json({
          ok: false,
          mensaje: 'El motivo es obligatorio para suspender operativamente una institución.',
        });
      }

      const resultado = await InstitutionModel.cambiarEstadoOperativo(id, {
        activo: targetActivo,
        motivo: motivo ? String(motivo).trim() : null,
        idAdmin: req.user?.id || null,
      });

      if (!targetActivo && resultado?.id_usuario) {
        try {
          const RefreshTokenModel = require('../usuarios/models/refreshTokenModel');
          await RefreshTokenModel.deleteByUserId(resultado.id_usuario);
        } catch (_) {}
      }

      const msgReclamos =
        !targetActivo && resultado.reclamos_reasignados > 0
          ? ` Se reasignaron automáticamente ${resultado.reclamos_reasignados} reclamo(s) abierto(s) a la institución principal de la ciudad.`
          : '';

      res.json({
        ok: true,
        mensaje: targetActivo
          ? 'Institución rehabilitada correctamente.'
          : `Institución suspendida correctamente.${msgReclamos}`,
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

  async actualizarOperaciones(req, res, next) {
    try {
      const { puede_gestionar_reclamos, puede_publicar_comunicados } = req.body || {};
      const resultado = await InstitutionModel.actualizarOperaciones(
        req.params.id,
        { puede_gestionar_reclamos, puede_publicar_comunicados },
        req.user?.id || null
      );
      const actualizada = await InstitutionModel.getById(req.params.id);
      res.json({
        ok: true,
        mensaje: 'Operaciones institucionales actualizadas correctamente.',
        data: actualizada || resultado,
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

  async obtenerCategorias(req, res, next) {
    try {
      const institucion = await InstitutionModel.getById(req.params.id);
      if (!institucion) {
        return res.status(404).json({ ok: false, mensaje: 'Institución no encontrada' });
      }
      const data = await InstitutionModel.getCategoriasByInstitucion(req.params.id);
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },

  async actualizarCategorias(req, res, next) {
    try {
      const { categorias } = req.body || {};
      if (!Array.isArray(categorias)) {
        return res.status(400).json({
          ok: false,
          mensaje: 'El campo categorias debe ser un arreglo de identificadores válidos.',
        });
      }

      await InstitutionModel.actualizarCategorias(req.params.id, categorias, req.user?.id || null);
      const actualizadas = await InstitutionModel.getCategoriasByInstitucion(req.params.id);

      res.json({
        ok: true,
        mensaje: 'Categorías autorizadas actualizadas correctamente.',
        data: actualizadas,
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ ok: false, mensaje: err.message });
      }
      next(err);
    }
  },

  async designarPrincipal(req, res, next) {
    try {
      const institucion = await InstitutionModel.getById(req.params.id);
      if (!institucion) {
        return res.status(404).json({ ok: false, mensaje: 'Institución no encontrada' });
      }

      if (!institucion.id_ciudad) {
        return res.status(400).json({
          ok: false,
          mensaje: 'La institución no posee una ciudad operativa asignada.',
        });
      }

      await InstitutionModel.setPrincipalDeCiudad(
        institucion.id_ciudad,
        institucion.id_institucion,
        req.user?.id || null
      );

      res.json({
        ok: true,
        mensaje: `"${institucion.nombre}" fue designada como institución principal de ${institucion.ciudad_nombre || 'la ciudad'}.`,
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

module.exports = institutionController;