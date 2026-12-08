const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { verifyToken } = require('../../../middlewares/authMiddleware');
const { createRateLimiter } = require('../../../middlewares/securityMiddleware');
const profileController = require('../controllers/adminUsuarioController');

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Demasiados intentos de inicio de sesión. Esperá unos minutos antes de volver a intentar.',
});

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Demasiados intentos de registro desde tu conexión. Esperá unos minutos antes de volver a intentar.',
});

const sensitiveAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Demasiadas solicitudes de verificación o recuperación. Esperá unos minutos antes de volver a intentar.',
});

router.get('/me', verifyToken, authController.me);
router.patch('/me/perfil', verifyToken, profileController.actualizarPerfil);
router.post('/me/cambiar-password', verifyToken, profileController.cambiarPassword);
router.get('/me/ciudades-interes', verifyToken, authController.getCiudadesInteres);
router.post('/me/ciudades-interes', verifyToken, authController.addCiudadInteres);
router.delete('/me/ciudades-interes/:idCiudad', verifyToken, authController.removeCiudadInteres);
router.post('/me/contexto-ciudad', verifyToken, authController.cambiarContextoCiudad);
router.put('/me/institucion-solicitud', verifyToken, authController.reenviarSolicitudInstitucion);
router.post('/me/convertir-a-ciudadano', verifyToken, authController.convertirACiudadano);

router.post('/register-citizen', registerLimiter, authController.registerCitizen);
router.post('/register-institution', registerLimiter, authController.registerInstitution);
router.post('/verify-email', sensitiveAuthLimiter, authController.verifyEmail);
router.post('/resend-code', sensitiveAuthLimiter, authController.resendCode);
router.post('/forgot-password', sensitiveAuthLimiter, authController.forgotPassword);
router.post('/reset-password', sensitiveAuthLimiter, authController.resetPassword);

router.post('/login', loginLimiter, authController.login);
router.post('/social-login', loginLimiter, authController.socialLogin);
router.post('/refresh', authController.refreshToken);
router.post('/logout', authController.logout);

module.exports = router;
