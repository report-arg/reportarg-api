const mockSendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: mockSendMail,
    verify: jest.fn(),
  })),
}));

const nodemailer = require('nodemailer');
const emailService = require('../../src/services/emailService');
const initialTransportConfig = nodemailer.createTransport.mock.calls[0]?.[0];

describe('emailService — Brevo HTTP API y fallback SMTP', () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.BREVO_API_KEY;
    process.env.EMAIL_FROM = 'ReportARG <no-reply@reportarg.app>';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  test('configura timeouts explícitos en el transporter SMTP de nodemailer', () => {
    expect(initialTransportConfig).toEqual(
      expect.objectContaining({
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      })
    );
  });

  test('cuando BREVO_API_KEY está presente, envía el correo vía API HTTPS de Brevo sin usar SMTP', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test-123';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ messageId: '<brevo-msg-1>' }),
    });

    await emailService.enviarCodigoVerificacion('inst@viale.gob.ar', '123456');

    expect(mockSendMail).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(options.method).toBe('POST');
    expect(options.headers['api-key']).toBe('xkeysib-test-123');
    const body = JSON.parse(options.body);
    expect(body.sender).toEqual({ name: 'ReportARG', email: 'no-reply@reportarg.app' });
    expect(body.to).toEqual([{ email: 'inst@viale.gob.ar' }]);
    expect(body.subject).toContain('verificación');
    expect(body.htmlContent).toContain('123456');
  });

  test('si la API HTTP de Brevo devuelve error, lanza status 502 controlado', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test-123';
    process.env.EMAIL_FROM = 'no-reply@reportarg.app';
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Key not found' }),
    });

    await expect(
      emailService.enviarCodigoVerificacion('inst@viale.gob.ar', '654321')
    ).rejects.toMatchObject({ status: 502 });

    errorSpy.mockRestore();
  });

  test('sin BREVO_API_KEY usa el fallback SMTP de nodemailer', async () => {
    mockSendMail.mockResolvedValueOnce({
      messageId: '<smtp-1>',
      accepted: ['vecino@viale.gob.ar'],
      rejected: [],
      response: '250 OK',
    });

    await emailService.enviarCodigoVerificacion('vecino@viale.gob.ar', '999999');

    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });
});
