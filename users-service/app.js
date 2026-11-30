const express = require('express');
const os = require('os');
const cors = require('cors');
const { Pool } = require('pg');
const { createClient } = require('redis');
const client = require('prom-client');

const app = express();

// Derriere la gateway NGINX : recuperer la vraie IP du client (X-Forwarded-For)
app.set('trust proxy', 1);

// ---------- CORS restrictif : liste explicite d'origines, jamais * ----------
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // appels hors navigateur (curl, Postman)
    return callback(null, ALLOWED_ORIGINS.includes(origin));
  },
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type'],
}));

app.use(express.json());

// ---------- Logs de securite (jamais de mot de passe ni de corps de requete) ----------
app.use((req, res, next) => {
  if (req.path === '/metrics') return next();
  res.on('finish', () => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      ip: req.ip,
      method: req.method,
      route: req.originalUrl,
      status: res.statusCode,
      instance: os.hostname(),
    }));
  });
  next();
});

// ---------- Connexion PostgreSQL (compte applicatif limite) ----------
const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT, 10),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const PORT = process.env.PORT || 3000;

// ---------- Cache Redis (partage par les 3 instances) ----------
// Une entree par page de GET /users, regroupees dans un hash :
// une seule commande DEL invalide toutes les pages.
const CACHE_ENABLED = process.env.CACHE_ENABLED !== 'false';
const CACHE_KEY = 'users:list';
const CACHE_TTL = 60; // secondes

const redis = createClient({ url: process.env.REDIS_URL });
redis.on('error', (err) => console.error('Redis :', err.message));
if (CACHE_ENABLED) {
  redis.connect().catch((err) => console.error('Connexion Redis impossible :', err.message));
}

async function invalidateCache() {
  if (!CACHE_ENABLED || !redis.isReady) return;
  try {
    await redis.del(CACHE_KEY);
  } catch (err) {
    console.error('Invalidation du cache impossible :', err.message);
  }
}

// ---------- En-tete X-Instance ----------
app.use((req, res, next) => {
  res.setHeader('X-Instance', os.hostname());
  next();
});

// ---------- Metriques Prometheus ----------
const register = new client.Registry();
register.setDefaultLabels({ service: 'users-service', instance_host: os.hostname() });
client.collectDefaultMetrics({ register });

const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duree des requetes HTTP en secondes',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [register],
});

app.use((req, res, next) => {
  if (req.path === '/metrics') return next();
  const end = httpRequestDuration.startTimer();
  res.on('finish', () => {
    const route = req.route ? req.baseUrl + req.route.path : 'unmatched';
    end({ method: req.method, route, status_code: res.statusCode });
  });
  next();
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// ---------- Validation stricte des entrees ----------
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateUser(body) {
  const errors = [];
  const { name, email, role_id: roleId } = body || {};

  if (typeof name !== 'string') {
    errors.push('name est obligatoire et doit etre une chaine de caracteres');
  } else if (name.trim().length < 2 || name.trim().length > 100) {
    errors.push('name doit contenir entre 2 et 100 caracteres');
  }

  if (typeof email !== 'string') {
    errors.push('email est obligatoire et doit etre une chaine de caracteres');
  } else if (email.length > 255) {
    errors.push('email ne doit pas depasser 255 caracteres');
  } else if (!EMAIL_REGEX.test(email)) {
    errors.push("email n'a pas un format valide");
  }

  if (roleId !== undefined && !(Number.isInteger(roleId) && roleId > 0)) {
    errors.push('role_id, s\'il est fourni, doit etre un entier positif');
  }

  return errors;
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Pagination : ?page=1&limit=20 (limit entre 1 et 100)
function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1) return { error: 'page doit etre un entier >= 1' };
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return { error: 'limit doit etre un entier entre 1 et 100' };
  return { page, limit, offset: (page - 1) * limit };
}

// ---------- Routes ----------

// POST /users : role "client" par defaut si role_id n'est pas fourni
app.post('/users', async (req, res) => {
  const errors = validateUser(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ error: 'Donnees invalides', details: errors });
  }

  const name = req.body.name.trim();
  const email = req.body.email.trim().toLowerCase();
  const roleId = req.body.role_id === undefined ? null : req.body.role_id;

  try {
    const result = await pool.query(
      `WITH inserted AS (
         INSERT INTO users (name, email, role_id)
         VALUES ($1, $2, COALESCE($3, (SELECT id FROM roles WHERE name = 'client')))
         RETURNING id, name, email, role_id, created_at
       )
       SELECT i.id, i.name, i.email, r.name AS role, i.created_at
       FROM inserted i JOIN roles r ON r.id = i.role_id`,
      [name, email, roleId]
    );
    await invalidateCache();
    return res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Cet email existe deja' });
    }
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Donnees invalides', details: ["role_id ne correspond a aucun role"] });
    }
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// GET /users?page=&limit= : cache Redis, sinon PostgreSQL (pagination + tri sur la cle primaire)
app.get('/users', async (req, res) => {
  const pg = parsePagination(req.query);
  if (pg.error) {
    return res.status(400).json({ error: 'Parametres invalides', details: [pg.error] });
  }
  const field = `${pg.page}:${pg.limit}`;

  try {
    if (CACHE_ENABLED && redis.isReady) {
      try {
        const cached = await redis.hGet(CACHE_KEY, field);
        if (cached) {
          res.set('X-Cache', 'HIT');
          return res.status(200).type('application/json').send(cached);
        }
      } catch (err) {
        console.error('Lecture du cache impossible :', err.message);
      }
    }

    const result = await pool.query(
      `SELECT u.id, u.name, u.email, r.name AS role, u.created_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.id DESC
       LIMIT $1 OFFSET $2`,
      [pg.limit, pg.offset]
    );

    if (CACHE_ENABLED && redis.isReady) {
      try {
        await redis.hSet(CACHE_KEY, field, JSON.stringify(result.rows));
        await redis.expire(CACHE_KEY, CACHE_TTL, 'NX'); // TTL de 60 s pose une seule fois
      } catch (err) {
        console.error('Ecriture du cache impossible :', err.message);
      }
    }

    res.set('X-Cache', CACHE_ENABLED ? 'MISS' : 'DISABLED');
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// GET /users/:id
app.get('/users/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id invalide : entier positif attendu' });
  }
  try {
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, r.name AS role, u.created_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Utilisateur introuvable' });
    }
    return res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// DELETE /users/:id (les commandes de l'utilisateur sont supprimees : ON DELETE CASCADE)
app.delete('/users/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id invalide : entier positif attendu' });
  }
  try {
    const result = await pool.query('DELETE FROM users WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Utilisateur introuvable' });
    }
    await invalidateCache();
    return res.status(204).send();
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// JSON mal forme -> 400
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON invalide' });
  }
  next(err);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`users-service demarre sur le port ${PORT}`);
});
