/** Solo el frontend de desarrollo (Vite) puede llamar al backend desde un navegador. */
export const ALLOWED_ORIGINS = new Set(['http://localhost:6969', 'http://127.0.0.1:6969']);

/**
 * La app empaquetada (file://) y las herramientas locales no envían cabecera Origin,
 * así que no se ven afectadas. Una página web ajena sí la envía y se rechaza aquí.
 */
export function originGuard(req, res, next) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: 'Origen no permitido.' });
  }
  next();
}

export const corsOptions = {
  origin: (requestOrigin, callback) => {
    if (!requestOrigin) return callback(null, '*');
    callback(null, ALLOWED_ORIGINS.has(requestOrigin) ? requestOrigin : false);
  },
  methods: ['POST', 'GET', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};
