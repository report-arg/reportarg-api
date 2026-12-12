jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  getConnection: jest.fn(),
}));

jest.mock('../../src/services/emailService', () => ({
  enviarCodigoVerificacion: jest.fn(),
  enviarRecuperacionPassword: jest.fn(),
}));

jest.mock('../../src/services/ciudadService', () => ({
  findOrCreateCity: jest.fn(),
  findActiveCity: jest.fn(),
  existsCity: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const db = require('../../src/config/db');
const emailService = require('../../src/services/emailService');
const cityService = require('../../src/services/ciudadService');
const authController = require('../../src/modules/usuarios/controllers/authController');
const authService = require('../../src/modules/usuarios/services/authService');
const {
  securityHeaders,
  buildCorsOptions,
  createRateLimiter,
} = require('../../src/middlewares/securityMiddleware');

const createMockRes = () => {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    headers,
    setHeader: jest.fn((key, val) => {
      headers[key] = val;
    }),
    status: jest.fn(function status(code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function json(payload) {
      this.body = payload;
      return this;
    }),
  };
  return res;
};

const createMockConnection = () => ({
  beginTransaction: jest.fn().mockResolvedValue(),
  query: jest.fn().mockResolvedValue([{ insertId: 101 }]),
  commit: jest.fn().mockResolvedValue(),
  rollback: jest.fn().mockResolvedValue(),
  release: jest.fn(),
});

describe('Auth — Registro Institucional, Verificación OTP, Logout, Social Takeover y Hardening', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-jwt-secret';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
    process.env.GOOGLE_CLIENT_ID = 'test-google-id';
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('registerInstitution (controller + service)', () => {
    const validBody = {
      contactName: 'Juan Pérez',
      email: 'institucion@municipio.gob.ar',
      password: 'Password1',
      institutionName: 'Municipalidad de Paraná',
      cuit: '30-50000845-4',
      institutionType: 'Municipalidad',
      phone: '343 555 1234',
      provincia: 'Entre Ríos',
      ciudad: 'Paraná',
      address: 'Urquiza 901',
    };

    test('rechaza CUIT con dígito verificador inválido (400)', async () => {
      const req = { body: { ...validBody, cuit: '30-50000845-9' } };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/CUIT/i);
      expect(db.getConnection).not.toHaveBeenCalled();
    });

    test('rechaza contraseña débil sin mayúscula o número (400)', async () => {
      const req = { body: { ...validBody, password: 'passwordsinnumero' } };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/mayúscula|número/i);
    });

    test('rechaza registro si el CUIT ya está registrado en otra institución activa (409)', async () => {
      db.query
        .mockResolvedValueOnce([[]]) // findUserByEmail -> no existe
        .mockResolvedValueOnce([[{ id_institucion: 5, id_usuario: 99, cuit: '30-50000845-4' }]]); // findByCuit -> existe

      const req = { body: validBody };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(res.statusCode).toBe(409);
      expect(res.body.codigo).toBe('CUIT_DUPLICADO');
      expect(res.body.error).toMatch(/ya existe una institución registrada con ese CUIT/i);
      expect(db.getConnection).not.toHaveBeenCalled();
    });

    test('registra institución exitosamente en transacción y envía código OTP antes del commit (201)', async () => {
      const conn = createMockConnection();
      db.query
        .mockResolvedValueOnce([[]]) // findUserByEmail -> no existe
        .mockResolvedValueOnce([[]]); // findByCuit -> no existe
      db.getConnection.mockResolvedValueOnce(conn);
      cityService.findOrCreateCity.mockResolvedValueOnce({
        id_ciudad: 7,
        nombre: 'Paraná',
        provincia: 'Entre Ríos',
        activa: true,
      });
      emailService.enviarCodigoVerificacion.mockResolvedValueOnce();

      const req = { body: validBody };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(res.statusCode).toBe(201);
      expect(res.body.ok).toBe(true);
      expect(res.body.ciudad_activa).toBe(true);
      expect(emailService.enviarCodigoVerificacion).toHaveBeenCalledWith(
        'institucion@municipio.gob.ar',
        expect.stringMatching(/^\d{6}$/)
      );
      expect(conn.commit).toHaveBeenCalledTimes(1);
      expect(conn.rollback).not.toHaveBeenCalled();
      expect(conn.release).toHaveBeenCalledTimes(1);
    });

    test('hace rollback limpio si falla el envío SMTP del código OTP', async () => {
      const conn = createMockConnection();
      db.query
        .mockResolvedValueOnce([[]]) // findUserByEmail
        .mockResolvedValueOnce([[]]); // findByCuit
      db.getConnection.mockResolvedValueOnce(conn);
      cityService.findOrCreateCity.mockResolvedValueOnce({
        id_ciudad: 7,
        nombre: 'Paraná',
        provincia: 'Entre Ríos',
        activa: false,
      });
      emailService.enviarCodigoVerificacion.mockRejectedValueOnce(new Error('SMTP timeout'));

      const req = { body: validBody };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(conn.commit).not.toHaveBeenCalled();
      expect(conn.rollback).toHaveBeenCalledTimes(1);
      expect(conn.release).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    test('evita sobrescribir un borrador si se verificó concurrentemente (TOCTOU → 400 + rollback)', async () => {
      const conn = createMockConnection();
      // Simula que el UPDATE WHERE id_usuario = ? AND email_verified = 0 AND activo = 1 afectó 0 filas
      conn.query.mockResolvedValueOnce([{ affectedRows: 0 }]);
      db.query
        .mockResolvedValueOnce([[{
          id_usuario: 77,
          email: 'institucion@municipio.gob.ar',
          activo: 1,
          email_verified: 0,
        }]])
        .mockResolvedValueOnce([[]]); // findByCuit -> no duplicado en otra cuenta
      db.getConnection.mockResolvedValueOnce(conn);
      cityService.findOrCreateCity.mockResolvedValueOnce({
        id_ciudad: 7,
        nombre: 'Paraná',
        provincia: 'Entre Ríos',
        activa: true,
      });

      const req = { body: validBody };
      const res = createMockRes();
      const next = jest.fn();

      await authController.registerInstitution(req, res, next);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/email ya está registrado/i);
      expect(conn.rollback).toHaveBeenCalledTimes(1);
      expect(conn.commit).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmail (validación, expiración y bloqueo tras 5 intentos fallidos)', () => {
    test('rechaza código que no tenga exactamente 6 dígitos (400)', async () => {
      const req = { body: { email: 'ana@test.com', code: '123' } };
      const res = createMockRes();
      const next = jest.fn();

      await authController.verifyEmail(req, res, next);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/6 dígitos/i);
      expect(db.query).not.toHaveBeenCalled();
    });

    test('bloquea con 429 e invalida el OTP en BD tras 5 intentos fallidos consecutivos', async () => {
      const email = 'bruteforce@test.com';
      const future = new Date(Date.now() + 10 * 60 * 1000);
      const userRow = {
        id_usuario: 88,
        email,
        email_verified: 0,
        verification_code: '654321',
        verification_expires: future,
      };

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        db.query.mockResolvedValueOnce([[userRow]]);
        const req = { body: { email, code: '000000' } };
        const res = createMockRes();
        await authController.verifyEmail(req, res, jest.fn());
        expect(res.statusCode).toBe(400);
        expect(res.body.error).toMatch(/inválido/i);
      }

      // 5º intento: devuelve 429 y limpia el código en BD
      db.query
        .mockResolvedValueOnce([[userRow]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      const req5 = { body: { email, code: '000000' } };
      const res5 = createMockRes();
      await authController.verifyEmail(req5, res5, jest.fn());

      expect(res5.statusCode).toBe(429);
      expect(res5.body.error).toMatch(/máximo de intentos/i);
      expect(db.query).toHaveBeenLastCalledWith(
        expect.stringMatching(/UPDATE usuarios SET email_verified = \?, verification_code = \?/i),
        [0, null, null, 88]
      );
    });

    test('verifica correctamente con código válido y limpia OTP (200)', async () => {
      const email = 'valida@test.com';
      db.query
        .mockResolvedValueOnce([[{
          id_usuario: 91,
          email,
          email_verified: 0,
          verification_code: '246810',
          verification_expires: new Date(Date.now() + 10 * 60 * 1000),
        }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);

      const req = { body: { email, code: '246810' } };
      const res = createMockRes();
      await authController.verifyEmail(req, res, jest.fn());

      expect(res.statusCode).toBe(200);
      expect(res.body.message).toMatch(/verificado correctamente/i);
    });
  });

  describe('resendCode y logout', () => {
    test('resendCode envía nuevo OTP y actualiza BD para cuenta sin verificar (200)', async () => {
      db.query
        .mockResolvedValueOnce([[{ id_usuario: 12, email: 'pendiente@test.com', email_verified: 0 }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]);
      emailService.enviarCodigoVerificacion.mockResolvedValueOnce();

      const req = { body: { email: '  pendiente@test.com  ' } };
      const res = createMockRes();
      await authController.resendCode(req, res, jest.fn());

      expect(res.statusCode).toBe(200);
      expect(emailService.enviarCodigoVerificacion).toHaveBeenCalledWith(
        'pendiente@test.com',
        expect.stringMatching(/^\d{6}$/)
      );
    });

    test('logout revoca el refresh token en BD (200)', async () => {
      db.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

      const req = { body: { token: 'refresh-jwt-activo' } };
      const res = createMockRes();
      await authController.logout(req, res, jest.fn());

      expect(res.statusCode).toBe(200);
      expect(db.query).toHaveBeenCalledWith(
        expect.stringMatching(/DELETE FROM refresh_tokens/i),
        ['refresh-jwt-activo']
      );
    });
  });

  describe('socialLogin — protección contra pre-account takeover y alta solo desde el registro', () => {
    test('sobrescribe contraseña/OTP al reclamar un borrador local no verificado mediante Google', async () => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          sub: 'google-555',
          aud: 'test-google-id',
          email: 'victima@gmail.com',
          email_verified: true,
          name: 'Víctima Real',
        }),
      });

      // 1. findUserByEmail -> borrador local no verificado
      db.query.mockResolvedValueOnce([[{
        id_usuario: 44,
        email: 'victima@gmail.com',
        password: 'hash-del-atacante',
        activo: 1,
        email_verified: 0,
        tipo_usuario: 'ciudadano',
      }]]);
      // 2. claimUnverifiedSocialAuth
      db.query.mockResolvedValueOnce([{ affectedRows: 1 }]);
      // 3. getProfileData
      db.query.mockResolvedValueOnce([[{ nombre: 'Víctima Real', foto: null, id_institucion: null }]]);
      // 4. residencia declarada
      db.query.mockResolvedValueOnce([[{ nombre: 'Víctima', apellido: 'Real', ciudad: 'Paraná' }]]);
      // 5. saveRefreshToken
      db.query.mockResolvedValueOnce([{ insertId: 1 }]);

      const result = await authService.socialLogin({
        provider: 'google',
        providerToken: 'valid.google.jwt',
      });

      expect(result.accessToken).toBeDefined();
      expect(result.user.email).toBe('victima@gmail.com');
      // Verificamos que la 2ª query actualizó password y limpió verification_code
      const [claimSql, claimParams] = db.query.mock.calls[1];
      expect(claimSql).toMatch(/SET password = \?, email_verified = 1, verification_code = NULL/i);
      expect(claimParams[0]).not.toBe('hash-del-atacante');
      expect(claimParams[2]).toBe(44);
    });

    const simularGoogle = (extra = {}) => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          sub: 'google-888',
          aud: 'test-google-id',
          email: 'nuevo@gmail.com',
          email_verified: true,
          name: 'Lucía Fernández',
          ...extra,
        }),
      });
    };
    const social = { provider: 'google', idToken: 'valid.google.jwt' };
    const datosCiudadano = {
      nombre: 'Lucía',
      apellido: 'Fernández',
      provincia: 'Entre Ríos',
      ciudad: 'Paraná',
      social,
    };

    test('iniciar sesión sin cuenta previa no la crea (404)', async () => {
      simularGoogle();
      db.query.mockResolvedValueOnce([[]]); // findUserByEmail -> no existe

      await expect(
        authService.socialLogin({ provider: 'google', providerToken: 'valid.google.jwt' })
      ).rejects.toMatchObject({ status: 404, codigo: 'CUENTA_NO_REGISTRADA' });
      expect(db.getConnection).not.toHaveBeenCalled();
    });

    test('rechaza un token de Google emitido para otra aplicación (401)', async () => {
      simularGoogle({ aud: 'otra-app' });

      await expect(
        authService.socialLogin({ provider: 'google', providerToken: 'valid.google.jwt' })
      ).rejects.toMatchObject({ status: 401, codigo: 'TOKEN_PROVEEDOR_INVALIDO' });
      expect(db.query).not.toHaveBeenCalled();
    });

    test('rechaza un token de Facebook emitido para otra aplicación (401)', async () => {
      process.env.FACEBOOK_CLIENT_ID = 'test-facebook-id';
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'otra-app' }),
      });

      await expect(
        authService.socialLogin({ provider: 'facebook', providerToken: 'token-ajeno' })
      ).rejects.toMatchObject({ status: 401, codigo: 'TOKEN_PROVEEDOR_INVALIDO' });
      expect(db.query).not.toHaveBeenCalled();
    });

    test('una cuenta social sin residencia no recibe sesión hasta completarla', async () => {
      simularGoogle();
      db.query
        .mockResolvedValueOnce([[{ id_usuario: 7, email: 'nuevo@gmail.com', activo: 1, email_verified: 1, tipo_usuario: 'ciudadano' }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]) // updateSocialAuth
        .mockResolvedValueOnce([[{ nombre: 'Lucía Fernández', id_institucion: null }]]) // getProfileData
        .mockResolvedValueOnce([[{ nombre: 'Lucía', apellido: 'Fernández', ciudad: null }]]); // ciudadanos

      const result = await authService.socialLogin({ provider: 'google', providerToken: 'valid.google.jwt' });

      expect(result.requiere_residencia).toBe(true);
      expect(result.accessToken).toBeUndefined();
    });

    test('el registro con Google usa el correo del proveedor, sin código de verificación', async () => {
      simularGoogle();
      const conn = createMockConnection();
      db.query.mockResolvedValueOnce([[]]); // findUserByEmail
      db.getConnection.mockResolvedValueOnce(conn);
      cityService.findActiveCity.mockResolvedValueOnce(3);

      const result = await authService.registerCitizen({ ...datosCiudadano, email: 'otro@correo.com' });

      expect(result.ciudad_activa).toBe(true);
      expect(conn.commit).toHaveBeenCalledTimes(1);
      const [sqlUsuario, paramsUsuario] = conn.query.mock.calls[0];
      expect(sqlUsuario).toMatch(/INSERT INTO usuarios/i);
      expect(paramsUsuario[0]).toBe('nuevo@gmail.com');
      expect(paramsUsuario[2]).toBe(1); // email verificado por el proveedor
      expect(paramsUsuario[5]).toBe('google');
      expect(emailService.enviarCodigoVerificacion).not.toHaveBeenCalled();
    });

    test('el registro con Google avisa si la cuenta ya existe', async () => {
      simularGoogle();
      db.query
        .mockResolvedValueOnce([[{ id_usuario: 7, email: 'nuevo@gmail.com', activo: 1, email_verified: 1, tipo_usuario: 'ciudadano' }]])
        .mockResolvedValueOnce([[{ ciudad: 'Paraná' }]]);

      await expect(authService.registerCitizen(datosCiudadano)).rejects.toMatchObject({
        status: 400,
        codigo: 'CUENTA_YA_REGISTRADA',
      });
      expect(db.getConnection).not.toHaveBeenCalled();
    });
  });

  describe('securityMiddleware (headers, CORS whitelist y rate limiting)', () => {
    test('agrega headers de seguridad esenciales', () => {
      const res = createMockRes();
      const next = jest.fn();

      securityHeaders({}, res, next);

      expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
      expect(res.headers['X-Frame-Options']).toBe('DENY');
      expect(res.headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
      expect(next).toHaveBeenCalledTimes(1);
    });

    test('CORS permite localhost en desarrollo y bloquea orígenes externos no autorizados', () => {
      const corsOptions = buildCorsOptions();

      corsOptions.origin('http://localhost:3000', (err, allowed) => {
        expect(err).toBeNull();
        expect(allowed).toBe(true);
      });

      corsOptions.origin('https://atacante.example', (err, allowed) => {
        expect(err).toBeNull();
        expect(allowed).toBe(false);
      });
    });

    test('createRateLimiter devuelve 429 con Retry-After al superar el límite', () => {
      const limiter = createRateLimiter({ windowMs: 60_000, max: 2, skipInTest: false });
      const next = jest.fn();

      limiter({ ip: '10.0.0.1' }, createMockRes(), next);
      limiter({ ip: '10.0.0.1' }, createMockRes(), next);
      expect(next).toHaveBeenCalledTimes(2);

      const resBlocked = createMockRes();
      limiter({ ip: '10.0.0.1' }, resBlocked, next);
      expect(resBlocked.statusCode).toBe(429);
      expect(resBlocked.body.codigo).toBe('RATE_LIMIT_EXCEEDED');
      expect(Number(resBlocked.headers['Retry-After'])).toBeGreaterThanOrEqual(1);
    });
  });

  describe('refreshToken y vigencia de sesión (ADMIN-01)', () => {
    test('permite renovar accessToken (24h) a una institución pendiente de verificación', async () => {
      const validRefresh = jwt.sign(
        { id: 60, email: 'pendiente@muni.gob.ar', role: 'institucion' },
        process.env.JWT_REFRESH_SECRET,
        { expiresIn: '7d' }
      );

      db.query
        .mockResolvedValueOnce([[{
          id: 9,
          token: validRefresh,
          id_usuario: 60,
          expires_at: new Date(Date.now() + 86400000),
        }]])
        .mockResolvedValueOnce([[{
          activo: 1,
          tipo_usuario: 'institucion',
          id_institucion: 33,
          institucion_verificada: 0,
          institucion_status: 'pending',
          fecha_rechazo: null,
        }]]);

      const newAccess = await authService.refreshToken(validRefresh);
      const decoded = jwt.decode(newAccess);

      expect(newAccess).toBeDefined();
      expect(decoded.role).toBe('institucion');
      expect(decoded.exp - decoded.iat).toBe(24 * 60 * 60);
    });

    test('inhabilita cuenta y revoca sesión si la institución rechazada superó la ventana de 7 días (403)', async () => {
      const validRefresh = jwt.sign(
        { id: 61, email: 'vencida@muni.gob.ar', role: 'institucion' },
        process.env.JWT_REFRESH_SECRET,
        { expiresIn: '7d' }
      );
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();

      db.query
        .mockResolvedValueOnce([[{
          id: 10,
          token: validRefresh,
          id_usuario: 61,
          expires_at: new Date(Date.now() + 86400000),
        }]])
        .mockResolvedValueOnce([[{
          activo: 1,
          tipo_usuario: 'institucion',
          id_institucion: 34,
          institucion_verificada: 0,
          institucion_status: 'rejected',
          fecha_rechazo: eightDaysAgo,
        }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]) // UserModel.setEstado(61, false)
        .mockResolvedValueOnce([{ affectedRows: 1 }]); // RefreshTokenModel.deleteByUserId(61)

      await expect(authService.refreshToken(validRefresh)).rejects.toMatchObject({
        status: 403,
        codigo: 'CUENTA_DESHABILITADA',
      });
    });
  });
});

