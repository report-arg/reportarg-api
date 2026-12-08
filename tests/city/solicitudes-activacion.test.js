const request = require('supertest');
const app = require('../../src/app');
const db = require('../../src/config/db');
const { ROLES } = require('../../src/constants/roles');
const { generateTestToken } = require('../helpers/auth');

jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  getConnection: jest.fn(),
}));

describe('CITY-05 — Solicitudes de Activación de Ciudades y Coherencia Institucional', () => {
  const adminToken = generateTestToken(ROLES.ADMIN, 1);
  const ciudadanoToken = generateTestToken(ROLES.CIUDADANO, 20);
  const institucionToken = generateTestToken(ROLES.INSTITUCION, 30);

  let mockConnection;

  beforeEach(() => {
    jest.clearAllMocks();
    mockConnection = {
      query: jest.fn().mockResolvedValue([[{ affectedRows: 1 }]]),
      beginTransaction: jest.fn().mockResolvedValue(true),
      commit: jest.fn().mockResolvedValue(true),
      rollback: jest.fn().mockResolvedValue(true),
      release: jest.fn(),
    };
    db.getConnection.mockResolvedValue(mockConnection);
  });

  const mockAuthRow = (userRow) => (sql) => {
    if (typeof sql === 'string' && sql.includes('FROM usuarios u') && sql.includes('i.id_institucion')) {
      return [[userRow]];
    }
    return null;
  };

  describe('1. Consulta de estado confiable (GET /api/ciudades/solicitudes-activacion/estado)', () => {
    test('Ciudadano en ciudad inactiva recibe contexto ciudad_inactiva y puede_solicitar_activacion = true', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 20,
          email: 'vecino@parana.com',
          activo: 1,
          tipo_usuario: 'ciudadano',
          id_ciudad: null,
          ciudad_activa: null,
          id_institucion: null,
          institucion_verificada: null,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 20,
            email: 'vecino@parana.com',
            rol: 'ciudadano',
            id_ciudad: null,
            ciudad: 'Paraná',
            provincia: 'Entre Ríos',
            ciudad_declarada: 'Paraná',
            provincia_declarada: 'Entre Ríos',
            residencia_activa: 0,
          }]];
        }
        if (sql.includes('FROM ciudades') && sql.includes('LOWER(TRIM(nombre))')) {
          return [[]];
        }
        if (sql.includes('COUNT(*) AS total') && sql.includes('solicitudes_activacion_ciudad')) {
          return [[{ total: 0 }]];
        }
        if (sql.includes('FROM solicitudes_activacion_ciudad s')) {
          return [[]];
        }
        return [[]];
      });

      const res = await request(app)
        .get('/api/ciudades/solicitudes-activacion/estado')
        .set('Authorization', `Bearer ${ciudadanoToken}`);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.contexto).toBe('ciudad_inactiva');
      expect(res.body.data.ciudad.nombre).toBe('Paraná');
      expect(res.body.data.ciudad.activa).toBe(false);
      expect(res.body.data.puede_solicitar_activacion).toBe(true);
    });

    test('Ciudadano con solicitud rechazada recibe contexto solicitud_rechazada con motivo_rechazo', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 20,
          email: 'vecino@parana.com',
          activo: 1,
          tipo_usuario: 'ciudadano',
          id_ciudad: null,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 20,
            email: 'vecino@parana.com',
            rol: 'ciudadano',
            ciudad_declarada: 'Paraná',
            provincia_declarada: 'Entre Ríos',
            residencia_activa: 0,
          }]];
        }
        if (sql.includes('FROM ciudades') && sql.includes('LOWER(TRIM(nombre))')) {
          return [[{ id_ciudad: 5, nombre: 'Paraná', provincia: 'Entre Ríos', activa: 0 }]];
        }
        if (sql.includes('FROM solicitudes_activacion_ciudad s')) {
          return [[{
            id: 12,
            id_solicitud: 12,
            nombre_ciudad: 'Paraná',
            provincia: 'Entre Ríos',
            tipo_solicitud: 'activacion',
            estado: 'rechazada',
            motivo_rechazo: 'Aún no hay organismo principal confirmado en la localidad.',
            fecha_resolucion: '2026-12-01T10:00:00.000Z',
            fecha_creacion: '2026-11-28T10:00:00.000Z',
          }]];
        }
        if (sql.includes('COUNT(*) AS total') && sql.includes('solicitudes_activacion_ciudad')) {
          return [[{ total: 0 }]];
        }
        return [[]];
      });

      const res = await request(app)
        .get('/api/ciudades/solicitudes-activacion/estado')
        .set('Authorization', `Bearer ${ciudadanoToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.contexto).toBe('solicitud_rechazada');
      expect(res.body.data.solicitud_actual.motivo_rechazo).toContain('organismo principal');
      expect(res.body.data.puede_solicitar_activacion).toBe(true);
    });

    test('Institución rechazada recibe motivo_rechazo y puede_explorar_visitante = false', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 30,
          email: 'muni@parana.gob.ar',
          activo: 1,
          tipo_usuario: 'institucion',
          id_ciudad: 5,
          ciudad_activa: 0,
          id_institucion: 9,
          institucion_verificada: 0,
          institucion_status: 'rejected',
          fecha_rechazo: new Date().toISOString(),
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 30,
            email: 'muni@parana.gob.ar',
            rol: 'institucion',
            nombre: 'Municipalidad de Paraná',
            ciudad: 'Paraná',
            provincia: 'Entre Ríos',
            id_institucion: 9,
            institucion_verificada: 0,
            institucion_status: 'rejected',
            motivo_rechazo: 'CUIT incompleto en la presentación inicial.',
            fecha_rechazo: new Date().toISOString(),
            residencia_activa: 0,
          }]];
        }
        if (sql.includes('FROM ciudades') && sql.includes('LOWER(TRIM(nombre))')) {
          return [[{ id_ciudad: 5, nombre: 'Paraná', provincia: 'Entre Ríos', activa: 0 }]];
        }
        return [[]];
      });

      const res = await request(app)
        .get('/api/ciudades/solicitudes-activacion/estado')
        .set('Authorization', `Bearer ${institucionToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.contexto).toBe('institucion_rechazada');
      expect(res.body.data.institucion.motivo_rechazo).toContain('CUIT incompleto');
      expect(res.body.data.puede_explorar_visitante).toBe(false);
    });
  });

  describe('2. Envío de solicitudes (POST /api/ciudades/solicitudes-activacion)', () => {
    test('Sin token → 401', async () => {
      const res = await request(app)
        .post('/api/ciudades/solicitudes-activacion')
        .send({ ciudad: 'Paraná', provincia: 'Entre Ríos' });

      expect(res.status).toBe(401);
    });

    test('Ciudadano crea solicitud de activación válida (201) sin poder postularse a principal', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 20,
          email: 'vecino@parana.com',
          activo: 1,
          tipo_usuario: 'ciudadano',
          id_ciudad: null,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 20,
            email: 'vecino@parana.com',
            rol: 'ciudadano',
            ciudad_declarada: 'Paraná',
            provincia_declarada: 'Entre Ríos',
          }]];
        }
        if (sql.includes('FROM ciudades') && sql.includes('LOWER(TRIM(nombre))')) {
          return [[]];
        }
        return [[]];
      });

      mockConnection.query.mockImplementation(async (sql) => {
        if (sql.includes('FROM solicitudes_activacion_ciudad') && sql.includes('FOR UPDATE')) {
          return [[]];
        }
        if (sql.includes('INSERT INTO solicitudes_activacion_ciudad')) {
          return [{ insertId: 41 }];
        }
        return [{ insertId: 1 }];
      });

      const res = await request(app)
        .post('/api/ciudades/solicitudes-activacion')
        .set('Authorization', `Bearer ${ciudadanoToken}`)
        .send({
          ciudad: 'Paraná',
          provincia: 'Entre Ríos',
          comentario: 'Necesitamos sumar nuestra localidad.',
          postula_principal: true, // Debe ser ignorado para ciudadanos
        });

      expect(res.status).toBe(201);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.estado).toBe('pendiente');
      expect(res.body.data.tipo_solicitante).toBe('ciudadano');
      expect(res.body.data.postula_principal).toBe(0);
    });

    test('Evita solicitudes duplicadas pendientes del mismo usuario (409)', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 20,
          email: 'vecino@parana.com',
          activo: 1,
          tipo_usuario: 'ciudadano',
          id_ciudad: null,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 20,
            email: 'vecino@parana.com',
            rol: 'ciudadano',
            ciudad_declarada: 'Paraná',
            provincia_declarada: 'Entre Ríos',
          }]];
        }
        return [[]];
      });

      mockConnection.query.mockImplementation(async (sql) => {
        if (sql.includes('FROM solicitudes_activacion_ciudad') && sql.includes('FOR UPDATE')) {
          return [[{ id_solicitud: 41, estado: 'pendiente' }]];
        }
        return [[]];
      });

      const res = await request(app)
        .post('/api/ciudades/solicitudes-activacion')
        .set('Authorization', `Bearer ${ciudadanoToken}`)
        .send({ ciudad: 'Paraná', provincia: 'Entre Ríos' });

      expect(res.status).toBe(409);
      expect(res.body.codigo).toBe('SOLICITUD_YA_PENDIENTE');
    });

    test('Rechaza solicitud si la ciudad ya está activa (409)', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 20,
          email: 'vecino@viale.com',
          activo: 1,
          tipo_usuario: 'ciudadano',
          id_ciudad: 1,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 20,
            email: 'vecino@viale.com',
            rol: 'ciudadano',
            ciudad_declarada: 'Viale',
            provincia_declarada: 'Entre Ríos',
          }]];
        }
        if (sql.includes('FROM ciudades') && sql.includes('LOWER(TRIM(nombre))')) {
          return [[{ id_ciudad: 1, nombre: 'Viale', provincia: 'Entre Ríos', activa: 1 }]];
        }
        return [[]];
      });

      const res = await request(app)
        .post('/api/ciudades/solicitudes-activacion')
        .set('Authorization', `Bearer ${ciudadanoToken}`)
        .send({ ciudad: 'Viale', provincia: 'Entre Ríos' });

      expect(res.status).toBe(409);
      expect(res.body.codigo).toBe('CIUDAD_YA_ACTIVA');
    });
  });

  describe('3. Gestión administrativa de solicitudes de ciudades', () => {
    test('Admin puede rechazar una solicitud con motivo obligatorio; sin motivo retorna 400', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 1,
          email: 'admin@reportarg.gob.ar',
          activo: 1,
          tipo_usuario: 'admin',
        })(sql);
        if (authRes) return authRes;
        return [[]];
      });

      const resSinMotivo = await request(app)
        .put('/api/admin/ciudades/solicitudes-activacion/15/rechazar')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ motivo: '   ' });

      expect(resSinMotivo.status).toBe(400);
      expect(resSinMotivo.body.codigo).toBe('MOTIVO_OBLIGATORIO');

      mockConnection.query.mockImplementation(async (sql) => {
        if (sql.includes('FROM solicitudes_activacion_ciudad') && sql.includes('FOR UPDATE')) {
          return [[{
            id_solicitud: 15,
            id_ciudad: 5,
            nombre_ciudad: 'Paraná',
            provincia: 'Entre Ríos',
            estado: 'pendiente',
          }]];
        }
        return [{ affectedRows: 1 }];
      });

      const resConMotivo = await request(app)
        .put('/api/admin/ciudades/solicitudes-activacion/15/rechazar')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ motivo: 'Falta confirmación de entidad principal.' });

      expect(resConMotivo.status).toBe(200);
      expect(resConMotivo.body.ok).toBe(true);
      expect(resConMotivo.body.data.estado).toBe('rechazada');
    });

    test('GET /api/admin/ciudades/solicitudes-activacion?agrupado=1 agrupa 1 fila por ciudad, desglosa roles y prioriza listas para activar', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 1,
          email: 'admin@reportarg.gob.ar',
          activo: 1,
          tipo_usuario: 'admin',
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('FROM solicitudes_activacion_ciudad s') && sql.includes('COALESCE(s.id_ciudad, ci.id_ciudad)')) {
          return [[
            {
              id_solicitud: 1,
              id_ciudad: 7,
              nombre_ciudad: 'Crespo',
              provincia: 'Entre Ríos',
              ciudad_activa: 0,
              id_usuario: 30,
              id_institucion: 12,
              tipo_solicitante: 'institucion',
              tipo_solicitud: 'activacion',
              postula_principal: 1,
              estado: 'pendiente',
              fecha_creacion: '2026-12-08T10:00:00.000Z',
              solicitante_email: 'muni@crespo.gob.ar',
              solicitante_nombre: 'Municipalidad de Crespo',
            },
            {
              id_solicitud: 2,
              id_ciudad: 7,
              nombre_ciudad: 'Crespo',
              provincia: 'Entre Ríos',
              ciudad_activa: 0,
              id_usuario: 21,
              id_institucion: null,
              tipo_solicitante: 'ciudadano',
              tipo_solicitud: 'activacion',
              postula_principal: 0,
              estado: 'pendiente',
              fecha_creacion: '2026-12-08T09:00:00.000Z',
              solicitante_email: 'vecino1@crespo.com',
              solicitante_nombre: 'Ana Gómez',
            },
            {
              id_solicitud: 3,
              id_ciudad: null,
              nombre_ciudad: 'Nogoyá',
              provincia: 'Entre Ríos',
              ciudad_activa: 0,
              id_usuario: 22,
              id_institucion: null,
              tipo_solicitante: 'ciudadano',
              tipo_solicitud: 'activacion',
              postula_principal: 0,
              estado: 'pendiente',
              fecha_creacion: '2026-12-08T11:00:00.000Z',
              solicitante_email: 'vecino@nogoya.com',
              solicitante_nombre: 'Luis Pérez',
            },
          ]];
        }

        if (sql.includes('FROM instituciones i') && sql.includes('WHERE i.id_ciudad IN')) {
          return [[
            {
              id: 12,
              id_institucion: 12,
              id_ciudad: 7,
              nombre: 'Municipalidad de Crespo',
              tipo: 'municipio',
              verificada: 1,
              status: 'approved',
              es_principal: 0,
              activo: 1,
              email: 'muni@crespo.gob.ar',
              ciudad_nombre: 'Crespo',
              provincia: 'Entre Ríos',
              ciudad_activa: 0,
            },
          ]];
        }

        if (sql.includes('COUNT(DISTINCT CASE WHEN estado')) {
          return [[{
            ciudades_pendientes: 2,
            ciudades_aprobadas: 0,
            solicitudes_pendientes: 3,
            postulantes_principal: 1,
          }]];
        }

        return [[]];
      });

      const res = await request(app)
        .get('/api/admin/ciudades/solicitudes-activacion?estado=pendiente&agrupado=1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data).toHaveLength(2);
      // Crespo va primero porque está lista_para_activar con postulante principal
      expect(res.body.data[0].nombre_ciudad).toBe('Crespo');
      expect(res.body.data[0].total_solicitudes).toBe(2);
      expect(res.body.data[0].ciudadanos_count).toBe(1);
      expect(res.body.data[0].instituciones_count).toBe(1);
      expect(res.body.data[0].estado_preparacion).toBe('lista_para_activar');
      expect(res.body.data[0].instituciones_verificadas[0].postula_principal).toBe(true);

      // Nogoyá va segunda como solo_demanda
      expect(res.body.data[1].nombre_ciudad).toBe('Nogoyá');
      expect(res.body.data[1].estado_preparacion).toBe('solo_demanda');
      expect(res.body.stats.ciudades_pendientes).toBe(2);
    });
  });

  describe('4. Reglas de coherencia institucional (ciudad inactiva y perfil fijo)', () => {
    test('Institución verificada cuya ciudad está inactiva no puede publicar comunicados (403 CIUDAD_INACTIVA)', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 30,
          email: 'muni@parana.gob.ar',
          activo: 1,
          tipo_usuario: 'institucion',
          id_ciudad: 5,
          ciudad_activa: 0,
          id_institucion: 9,
          institucion_verificada: 1,
          institucion_status: 'approved',
        })(sql);
        if (authRes) return authRes;
        return [[]];
      });

      const res = await request(app)
        .post('/api/comunicados')
        .set('Authorization', `Bearer ${institucionToken}`)
        .send({ titulo: 'Aviso oficial', descripcion: 'Detalle', id_categoria: 1 });

      expect(res.status).toBe(403);
      expect(res.body.codigo).toBe('CIUDAD_INACTIVA');
    });

    test('Institución no puede cambiar su ciudad operativa desde PATCH /api/auth/me/perfil (400)', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 30,
          email: 'muni@viale.gob.ar',
          activo: 1,
          tipo_usuario: 'institucion',
          id_ciudad: 1,
          ciudad_activa: 1,
          id_institucion: 9,
          institucion_verificada: 1,
        })(sql);
        if (authRes) return authRes;

        if (sql.includes('u.id_usuario AS id')) {
          return [[{
            id: 30,
            email: 'muni@viale.gob.ar',
            rol: 'institucion',
            nombre: 'Municipalidad de Viale',
            ciudad: 'Viale',
            provincia: 'Entre Ríos',
            zona: 'Centro',
            tipo: 'municipio',
            telefono: '3434920000',
            direccion: '9 de Julio 245',
          }]];
        }
        return [[]];
      });

      const res = await request(app)
        .patch('/api/auth/me/perfil')
        .set('Authorization', `Bearer ${institucionToken}`)
        .send({
          nombre: 'Municipalidad de Viale',
          email: 'muni@viale.gob.ar',
          provincia: 'Entre Ríos',
          ciudad: 'Paraná',
          zona: 'Centro',
          tipo: 'municipio',
          telefono: '3434920000',
          direccion: '9 de Julio 245',
        });

      expect(res.status).toBe(400);
      expect(res.body.codigo).toBe('RESIDENCIA_NO_EDITABLE');
    });

    test('Institución solo de comunicados recibe 403 OPERACION_NO_HABILITADA al consultar bandeja de reclamos', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 30,
          email: 'escuela@viale.gob.ar',
          activo: 1,
          tipo_usuario: 'institucion',
          id_ciudad: 1,
          ciudad_activa: 1,
          id_institucion: 15,
          institucion_verificada: 1,
          institucion_status: 'approved',
          puede_gestionar_reclamos: 0,
          puede_publicar_comunicados: 1,
        })(sql);
        if (authRes) return authRes;
        return [[]];
      });

      const res = await request(app)
        .get('/api/institucion/reclamos/bandeja')
        .set('Authorization', `Bearer ${institucionToken}`);

      expect(res.status).toBe(403);
      expect(res.body.codigo).toBe('OPERACION_NO_HABILITADA');
    });

    test('Institución sin permiso de comunicados recibe 403 OPERACION_NO_HABILITADA al publicar comunicado', async () => {
      db.query.mockImplementation(async (sql) => {
        const authRes = mockAuthRow({
          id_usuario: 30,
          email: 'taller@viale.gob.ar',
          activo: 1,
          tipo_usuario: 'institucion',
          id_ciudad: 1,
          ciudad_activa: 1,
          id_institucion: 16,
          institucion_verificada: 1,
          institucion_status: 'approved',
          puede_gestionar_reclamos: 1,
          puede_publicar_comunicados: 0,
        })(sql);
        if (authRes) return authRes;
        return [[]];
      });

      const res = await request(app)
        .post('/api/comunicados')
        .set('Authorization', `Bearer ${institucionToken}`)
        .send({ titulo: 'Aviso', descripcion: 'Texto', id_categoria: 10 });

      expect(res.status).toBe(403);
      expect(res.body.codigo).toBe('OPERACION_NO_HABILITADA');
    });
  });
});

