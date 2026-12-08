const nodemailer = require('nodemailer');
require('dotenv').config();

const parseBoolean = (value, defaultValue = false) => {
  if (typeof value !== 'string') return defaultValue;
  return value.toLowerCase() === 'true';
};

const createTransportConfig = () => {
  const hasSmtpConfig = !!(process.env.SMTP_HOST && process.env.SMTP_PORT);

  if (hasSmtpConfig) {
    return {
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT, 10),
      secure: parseBoolean(process.env.SMTP_SECURE, false),
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    };
  }

  // Fallback para desarrollo local con Gmail
  return {
    service: 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  };
};

const transporter = nodemailer.createTransport(createTransportConfig());

// Verificar conexión al iniciar (omitido en tests)
if (process.env.NODE_ENV !== 'test') {
  transporter.verify((err) => {
    if (err) {
      console.error('Error conectando al servicio de email:', err.message);
    } else {
      console.log('Servicio de email conectado correctamente');
    }
  });
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sendAndLog = async (mailOptions) => {
  const info = await transporter.sendMail(mailOptions);
  if (process.env.NODE_ENV !== 'test') {
    console.log('[EMAIL] Resultado SMTP:', {
      to: mailOptions.to,
      subject: mailOptions.subject,
      messageId: info?.messageId,
      accepted: info?.accepted,
      rejected: info?.rejected,
      response: info?.response,
    });
  }
  if (Array.isArray(info?.rejected) && info.rejected.length > 0) {
    const err = new Error('El servidor de correo rechazó el destinatario indicado.');
    err.status = 502;
    throw err;
  }
  return info;
};

const emailService = {
  async enviarCodigoVerificacion(email, code) {
    await sendAndLog({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'Tu código de verificación en ReportARG',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #005CE6; margin-bottom: 8px;">Código de verificación</h2>
          <p style="color: #334155; font-size: 14px;">Utilizá el siguiente código de 6 dígitos para verificar tu cuenta en ReportARG.</p>
          <div style="background: #f0f7ff; border: 1px solid #dbeafe; color: #005CE6; padding: 16px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; margin: 24px 0; border-radius: 10px;">
            ${escapeHtml(code)}
          </div>
          <p style="color: #64748b; font-size: 12px;">Si no solicitaste este código, ignorá este mensaje.</p>
          <p style="color: #64748b; font-size: 12px;">Este código expira en 15 minutos.</p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 11px;">ReportARG — Plataforma de Participación Ciudadana</p>
        </div>
      `,
    });
  },

  async enviarBienvenida(email, nombre) {
    await sendAndLog({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'Tu cuenta en ReportARG fue creada',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #005CE6; margin-bottom: 8px;">Hola ${escapeHtml(nombre)}</h2>
          <p style="color: #334155; font-size: 14px;">Tu cuenta en ReportARG fue creada exitosamente por un administrador.</p>
          <p style="color: #334155; font-size: 14px;">Ya podés ingresar al sistema con tu correo registrado.</p>
          <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}/login" style="display: inline-block; margin: 24px 0; padding: 12px 28px; background: #005CE6; color: #fff; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">
            Ingresar a ReportARG
          </a>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 11px;">ReportARG — Plataforma de Participación Ciudadana</p>
        </div>
      `,
    });
  },

  async enviarRechazoInstitucion(email, nombreInstitucion, motivo) {
    await sendAndLog({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'Actualización sobre la verificación de tu institución en ReportARG',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #005CE6; margin-bottom: 8px;">Hola, ${escapeHtml(nombreInstitucion)}</h2>
          <p style="color: #334155; font-size: 14px;">Lamentamos informarte que la verificación de tu institución no fue aprobada.</p>
          <div style="background: #fff8e1; border-left: 4px solid #f5c842; padding: 12px 16px; border-radius: 6px; margin: 16px 0;">
            <p style="margin: 0; font-size: 13px; color: #7a6000;"><strong>Motivo:</strong> ${escapeHtml(motivo)}</p>
          </div>
          <p style="color: #334155; font-size: 14px;">Si creés que hubo un error, podés corregir los datos ingresando a tu cuenta o responder este correo.</p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 11px;">ReportARG — Plataforma de Participación Ciudadana</p>
        </div>
      `,
    });
  },

  async enviarAprobacionInstitucion(email, nombreInstitucion) {
    await sendAndLog({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: '¡Tu institución fue verificada en ReportARG!',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #005CE6; margin-bottom: 8px;">¡Felicitaciones, ${escapeHtml(nombreInstitucion)}!</h2>
          <p style="color: #334155; font-size: 14px;">Tu institución fue verificada exitosamente en ReportARG.</p>
          <p style="color: #334155; font-size: 14px;">A partir de ahora podés gestionar reclamos, publicar comunicados oficiales y participar activamente en la plataforma.</p>
          <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}/login" style="display: inline-block; margin: 24px 0; padding: 12px 28px; background: #005CE6; color: #fff; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">
            Ingresar a ReportARG
          </a>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 11px;">ReportARG — Plataforma de Participación Ciudadana</p>
        </div>
      `,
    });
  },

  async enviarRecuperacionPassword(email, token) {
    const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${encodeURIComponent(token)}`;

    await sendAndLog({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'Recuperar contraseña en ReportARG',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #005CE6; margin-bottom: 8px;">Recuperación de contraseña</h2>
          <p style="color: #334155; font-size: 14px;">Recibimos una solicitud para restablecer tu contraseña.</p>
          <p style="color: #334155; font-size: 14px;">Hacé clic en el botón para continuar:</p>
          <a href="${resetUrl}" style="display: inline-block; margin: 24px 0; padding: 12px 28px; background: #005CE6; color: #fff; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">
            Restablecer contraseña
          </a>
          <p style="color: #64748b; font-size: 12px;">Si no solicitaste este cambio, podés ignorar este correo.</p>
          <p style="color: #64748b; font-size: 12px;">Este enlace expira en 30 minutos.</p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 11px;">ReportARG — Plataforma de Participación Ciudadana</p>
        </div>
      `,
    });
  },
};

module.exports = emailService;
