const express = require('express');
const { verifyToken, requireInstitucion, requireOperacionReclamos } = require('../../../middlewares/authMiddleware');
const { gestionReclamos } = require('../controllers/informeController');

const router = express.Router();
router.use(verifyToken, requireInstitucion, requireOperacionReclamos);
router.get('/gestion-reclamos', gestionReclamos);

module.exports = router;
