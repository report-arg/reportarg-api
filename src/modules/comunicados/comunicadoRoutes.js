const express = require('express');
const router  = express.Router();
const ctrl    = require('./comunicadoController');
const { verifyToken, requireInstitucion, requireOperacionComunicados } = require('../../middlewares/authMiddleware');

router.get('/categorias',      ctrl.categorias);
router.get('/mis-comunicados', verifyToken, requireInstitucion, requireOperacionComunicados, ctrl.misComunicados);
router.post('/',               verifyToken, requireInstitucion, requireOperacionComunicados, ctrl.crear);
router.put('/:id',             verifyToken, requireInstitucion, requireOperacionComunicados, ctrl.editar);
router.delete('/:id',          verifyToken, requireInstitucion, requireOperacionComunicados, ctrl.eliminar);

module.exports = router;
