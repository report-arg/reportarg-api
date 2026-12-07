const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { verifyToken, requireAdmin, requireRole } = require('./middlewares/authMiddleware');
const { ROLES } = require('./constants/roles');
const { errorHandler, notFoundHandler } = require('./middlewares/errorHandler');
const { buildCorsOptions, securityHeaders } = require('./middlewares/securityMiddleware');

dotenv.config({ quiet: true });

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '1mb' }));

app.get('/', (req, res) => {
  res.send('API ReportARG funcionando. Documentación: /api/docs');
});

const setupSwagger = require('./docs/setupSwagger');
setupSwagger(app);

const {
  authRoutes,
  adminUsuarioRoutes,
  adminProfileRoutes,
} = require('./modules/usuarios');

app.use('/api/auth', authRoutes);

const { uploadRoutes, searchRoutes, ciudadRoutes, auditoriaRoutes } = require('./modules/admin');

app.use('/api/admin/usuarios/me', verifyToken, adminProfileRoutes);
app.use(
  '/api/admin/upload',
  verifyToken,
  requireRole(ROLES.ADMIN, ROLES.CIUDADANO, ROLES.INSTITUCION),
  uploadRoutes
);

const { notificacionRoutes } = require('./modules/notificaciones');
app.use('/api/notificaciones', verifyToken, notificacionRoutes);

app.use('/api/admin', verifyToken, requireAdmin);

app.use('/api/admin/auditoria', auditoriaRoutes);
app.use('/api/admin/usuarios', adminUsuarioRoutes);

const { categoriaRoutes } = require('./modules/categorias');
app.use('/api/admin/categorias', categoriaRoutes);

const { institucionRoutes } = require('./modules/instituciones');
app.use('/api/admin/instituciones', institucionRoutes);

const adminReclamoRoutes = require('./modules/reclamos/routes/adminReclamoRoutes');
app.use('/api/admin/reclamos', adminReclamoRoutes);

app.use('/api/admin/ciudades', ciudadRoutes);

app.use('/api/admin/buscar', searchRoutes);

app.use('/api/admin/notificaciones', notificacionRoutes);

const { feedRoutes, actividadRoutes } = require('./modules/feed');
app.use('/api/feed', feedRoutes);
app.use('/api/ciudades', ciudadRoutes);

const reclamoRoutes = require('./modules/reclamos/routes/reclamoRoutes');
app.use('/api/reclamos', reclamoRoutes);

const { comunicadoRoutes } = require('./modules/comunicados');
app.use('/api/comunicados', comunicadoRoutes);

const { comentarioRoutes } = require('./modules/comentarios');
app.use('/api/comentarios', comentarioRoutes);

app.use('/api/actividad', actividadRoutes);

const institucionReclamoRoutes = require('./modules/reclamos/routes/institucionReclamoRoutes');
app.use('/api/institucion/reclamos', institucionReclamoRoutes);

const informeRoutes = require('./modules/informes/routes/informeRoutes');
app.use('/api/institucion/informes', informeRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
