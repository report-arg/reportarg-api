const DEFAULT_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
];

const normalizeOrigin = (origin) => String(origin || '').trim().replace(/\/+$/, '');

function getAllowedOrigins() {
  const origins = new Set();

  const rawList = process.env.ALLOWED_ORIGINS || '';
  for (const item of rawList.split(',')) {
    const clean = normalizeOrigin(item);
    if (clean) origins.add(clean);
  }

  const frontendUrl = normalizeOrigin(process.env.FRONTEND_URL);
  if (frontendUrl) origins.add(frontendUrl);

  if (process.env.NODE_ENV !== 'production') {
    for (const devOrigin of DEFAULT_DEV_ORIGINS) {
      origins.add(devOrigin);
    }
  }

  return origins;
}

function buildCorsOptions() {
  return {
    origin(origin, callback) {
      // Permitir peticiones sin header Origin (NextAuth server-to-server, Swagger local, CLI, tests)
      if (!origin) return callback(null, true);

      const allowed = getAllowedOrigins();
      if (allowed.has(normalizeOrigin(origin))) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Demasiados intentos. Esperá unos minutos antes de volver a intentar.',
  skipInTest = true,
} = {}) {
  const hits = new Map();

  const cleanupExpired = (now) => {
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  };

  return function rateLimiter(req, res, next) {
    if (skipInTest && process.env.NODE_ENV === 'test') {
      return next();
    }

    const now = Date.now();
    if (hits.size > 500) {
      cleanupExpired(now);
    }

    const clientKey = req.ip || req.socket?.remoteAddress || 'unknown';
    const current = hits.get(clientKey);

    if (!current || current.resetAt <= now) {
      hits.set(clientKey, { count: 1, resetAt: now + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        codigo: 'RATE_LIMIT_EXCEEDED',
      });
    }

    return next();
  };
}

module.exports = {
  getAllowedOrigins,
  buildCorsOptions,
  securityHeaders,
  createRateLimiter,
};

