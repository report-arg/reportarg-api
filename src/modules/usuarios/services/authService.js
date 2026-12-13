const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const emailService = require('../../../services/emailService');
const cityService = require('../../../services/ciudadService');
const UserModel = require('../models/usuarioModel');
const RefreshTokenModel = require('../models/refreshTokenModel');
const CiudadanoModel = require('../models/ciudadanoModel');
const InstitutionModel = require('../../instituciones/institucionModel');
const NotificationService = require('../../notificaciones/notificacionService');
const db = require('../../../config/db'); // Solo para connection.beginTransaction
const { ROLES, normalizeRole, getCanonicalRole } = require('../../../constants/roles');
const { BUSINESS_RULES } = require('../../../constants/businessRules');

const OTP_EXPIRATION_MINUTES = 15;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const ACCESS_TOKEN_EXPIRATION = process.env.JWT_ACCESS_EXPIRES_IN || '24h';
const REFRESH_TOKEN_EXPIRATION_DAYS = 7;
const RESET_TOKEN_EXPIRATION = '30m';
const ALLOWED_SOCIAL_PROVIDERS = new Set(['google', 'facebook']);
const otpFailedAttempts = new Map();

const generateOTP = () => crypto.randomInt(100000, 1000000).toString();
const getOtpExpirationDate = () => new Date(Date.now() + OTP_EXPIRATION_MINUTES * 60 * 1000);
const resolveUserId = (user) => user.id_usuario || user.id;
const getPasswordFingerprint = (passwordHash) =>
  crypto.createHash('sha256').update(String(passwordHash || '')).digest('hex').slice(0, 16);

function separarNombre(completo, nombre, apellido) {
  const partes = String(completo || '').trim().split(/\s+/).filter(Boolean);
  return {
    nombre: String(nombre || partes[0] || '').trim(),
    apellido: String(apellido || partes.slice(1).join(' ')).trim(),
  };
}

function throwError(status, message, codigo = undefined) {
  const err = new Error(message);
  err.status = status;
  if (codigo) err.codigo = codigo;
  throw err;
}

const authService = {
  async findUserByEmail(email) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) return null;
    return await UserModel.findByEmail(cleanEmail);
  },

  async resolveUserRole(userId, defaultRole) {
    const raw = defaultRole ? String(defaultRole).trim().toLowerCase() : '';
    if (raw === 'admin') return ROLES.ADMIN;
    if (raw === 'institucion' || raw === 'institution') return ROLES.INSTITUCION;
    if (raw === 'ciudadano' || raw === 'citizen') return ROLES.CIUDADANO;

    const institution = await InstitutionModel.getByUserId(userId);
    if (institution) return ROLES.INSTITUCION;

    const citizen = await CiudadanoModel.getByUserId(userId);
    if (citizen) return ROLES.CIUDADANO;

    return ROLES.CIUDADANO;
  },

  /**
   * Valida criptográfica o remotamente la identidad del usuario contra el proveedor OAuth externo
   * antes de emitir credenciales locales. Nunca confía en email/nombre enviados por el cliente.
   */
  async verifyExternalProviderIdentity({ provider, providerToken, idToken, accessToken }) {
    const normalizedProvider = String(provider || '').trim().toLowerCase();
    if (!ALLOWED_SOCIAL_PROVIDERS.has(normalizedProvider)) {
      throwError(400, 'Proveedor de autenticación externo no soportado', 'PROVEEDOR_NO_SOPORTADO');
    }

    const tokenToVerify = idToken || providerToken || accessToken;
    if (!tokenToVerify || typeof tokenToVerify !== 'string' || !tokenToVerify.trim()) {
      throwError(401, 'Se requiere un token válido del proveedor externo para verificar la identidad', 'TOKEN_PROVEEDOR_REQUERIDO');
    }

    const cleanToken = tokenToVerify.trim();

    if (normalizedProvider === 'google') {
      const expectedClientId = process.env.GOOGLE_CLIENT_ID;
      if (!expectedClientId) {
        throwError(500, 'El inicio de sesión con Google no está configurado en el servidor', 'PROVEEDOR_NO_CONFIGURADO');
      }

      const pedirAGoogle = async (url, options = { method: 'GET' }) => {
        let response;
        try {
          response = await fetch(url, options);
        } catch (_) {
          throwError(502, 'No se pudo contactar al proveedor de identidad Google');
        }
        if (!response || !response.ok) {
          throwError(401, 'Token de Google inválido o expirado', 'TOKEN_PROVEEDOR_INVALIDO');
        }
        return response.json();
      };

      const validarDestinatario = (aud) => {
        if (aud !== expectedClientId) {
          throwError(401, 'El token de Google no corresponde a esta aplicación', 'TOKEN_PROVEEDOR_INVALIDO');
        }
      };

      const isJwtIdToken = Boolean(idToken) || cleanToken.split('.').length === 3;
      let profile;
      if (isJwtIdToken) {
        profile = await pedirAGoogle(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanToken)}`);
        validarDestinatario(profile?.aud);
      } else {
        // /userinfo no informa para qué aplicación se emitió el token: se valida antes con tokeninfo
        const info = await pedirAGoogle(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(cleanToken)}`);
        validarDestinatario(info?.aud);
        profile = await pedirAGoogle('https://www.googleapis.com/oauth2/v3/userinfo', {
          method: 'GET',
          headers: { Authorization: `Bearer ${cleanToken}` },
        });
      }

      const emailVerified = profile?.email_verified === true || profile?.email_verified === 'true';
      if (!profile?.email || !emailVerified) {
        throwError(401, 'La cuenta de Google no posee un correo electrónico verificado válido', 'IDENTIDAD_EXTERNA_INVALIDA');
      }

      const email = String(profile.email).trim().toLowerCase();
      const name = profile.name ? String(profile.name).trim() : email;
      return {
        provider: 'google',
        providerAccountId: String(profile.sub || profile.id || ''),
        email,
        fallbackEmail: null,
        name,
        ...separarNombre(name, profile.given_name, profile.family_name),
      };
    }

    if (normalizedProvider === 'facebook') {
      const expectedAppId = process.env.FACEBOOK_CLIENT_ID;
      if (!expectedAppId) {
        throwError(500, 'El inicio de sesión con Facebook no está configurado en el servidor', 'PROVEEDOR_NO_CONFIGURADO');
      }

      const pedirAFacebook = async (path) => {
        let response;
        try {
          response = await fetch(`https://graph.facebook.com/${path}access_token=${encodeURIComponent(cleanToken)}`, { method: 'GET' });
        } catch (_) {
          throwError(502, 'No se pudo contactar al proveedor de identidad Facebook');
        }
        if (!response || !response.ok) {
          throwError(401, 'Token de Facebook inválido o expirado', 'TOKEN_PROVEEDOR_INVALIDO');
        }
        const data = await response.json();
        if (!data || data.error || !data.id) {
          throwError(401, 'Token de Facebook inválido o expirado', 'TOKEN_PROVEEDOR_INVALIDO');
        }
        return data;
      };

      const app = await pedirAFacebook('app?');
      if (String(app.id) !== String(expectedAppId)) {
        throwError(401, 'El token de Facebook no corresponde a esta aplicación', 'TOKEN_PROVEEDOR_INVALIDO');
      }

      const profile = await pedirAFacebook('me?fields=id,name,first_name,last_name,email&');
      const email = profile.email ? String(profile.email).trim().toLowerCase() : null;
      // Cuentas creadas antes de pedir el correo a Facebook quedaron con este identificador
      const fallbackEmail = `facebook-${String(profile.id).trim()}@reportarg.social`;
      const name = profile.name ? String(profile.name).trim() : (email || fallbackEmail);

      return {
        provider: 'facebook',
        providerAccountId: String(profile.id).trim(),
        email,
        fallbackEmail,
        name,
        ...separarNombre(name, profile.first_name, profile.last_name),
      };
    }

    throwError(400, 'Proveedor de autenticación externo no soportado', 'PROVEEDOR_NO_SOPORTADO');
  },

  async findSocialUser(identity) {
    const porCorreo = identity.email ? await this.findUserByEmail(identity.email) : null;
    if (porCorreo) return porCorreo;
    return identity.fallbackEmail ? this.findUserByEmail(identity.fallbackEmail) : null;
  },

  // Valida el alta con Google/Facebook: el correo sale siempre del proveedor, nunca del formulario
  async verificarAltaSocial(social) {
    const identity = await this.verifyExternalProviderIdentity({
      provider: social.provider,
      providerToken: social.providerToken,
      idToken: social.idToken,
      accessToken: social.accessToken,
    });
    if (!identity.email) {
      throwError(
        400,
        'Tu cuenta de Facebook no comparte un correo electrónico. Registrate con correo y contraseña.',
        'CORREO_NO_COMPARTIDO'
      );
    }
    return identity;
  },

  async notificarInstitucionPendiente(userId) {
    try {
      const [instRows] = await db.query(
        'SELECT id_institucion, nombre, ciudad FROM instituciones WHERE id_usuario = ? LIMIT 1',
        [userId]
      );
      const inst = instRows?.[0];
      if (inst) {
        await NotificationService.notificarInstitucionRegistrada({
          idInstitucion: inst.id_institucion,
          nombreInstitucion: inst.nombre,
          ciudadNombre: inst.ciudad,
          actorId: userId,
        });
      }
    } catch (_) {}
  },

  createTokens(userId, email, role) {
    const normalizedRole = normalizeRole(role);
    const accessToken = jwt.sign(
      { id: userId, email, role: normalizedRole },
      process.env.JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    );
    const refreshToken = jwt.sign(
      { id: userId, email, role: normalizedRole },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: `${REFRESH_TOKEN_EXPIRATION_DAYS}d` }
    );
    return { accessToken, refreshToken };
  },

  async saveRefreshToken(refreshToken, userId, userType) {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRATION_DAYS);
    const normalizedUserType = normalizeRole(userType);
    await RefreshTokenModel.create({
      token: refreshToken,
      id_usuario: userId,
      user_type: normalizedUserType,
      expires_at: expiresAt
    });
  },

  async forgotPassword(email) {
    const user = await this.findUserByEmail(email);
    if (!user) throwError(404, 'No existe una cuenta registrada con ese correo');
    if (!user.activo) throwError(403, 'La cuenta está deshabilitada', 'CUENTA_DESHABILITADA');
    if (!user.email_verified) {
      throwError(
        403,
        'Debés verificar tu correo electrónico antes de restablecer tu contraseña.',
        'EMAIL_NO_VERIFICADO'
      );
    }

    const resetSecret = process.env.JWT_RESET_SECRET || process.env.JWT_SECRET;
    if (!resetSecret) throwError(500, 'Configuración de seguridad incompleta para recuperación de contraseña');

    const token = jwt.sign(
      {
        email: user.email,
        purpose: 'password-reset',
        pwdFp: getPasswordFingerprint(user.password),
      },
      resetSecret,
      { expiresIn: RESET_TOKEN_EXPIRATION }
    );

    await emailService.enviarRecuperacionPassword(user.email, token);
  },

  async resetPassword(token, newPassword) {
    const resetSecret = process.env.JWT_RESET_SECRET || process.env.JWT_SECRET;
    if (!resetSecret) throwError(500, 'Configuración de seguridad incompleta para recuperación de contraseña');

    let payload;
    try {
      payload = jwt.verify(token, resetSecret);
    } catch (error) {
      if (error.name === 'TokenExpiredError') throwError(400, 'El enlace de recuperación expiró');
      if (error.name === 'JsonWebTokenError') throwError(400, 'Token inválido');
      throw error;
    }

    if (payload.purpose !== 'password-reset' || !payload.email) {
      throwError(400, 'Token inválido');
    }

    const user = await this.findUserByEmail(payload.email);
    if (!user) throwError(404, 'Usuario no encontrado');
    if (!user.activo) throwError(403, 'La cuenta está deshabilitada', 'CUENTA_DESHABILITADA');
    if (!user.email_verified) {
      throwError(
        403,
        'Debés verificar tu correo electrónico antes de restablecer tu contraseña.',
        'EMAIL_NO_VERIFICADO'
      );
    }

    // Invalida el enlace automáticamente tras un cambio exitoso de contraseña (token de un solo uso)
    if (payload.pwdFp && payload.pwdFp !== getPasswordFingerprint(user.password)) {
      throwError(400, 'Este enlace de recuperación ya fue utilizado o expiró');
    }

    const userId = resolveUserId(user);
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await UserModel.updatePassword(userId, hashedPassword);
    await RefreshTokenModel.deleteByUserId(userId);
  },

  async registerCitizen({ nombre, apellido, email, password, provincia, ciudad, zona, social }) {
    const identity = social ? await this.verificarAltaSocial(social) : null;
    const nombreClean = String(nombre || '').trim();
    const apellidoClean = String(apellido || '').trim();
    let emailClean = identity ? identity.email : String(email || '').trim();
    const provinciaClean = String(provincia || '').trim();
    const ciudadClean = String(ciudad || '').trim();
    const zonaClean = zona ? String(zona).trim() || null : null;

    if (!nombreClean || !apellidoClean || !emailClean || (!identity && !password) || !provinciaClean || !ciudadClean) {
      throwError(400, 'Todos los datos obligatorios de registro y residencia son requeridos');
    }

    const existingUser = identity
      ? await this.findSocialUser(identity)
      : await this.findUserByEmail(emailClean);
    const isUnverifiedDraft =
      existingUser &&
      Boolean(existingUser.activo) &&
      (existingUser.email_verified === 0 || existingUser.email_verified === false);

    // Una cuenta social sin residencia se completa; cualquier otra cuenta existente debe iniciar sesión
    let completaResidencia = false;
    if (existingUser && !isUnverifiedDraft) {
      if (!identity) throwError(400, 'El email ya está registrado');
      if (!existingUser.activo) throwError(403, 'Cuenta deshabilitada', 'CUENTA_DESHABILITADA');
      const perfil =
        getCanonicalRole(existingUser.tipo_usuario) === ROLES.CIUDADANO
          ? await CiudadanoModel.getByUserId(resolveUserId(existingUser))
          : undefined;
      if (perfil === undefined || perfil?.ciudad) {
        throwError(400, 'Ya tenés una cuenta con ese correo. Iniciá sesión.', 'CUENTA_YA_REGISTRADA');
      }
      completaResidencia = true;
      emailClean = existingUser.email;
    }

    const hashedPassword = await bcrypt.hash(identity ? crypto.randomBytes(32).toString('hex') : password, 10);
    const otp = identity ? null : generateOTP();
    const expiresAt = identity ? null : getOtpExpirationDate();

    const connection = await db.getConnection();
    await connection.beginTransaction();

    try {
      const idCiudadActiva = await cityService.findActiveCity(ciudadClean, provinciaClean, connection);

      if (!idCiudadActiva) {
        const existeEnPadron = await cityService.existsCity(ciudadClean, provinciaClean, connection);
        if (!existeEnPadron) {
          throwError(
            400,
            'La ciudad seleccionada no existe o no es válida para la provincia indicada.',
            'CIUDAD_INEXISTENTE'
          );
        }
      }

      let userId;
      if (completaResidencia) {
        userId = resolveUserId(existingUser);
        await connection.query('UPDATE usuarios SET id_ciudad = ? WHERE id_usuario = ?', [idCiudadActiva || null, userId]);
      } else if (isUnverifiedDraft) {
        userId = resolveUserId(existingUser);
        const [updateResult] = await connection.query(
          `UPDATE usuarios
           SET password = ?, verification_code = ?, verification_expires = ?,
               id_ciudad = ?, tipo_usuario = ?
           WHERE id_usuario = ? AND email_verified = 0 AND activo = 1`,
          [hashedPassword, otp, expiresAt, idCiudadActiva || null, ROLES.CIUDADANO, userId]
        );
        if (!updateResult || updateResult.affectedRows !== 1) {
          throwError(400, 'El email ya está registrado');
        }
        await connection.query('DELETE FROM instituciones WHERE id_usuario = ?', [userId]);
        await connection.query('DELETE FROM ciudadanos WHERE id_usuario = ?', [userId]);
      } else {
        userId = await UserModel.createAuthUser(connection, {
          email: emailClean,
          password: hashedPassword,
          email_verified: Boolean(identity),
          verification_code: otp,
          verification_expires: expiresAt,
          auth_provider: identity ? identity.provider : 'local',
          activo: true,
          id_ciudad: idCiudadActiva || null,
          tipo_usuario: ROLES.CIUDADANO
        });
      }

      if (identity && isUnverifiedDraft) {
        await connection.query(
          'UPDATE usuarios SET email_verified = 1, auth_provider = ? WHERE id_usuario = ?',
          [identity.provider, userId]
        );
      }

      let perfilActualizado = false;
      if (completaResidencia) {
        const [perfilResult] = await connection.query(
          'UPDATE ciudadanos SET nombre = ?, apellido = ?, provincia = ?, ciudad = ?, zona = ? WHERE id_usuario = ?',
          [nombreClean, apellidoClean, provinciaClean, ciudadClean, zonaClean, userId]
        );
        perfilActualizado = Boolean(perfilResult?.affectedRows);
      }
      if (!perfilActualizado) {
        await CiudadanoModel.create(connection, {
          id_usuario: userId,
          nombre: nombreClean,
          apellido: apellidoClean,
          provincia: provinciaClean,
          ciudad: ciudadClean,
          zona: zonaClean
        });
      }

      // Enviar el código antes de confirmar la transacción: si falla SMTP se hace rollback limpio
      if (!identity) await emailService.enviarCodigoVerificacion(emailClean, otp);
      await connection.commit();
      otpFailedAttempts.delete(emailClean.toLowerCase());

      return {
        id_usuario: userId,
        id_ciudad: idCiudadActiva || null,
        ciudad_activa: Boolean(idCiudadActiva),
        ciudad_residencia: {
          id: idCiudadActiva || null,
          nombre: ciudadClean,
          provincia: provinciaClean,
          activa: Boolean(idCiudadActiva),
        },
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },

  async registerInstitution({ contactName, email, password, institutionName, cuit, institutionType, phone, provincia, ciudad, zona, address, social }) {
    const identity = social ? await this.verificarAltaSocial(social) : null;
    const emailClean = identity ? identity.email : String(email || '').trim();
    const existingUser = identity
      ? await this.findSocialUser(identity)
      : await this.findUserByEmail(emailClean);
    const isUnverifiedDraft =
      existingUser &&
      Boolean(existingUser.activo) &&
      (existingUser.email_verified === 0 || existingUser.email_verified === false);
    if (existingUser && !isUnverifiedDraft) {
      if (identity) throwError(400, 'Ya tenés una cuenta con ese correo. Iniciá sesión.', 'CUENTA_YA_REGISTRADA');
      throwError(400, 'El email ya está registrado');
    }

    const cuitClean = cuit ? String(cuit).trim() : null;
    if (cuitClean) {
      const existingCuit = await InstitutionModel.findByCuit(cuitClean, {
        excludeUserId: isUnverifiedDraft ? resolveUserId(existingUser) : null,
      });
      if (existingCuit) {
        throwError(409, 'Ya existe una institución registrada con ese CUIT.', 'CUIT_DUPLICADO');
      }
    }

    const hashedPassword = await bcrypt.hash(identity ? crypto.randomBytes(32).toString('hex') : password, 10);
    const otp = identity ? null : generateOTP();
    const expiresAt = identity ? null : getOtpExpirationDate();

    const connection = await db.getConnection();
    await connection.beginTransaction();

    try {
      const ciudadRes = await cityService.findOrCreateCity(ciudad, provincia, connection);

      if (!ciudadRes || !ciudadRes.id_ciudad) {
        throwError(
          400,
          'La ciudad o localidad indicada no pertenece al padrón oficial para la provincia seleccionada.',
          'CIUDAD_INEXISTENTE'
        );
      }

      const zonaClean = zona ? String(zona).trim() || null : null;
      const idCiudadAsignada = ciudadRes.id_ciudad;

      let userId;
      if (isUnverifiedDraft) {
        userId = resolveUserId(existingUser);
        const [updateResult] = await connection.query(
          `UPDATE usuarios
           SET password = ?, verification_code = ?, verification_expires = ?,
               id_ciudad = ?, tipo_usuario = ?
           WHERE id_usuario = ? AND email_verified = 0 AND activo = 1`,
          [hashedPassword, otp, expiresAt, idCiudadAsignada, ROLES.INSTITUCION, userId]
        );
        if (!updateResult || updateResult.affectedRows !== 1) {
          throwError(400, 'El email ya está registrado');
        }
        await connection.query('DELETE FROM ciudadanos WHERE id_usuario = ?', [userId]);
        await connection.query('DELETE FROM instituciones WHERE id_usuario = ?', [userId]);
      } else {
        userId = await UserModel.createAuthUser(connection, {
          email: emailClean,
          password: hashedPassword,
          email_verified: Boolean(identity),
          verification_code: otp,
          verification_expires: expiresAt,
          auth_provider: identity ? identity.provider : 'local',
          activo: true,
          id_ciudad: idCiudadAsignada,
          tipo_usuario: ROLES.INSTITUCION
        });
      }

      await InstitutionModel.create(connection, {
        id_usuario: userId,
        nombre: institutionName,
        tipo: institutionType,
        cuit: cuitClean,
        nombre_contacto: contactName ? String(contactName).trim() : null,
        telefono: phone ? String(phone).trim() : null,
        provincia,
        ciudad,
        zona: zonaClean,
        direccion: address,
        status: 'pending',
        id_ciudad: idCiudadAsignada
      });

      if (identity && isUnverifiedDraft) {
        await connection.query(
          'UPDATE usuarios SET email_verified = 1, auth_provider = ? WHERE id_usuario = ?',
          [identity.provider, userId]
        );
      }

      // Enviar el código antes de confirmar la transacción: si falla SMTP se hace rollback limpio
      if (!identity) await emailService.enviarCodigoVerificacion(emailClean, otp);
      await connection.commit();
      otpFailedAttempts.delete(emailClean.toLowerCase());
      // Sin paso de verificación de correo, se avisa a los administradores en el alta
      if (identity) await this.notificarInstitucionPendiente(userId);

      return {
        id_usuario: userId,
        id_ciudad: idCiudadAsignada,
        ciudad_activa: Boolean(ciudadRes.activa),
        ciudad_residencia: {
          id: idCiudadAsignada,
          nombre: ciudadRes.nombre || ciudad,
          provincia: ciudadRes.provincia || provincia,
          activa: Boolean(ciudadRes.activa),
        },
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },

  async verifyEmail(email, code) {
    const emailKey = String(email || '').trim().toLowerCase();
    const user = await this.findUserByEmail(emailKey);
    if (!user) throwError(404, 'Usuario no encontrado');
    if (user.email_verified) throwError(400, 'El email ya está verificado');

    const userId = resolveUserId(user);
    if (!user.verification_code || !user.verification_expires) {
      throwError(400, 'No hay un código activo. Solicitá uno nuevo.');
    }
    if (new Date() > new Date(user.verification_expires)) {
      otpFailedAttempts.delete(emailKey);
      throwError(400, 'El código ha expirado');
    }

    if (String(user.verification_code) !== String(code)) {
      const attempts = (otpFailedAttempts.get(emailKey) || 0) + 1;
      if (attempts >= OTP_MAX_FAILED_ATTEMPTS) {
        otpFailedAttempts.delete(emailKey);
        await UserModel.updateVerification(userId, {
          email_verified: false,
          verification_code: null,
          verification_expires: null,
        });
        throwError(429, 'Superaste el máximo de intentos fallidos. Solicitá un nuevo código.');
      }
      otpFailedAttempts.set(emailKey, attempts);
      throwError(400, 'Código inválido');
    }

    otpFailedAttempts.delete(emailKey);
    await UserModel.updateVerification(userId, {
      email_verified: true,
      verification_code: null,
      verification_expires: null
    });

    // Si corresponde a una institución, notificar a los administradores activos que hay una solicitud pendiente
    await this.notificarInstitucionPendiente(userId);
  },

  async resendCode(email) {
    const emailClean = String(email || '').trim();
    const user = await this.findUserByEmail(emailClean);
    if (!user) throwError(404, 'Usuario no encontrado');
    if (user.email_verified) throwError(400, 'El email ya está verificado');

    const otp = generateOTP();
    const expiresAt = getOtpExpirationDate();
    const userId = resolveUserId(user);

    // Enviar primero el correo; si falla SMTP no sobrescribe el código anterior en BD
    await emailService.enviarCodigoVerificacion(emailClean, otp);

    await UserModel.updateVerification(userId, {
      email_verified: false,
      verification_code: otp,
      verification_expires: expiresAt
    });
    otpFailedAttempts.delete(emailClean.toLowerCase());
  },

  async login(email, password) {
    if (!email || !password) {
      throwError(400, 'Email y contraseña son requeridos');
    }

    const user = await this.findUserByEmail(String(email).trim());
    if (!user) throwError(401, 'Credenciales inválidas');

    // Validar contraseña ANTES de exponer estado de cuenta (evita enumeración/reenvío no autorizado)
    const isMatch = user.password ? await bcrypt.compare(password, user.password) : false;
    if (!isMatch) throwError(401, 'Credenciales inválidas');

    if (!user.activo) throwError(403, 'Cuenta deshabilitada', 'CUENTA_DESHABILITADA');
    if (!user.email_verified) {
      throwError(403, 'Debes verificar tu cuenta antes de iniciar sesión', 'EMAIL_NO_VERIFICADO');
    }

    const canonicalDbRole = getCanonicalRole(user.tipo_usuario);
    if (!canonicalDbRole) {
      throwError(403, 'El rol asignado a la cuenta no es válido', 'ROL_NO_AUTORIZADO');
    }

    const userId = resolveUserId(user);
    let userType = await this.resolveUserRole(userId, user.tipo_usuario);
    const perfilRow = await UserModel.getProfileData(userId);

    if (perfilRow?.id_institucion && userType !== ROLES.ADMIN) {
      userType = ROLES.INSTITUCION;
    }

    // Regla ADMIN-01: si la institución fue rechazada y superó la ventana de gracia de 7 días, inhabilitar cuenta
    if (
      perfilRow?.id_institucion &&
      perfilRow.institucion_status === 'rejected' &&
      perfilRow.fecha_rechazo
    ) {
      const elapsedMs = Date.now() - new Date(perfilRow.fecha_rechazo).getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      if (Number.isFinite(elapsedMs) && elapsedMs > sevenDaysMs) {
        await UserModel.setEstado(userId, false);
        await RefreshTokenModel.deleteByUserId(userId);
        throwError(
          403,
          'El plazo de 7 días tras el rechazo de la solicitud institucional ha expirado y la cuenta fue cerrada.',
          'CUENTA_DESHABILITADA'
        );
      }
    }

    const { accessToken, refreshToken } = this.createTokens(userId, user.email, userType);
    await this.saveRefreshToken(refreshToken, userId, userType);

    const institucionVerificada = perfilRow?.id_institucion
      ? Number(perfilRow.institucion_verificada) === 1
      : false;

    const ciudadActiva =
      perfilRow?.ciudad_activa !== undefined && perfilRow?.ciudad_activa !== null
        ? Number(perfilRow.ciudad_activa) === 1
        : Boolean(user.id_ciudad);

    return {
      accessToken,
      refreshToken,
      user: {
        id: userId,
        email: user.email,
        role: userType,
        nombre: perfilRow?.nombre || null,
        foto: perfilRow?.foto || null,
        email_verified: user.email_verified,
        id_ciudad: user.id_ciudad || null,
        ciudad_activa: ciudadActiva,
        id_institucion: perfilRow?.id_institucion || null,
        institucion_verificada: institucionVerificada,
        institucion_status: perfilRow?.institucion_status || null,
        motivo_rechazo: perfilRow?.motivo_rechazo || null,
        fecha_rechazo: perfilRow?.fecha_rechazo || null,
      }
    };
  },

  async socialLogin(payloadOrEmail, providerArg, nameArg, tokenArg) {
    const payload = typeof payloadOrEmail === 'object' && payloadOrEmail !== null
      ? payloadOrEmail
      : {
          email: payloadOrEmail,
          provider: providerArg,
          name: nameArg,
          providerToken: tokenArg,
        };

    const verifiedIdentity = await this.verifyExternalProviderIdentity({
      provider: payload.provider,
      providerToken: payload.providerToken,
      idToken: payload.idToken,
      accessToken: payload.accessToken,
    });

    // Si el cliente envió un email explícito y no coincide con el verificado por el proveedor, rechazar
    if (
      payload.email &&
      verifiedIdentity.email &&
      String(payload.email).trim().toLowerCase() !== verifiedIdentity.email
    ) {
      throwError(
        401,
        'La identidad enviada por el cliente no coincide con la validada por el proveedor externo',
        'IDENTIDAD_EXTERNA_INVALIDA'
      );
    }

    let user = await this.findSocialUser(verifiedIdentity);

    // Iniciar sesión nunca crea cuentas: el registro se hace desde las pantallas de registro
    if (!user) {
      throwError(404, 'No tenés cuenta. Primero registrate.', 'CUENTA_NO_REGISTRADA');
    }

    const verifiedEmail = String(user.email || verifiedIdentity.email).trim().toLowerCase();
    const verifiedName = verifiedIdentity.name;
    const normalizedProvider = verifiedIdentity.provider;

    // Un usuario inhabilitado NUNCA puede iniciar sesión ni reactivarse mediante proveedor social
    if (!user.activo) {
      throwError(403, 'Cuenta deshabilitada', 'CUENTA_DESHABILITADA');
    }

    const canonicalRole = getCanonicalRole(user.tipo_usuario);
    if (!canonicalRole) {
      throwError(403, 'El rol asignado a la cuenta no es válido', 'ROL_NO_AUTORIZADO');
    }

    if (!user.email_verified) {
      // Previene pre-account takeover: invalida contraseña y OTP de un borrador local no verificado
      const randomPassword = crypto.randomBytes(32).toString('hex');
      const hashedPassword = await bcrypt.hash(randomPassword, 10);
      await UserModel.claimUnverifiedSocialAuth(resolveUserId(user), {
        password: hashedPassword,
        auth_provider: normalizedProvider,
      });
      otpFailedAttempts.delete(verifiedEmail);
    } else {
      await UserModel.updateSocialAuth(resolveUserId(user), {
        email_verified: true,
        auth_provider: normalizedProvider,
      });
    }

    const userId = resolveUserId(user);
    let userType = await this.resolveUserRole(userId, user.tipo_usuario);
    const perfilRow = await UserModel.getProfileData(userId);

    if (perfilRow?.id_institucion && userType !== ROLES.ADMIN) {
      userType = ROLES.INSTITUCION;
    }

    // Regla ADMIN-01: si la institución fue rechazada y superó la ventana de gracia de 7 días, inhabilitar cuenta
    if (
      perfilRow?.id_institucion &&
      perfilRow.institucion_status === 'rejected' &&
      perfilRow.fecha_rechazo
    ) {
      const elapsedMs = Date.now() - new Date(perfilRow.fecha_rechazo).getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      if (Number.isFinite(elapsedMs) && elapsedMs > sevenDaysMs) {
        await UserModel.setEstado(userId, false);
        await RefreshTokenModel.deleteByUserId(userId);
        throwError(
          403,
          'El plazo de 7 días tras el rechazo de la solicitud institucional ha expirado y la cuenta fue cerrada.',
          'CUENTA_DESHABILITADA'
        );
      }
    }

    // Cuentas sociales creadas sin residencia: se completa antes de emitir la sesión
    if (userType === ROLES.CIUDADANO) {
      const ciudadano = await CiudadanoModel.getByUserId(userId);
      if (!ciudadano?.ciudad) {
        return {
          requiere_residencia: true,
          user: {
            email: verifiedEmail,
            nombre: ciudadano?.nombre || verifiedIdentity.nombre,
            apellido: ciudadano?.apellido || verifiedIdentity.apellido,
            role: userType,
          },
        };
      }
    }

    const { accessToken, refreshToken } = this.createTokens(userId, verifiedEmail, userType);
    await this.saveRefreshToken(refreshToken, userId, userType);

    const institucionVerificada = perfilRow?.id_institucion
      ? Number(perfilRow.institucion_verificada) === 1
      : false;

    return {
      accessToken,
      refreshToken,
      user: {
        id: userId,
        email: verifiedEmail,
        name: perfilRow?.nombre || verifiedName,
        nombre: perfilRow?.nombre || verifiedName,
        foto: perfilRow?.foto || null,
        role: userType,
        email_verified: true,
        id_ciudad: user.id_ciudad || null,
        ciudad_activa:
          perfilRow?.ciudad_activa !== undefined && perfilRow?.ciudad_activa !== null
            ? Number(perfilRow.ciudad_activa) === 1
            : Boolean(user.id_ciudad),
        id_institucion: perfilRow?.id_institucion || null,
        institucion_verificada: institucionVerificada,
        institucion_status: perfilRow?.institucion_status || null,
        motivo_rechazo: perfilRow?.motivo_rechazo || null,
        fecha_rechazo: perfilRow?.fecha_rechazo || null,
      }
    };
  },

  async refreshToken(token) {
    const dbToken = await RefreshTokenModel.findByToken(token);
    if (!dbToken) throwError(403, 'Refresh token inválido');

    if (new Date() > new Date(dbToken.expires_at)) {
      await RefreshTokenModel.deleteById(dbToken.id);
      throwError(403, 'Refresh token expirado');
    }

    try {
      const user = jwt.verify(token, process.env.JWT_REFRESH_SECRET);

      // Verificar que el usuario exista, esté activo y conserve un rol válido en la BD
      const [rows] = await db.query(
        `SELECT u.activo, u.tipo_usuario, i.id_institucion,
                i.verificada AS institucion_verificada,
                i.status AS institucion_status,
                i.fecha_rechazo
         FROM usuarios u
         LEFT JOIN instituciones i ON i.id_usuario = u.id_usuario
         WHERE u.id_usuario = ?`,
        [user.id]
      );
      const userDb = rows && rows[0];
      if (!userDb || !userDb.activo) {
        await RefreshTokenModel.deleteByUserId(user.id);
        throwError(403, 'Cuenta deshabilitada', 'CUENTA_DESHABILITADA');
      }

      const canonicalDbRole = getCanonicalRole(userDb.tipo_usuario);
      if (!canonicalDbRole) {
        await RefreshTokenModel.deleteByUserId(user.id);
        throwError(403, 'El rol asignado a la cuenta ya no es válido', 'ROL_NO_AUTORIZADO');
      }

      let roleActual = await this.resolveUserRole(user.id, userDb.tipo_usuario);
      if (userDb.id_institucion && roleActual !== ROLES.ADMIN) {
        roleActual = ROLES.INSTITUCION;
      }

      // Si el rol de la cuenta cambió respecto al momento en que se emitió la sesión, revocar el refresh token
      const tokenRole = user.role ? normalizeRole(user.role) : null;
      if (tokenRole && tokenRole !== normalizeRole(roleActual)) {
        await RefreshTokenModel.deleteByUserId(user.id);
        throwError(403, 'Los permisos de la cuenta cambiaron. Iniciá sesión nuevamente.', 'ROL_NO_AUTORIZADO');
      }

      // Regla ADMIN-01: instituciones pendientes o rechazadas (< 7 días) conservan sesión para ver estado,
      // reenviar solicitud o convertirse a ciudadano; si expiró la ventana de 7 días tras rechazo, cerrar cuenta.
      if (
        roleActual === ROLES.INSTITUCION &&
        userDb.institucion_status === 'rejected' &&
        userDb.fecha_rechazo
      ) {
        const elapsedMs = Date.now() - new Date(userDb.fecha_rechazo).getTime();
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        if (Number.isFinite(elapsedMs) && elapsedMs > sevenDaysMs) {
          await UserModel.setEstado(user.id, false);
          await RefreshTokenModel.deleteByUserId(user.id);
          throwError(
            403,
            'El plazo de 7 días tras el rechazo de la solicitud institucional ha expirado y la cuenta fue cerrada.',
            'CUENTA_DESHABILITADA'
          );
        }
      }

      const newAccessToken = jwt.sign(
        { id: user.id, email: user.email, role: normalizeRole(roleActual) },
        process.env.JWT_SECRET,
        { expiresIn: ACCESS_TOKEN_EXPIRATION }
      );
      return newAccessToken;
    } catch (err) {
      if (err.status) throw err;
      throwError(403, 'Refresh token no válido');
    }
  },

  async logout(token) {
    if (token) {
      await RefreshTokenModel.deleteByToken(token);
    }
  },

  async getCiudadesInteres(userId, role) {
    if (normalizeRole(role) !== ROLES.CIUDADANO) {
      throwError(403, 'La gestión de ciudades de interés es exclusiva para ciudadanos', 'ROL_NO_AUTORIZADO');
    }

    const lista = await CiudadanoModel.getCiudadesInteres(userId);
    const inactivas = lista.filter((c) => !c.activa);

    return {
      ciudades: lista,
      maximo: BUSINESS_RULES.CITIZEN_MAX_INTEREST_CITIES,
      disponibles: Math.max(0, BUSINESS_RULES.CITIZEN_MAX_INTEREST_CITIES - lista.length),
      hay_ciudades_inactivas: inactivas.length > 0,
      ciudades_inactivas: inactivas,
    };
  },

  async addCiudadInteres(userId, role, idCiudadInput, idCiudadResidencia = null) {
    if (normalizeRole(role) !== ROLES.CIUDADANO) {
      throwError(403, 'La gestión de ciudades de interés es exclusiva para ciudadanos', 'ROL_NO_AUTORIZADO');
    }

    const idCiudad = Number(idCiudadInput);
    if (!idCiudad || !Number.isSafeInteger(idCiudad) || idCiudad <= 0) {
      throwError(400, 'Debés seleccionar una ciudad válida', 'CIUDAD_INVALIDA');
    }

    if (idCiudadResidencia && Number(idCiudadResidencia) === idCiudad) {
      throwError(400, 'No podés agregar tu propia ciudad de residencia como ciudad de interés', 'CIUDAD_ES_RESIDENCIA');
    }

    const ciudad = await cityService.getById(idCiudad);
    if (!ciudad) {
      throwError(400, 'La ciudad seleccionada no existe', 'CIUDAD_INEXISTENTE');
    }
    if (!ciudad.activa) {
      throwError(
        400,
        'La ciudad seleccionada no está activa y no cumple los requisitos de disponibilidad',
        'CIUDAD_INACTIVA'
      );
    }

    const perfilCiudadano = await CiudadanoModel.getByUserId(userId);
    if (
      perfilCiudadano?.ciudad &&
      perfilCiudadano?.provincia &&
      String(perfilCiudadano.ciudad).trim().toLowerCase() === String(ciudad.nombre).trim().toLowerCase() &&
      String(perfilCiudadano.provincia).trim().toLowerCase() === String(ciudad.provincia).trim().toLowerCase()
    ) {
      throwError(400, 'No podés agregar tu propia ciudad de residencia como ciudad de interés', 'CIUDAD_ES_RESIDENCIA');
    }

    const yaExiste = await CiudadanoModel.hasCiudadInteres(userId, idCiudad);
    if (yaExiste) {
      throwError(400, 'Esta ciudad ya forma parte de tus ciudades de interés', 'CIUDAD_YA_AGREGADA');
    }

    let agregada;
    try {
      agregada = await CiudadanoModel.addCiudadInteresConTope(
        userId,
        idCiudad,
        BUSINESS_RULES.CITIZEN_MAX_INTEREST_CITIES
      );
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        throwError(400, 'Esta ciudad ya forma parte de tus ciudades de interés', 'CIUDAD_YA_AGREGADA');
      }
      throw err;
    }
    if (!agregada) {
      throwError(
        400,
        `Solo podés guardar hasta ${BUSINESS_RULES.CITIZEN_MAX_INTEREST_CITIES} ciudades adicionales de interés`,
        'LIMITE_CIUDADES_INTERES'
      );
    }

    return await this.getCiudadesInteres(userId, role);
  },

  async removeCiudadInteres(userId, role, idCiudadInput) {
    if (normalizeRole(role) !== ROLES.CIUDADANO) {
      throwError(403, 'La gestión de ciudades de interés es exclusiva para ciudadanos', 'ROL_NO_AUTORIZADO');
    }

    const idCiudad = Number(idCiudadInput);
    if (!idCiudad || !Number.isSafeInteger(idCiudad) || idCiudad <= 0) {
      throwError(400, 'ID de ciudad inválido', 'CIUDAD_INVALIDA');
    }

    const eliminadas = await CiudadanoModel.removeCiudadInteres(userId, idCiudad);
    if (eliminadas === 0) {
      throwError(404, 'La ciudad indicada no se encuentra en tus ciudades de interés', 'CIUDAD_NO_ENCONTRADA');
    }

    return await this.getCiudadesInteres(userId, role);
  },

  async cambiarContextoCiudad(userId, role, idCiudadInput, idCiudadResidencia = null) {
    if (normalizeRole(role) !== ROLES.CIUDADANO) {
      throwError(403, 'El cambio de contexto territorial es exclusivo para ciudadanos', 'ROL_NO_AUTORIZADO');
    }

    const idCiudad = Number(idCiudadInput);
    if (!idCiudad || !Number.isSafeInteger(idCiudad) || idCiudad <= 0) {
      throwError(400, 'Debés seleccionar una ciudad válida', 'CIUDAD_INVALIDA');
    }

    const ciudad = await cityService.getById(idCiudad);
    if (!ciudad) {
      throwError(404, 'La ciudad seleccionada no existe', 'CIUDAD_INEXISTENTE');
    }
    if (!ciudad.activa) {
      throwError(
        400,
        `La ciudad ${ciudad.nombre} dejó de estar activa en ReportARG. Se bloquearon las operaciones en esta localidad.`,
        'CIUDAD_INACTIVA'
      );
    }

    const esResidencia = Boolean(idCiudadResidencia) && Number(idCiudadResidencia) === Number(ciudad.id);

    return {
      ciudad_seleccionada: {
        id: ciudad.id,
        nombre: ciudad.nombre,
        provincia: ciudad.provincia,
        activa: true,
      },
      es_residencia: esResidencia,
      es_visitante: !esResidencia,
      id_ciudad_residencia: idCiudadResidencia || null,
      permisos_escritura: esResidencia,
    };
  },

  async reenviarSolicitudInstitucion(userId, role, institucionVerificada, payload) {
    if (normalizeRole(role) !== ROLES.INSTITUCION) {
      throwError(403, 'Esta acción solo está disponible para cuentas institucionales', 'ROL_NO_AUTORIZADO');
    }
    if (institucionVerificada) {
      throwError(409, 'La institución ya se encuentra verificada', 'INSTITUCION_YA_VERIFICADA');
    }

    const { nombre, tipo, cuit, nombre_contacto, telefono, direccion, zona } = payload || {};
    if (!nombre || !String(nombre).trim()) {
      throwError(400, 'El nombre de la institución es obligatorio para actualizar la solicitud');
    }

    const resultado = await InstitutionModel.reenviarSolicitudPorUsuario(userId, {
      nombre,
      tipo,
      cuit,
      nombre_contacto,
      telefono,
      direccion,
      zona,
    });

    await NotificationService.notificarInstitucionRegistrada({
      idInstitucion: resultado?.id_institucion || null,
      nombreInstitucion: nombre,
      ciudadNombre: resultado?.ciudad || null,
      actorId: userId,
    });

    return resultado;
  },

  async convertirInstitucionACiudadano(userId, email, role, institucionVerificada, payload) {
    if (normalizeRole(role) !== ROLES.INSTITUCION) {
      throwError(403, 'Esta acción solo está disponible para cuentas institucionales no verificadas', 'ROL_NO_AUTORIZADO');
    }
    if (institucionVerificada) {
      throwError(409, 'No se puede convertir a ciudadano una institución que ya fue verificada', 'INSTITUCION_YA_VERIFICADA');
    }

    const { nombre, apellido, provincia, ciudad, zona } = payload || {};
    if (!nombre || !String(nombre).trim() || !apellido || !String(apellido).trim()) {
      throwError(400, 'Nombre y apellido son obligatorios para convertir la cuenta a ciudadano');
    }

    const perfilCiudadano = await InstitutionModel.convertirACiudadanoPorUsuario(userId, {
      nombre,
      apellido,
      provincia,
      ciudad,
      zona,
    });

    await RefreshTokenModel.deleteByUserId(userId);
    const { accessToken, refreshToken } = this.createTokens(userId, email, ROLES.CIUDADANO);
    await this.saveRefreshToken(refreshToken, userId, ROLES.CIUDADANO);

    return {
      accessToken,
      refreshToken,
      user: {
        id: userId,
        email,
        role: ROLES.CIUDADANO,
        nombre: perfilCiudadano.nombre,
        provincia: perfilCiudadano.provincia,
        ciudad: perfilCiudadano.ciudad,
        zona: perfilCiudadano.zona,
      },
    };
  },
};

module.exports = authService;
