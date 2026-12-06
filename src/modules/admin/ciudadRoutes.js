const express = require('express');
const router = express.Router();
const ctrl = require('./ciudadController');
const solicitudCtrl = require('./solicitudActivacionController');
const { verifyToken, optionalToken, requireAdmin } = require('../../middlewares/authMiddleware');

router.get('/', ctrl.listar);
router.get('/stats', verifyToken, requireAdmin, ctrl.obtenerStats);
router.get('/provincias', ctrl.listarProvincias);
router.get('/localidades', ctrl.listarLocalidades);

router.get('/solicitudes-activacion/estado', optionalToken, solicitudCtrl.consultarEstado);
router.post('/solicitudes-activacion', verifyToken, solicitudCtrl.crearSolicitud);
router.get('/solicitudes-activacion', verifyToken, requireAdmin, solicitudCtrl.listarAdmin);
router.put('/solicitudes-activacion/:id/rechazar', verifyToken, requireAdmin, solicitudCtrl.rechazarAdmin);

router.post('/', verifyToken, requireAdmin, ctrl.registrarCiudad);
router.patch('/:id/estado', verifyToken, requireAdmin, ctrl.cambiarEstado);
router.put('/:id/institucion-principal', verifyToken, requireAdmin, ctrl.designarInstitucionPrincipal);

module.exports = router;
