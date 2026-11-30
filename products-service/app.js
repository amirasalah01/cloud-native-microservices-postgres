const express = require('express');
const os = require('os');
const cors = require('cors');
const { Pool, types } = require('pg');

// PostgreSQL renvoie les NUMERIC en texte : conversion en nombre
types.setTypeParser(1700, (value) => parseFloat(value));

const app = express();
app.set('trust proxy', 1);

// ---------- CORS restrictif : liste explicite d'origines, jamais * ----------
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    return callback(null, ALLOWED_ORIGINS.includes(origin));
  },
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type'],
}));

app.use(express.json());

// ---------- Logs de securite (jamais de mot de passe ni de corps de requete) ----------
app.use((req, res, next) => {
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

const PORT = process.env.PORT || 3002;

// ---------- Validation stricte des entrees ----------
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;

function validateProduct(body) {
  const errors = [];
  const { name, price, category_id: categoryId } = body || {};

  if (typeof name !== 'string') {
    errors.push('name est obligatoire et doit etre une chaine de caracteres');
  } else if (name.trim().length < 2 || name.trim().length > 100) {
    errors.push('name doit contenir entre 2 et 100 caracteres');
  }

  if (typeof price !== 'number' || !Number.isFinite(price)) {
    errors.push('price est obligatoire et doit etre un nombre');
  } else if (price <= 0) {
    errors.push('price doit etre strictement positif');
  } else if (price > 99999999.99) {
    errors.push('price ne doit pas depasser 99999999.99');
  }

  if (!isPositiveInt(categoryId)) {
    errors.push('category_id est obligatoire et doit etre un entier positif');
  }

  return errors;
}

function validateOrder(body) {
  const errors = [];
  const { user_id: userId, product_id: productId, quantity } = body || {};

  if (!isPositiveInt(userId)) errors.push('user_id est obligatoire et doit etre un entier positif');
  if (!isPositiveInt(productId)) errors.push('product_id est obligatoire et doit etre un entier positif');
  if (!isPositiveInt(quantity)) {
    errors.push('quantity est obligatoire et doit etre un entier strictement positif');
  } else if (quantity > 1000) {
    errors.push('quantity ne doit pas depasser 1000');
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

// ======================= PRODUITS =======================

// POST /products
app.post('/products', async (req, res) => {
  const errors = validateProduct(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ error: 'Donnees invalides', details: errors });
  }

  try {
    const result = await pool.query(
      `WITH inserted AS (
         INSERT INTO products (name, price, category_id)
         VALUES ($1, $2, $3)
         RETURNING id, name, price, category_id, created_at
       )
       SELECT i.id, i.name, i.price, c.name AS category, i.created_at
       FROM inserted i JOIN categories c ON c.id = i.category_id`,
      [req.body.name.trim(), req.body.price, req.body.category_id]
    );
    return res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Donnees invalides', details: ['category_id ne correspond a aucune categorie'] });
    }
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// GET /products?page=&limit= (nom de la categorie, tri sur la cle primaire)
app.get('/products', async (req, res) => {
  const pg = parsePagination(req.query);
  if (pg.error) {
    return res.status(400).json({ error: 'Parametres invalides', details: [pg.error] });
  }
  try {
    const result = await pool.query(
      `SELECT p.id, p.name, p.price, c.name AS category, p.created_at
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ORDER BY p.id
       LIMIT $1 OFFSET $2`,
      [pg.limit, pg.offset]
    );
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// GET /products/:id
app.get('/products/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id invalide : entier positif attendu' });
  }
  try {
    const result = await pool.query(
      `SELECT p.id, p.name, p.price, c.name AS category, p.created_at
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Produit introuvable' });
    }
    return res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// DELETE /products/:id (refuse si le produit a deja ete commande : ON DELETE RESTRICT)
app.delete('/products/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id invalide : entier positif attendu' });
  }
  try {
    const result = await pool.query('DELETE FROM products WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Produit introuvable' });
    }
    return res.status(204).send();
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Ce produit figure dans des commandes : suppression impossible' });
    }
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// ======================= COMMANDES =======================

// GET /orders?page=&limit= (nom de l'utilisateur et du produit, tri par date)
app.get('/orders', async (req, res) => {
  const pg = parsePagination(req.query);
  if (pg.error) {
    return res.status(400).json({ error: 'Parametres invalides', details: [pg.error] });
  }
  try {
    const result = await pool.query(
      `SELECT o.id, u.name AS user_name, p.name AS product_name, o.quantity, o.order_date
       FROM orders o
       JOIN users u    ON u.id = o.user_id
       JOIN products p ON p.id = o.product_id
       ORDER BY o.order_date DESC, o.id DESC
       LIMIT $1 OFFSET $2`,
      [pg.limit, pg.offset]
    );
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error(err.message);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// POST /orders
app.post('/orders', async (req, res) => {
  const errors = validateOrder(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ error: 'Donnees invalides', details: errors });
  }

  const { user_id: userId, product_id: productId, quantity } = req.body;
  try {
    const result = await pool.query(
      `WITH inserted AS (
         INSERT INTO orders (user_id, product_id, quantity)
         VALUES ($1, $2, $3)
         RETURNING id, user_id, product_id, quantity, order_date
       )
       SELECT i.id, u.name AS user_name, p.name AS product_name, i.quantity, i.order_date
       FROM inserted i
       JOIN users u    ON u.id = i.user_id
       JOIN products p ON p.id = i.product_id`,
      [userId, productId, quantity]
    );
    return res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Donnees invalides', details: ['user_id ou product_id ne correspond a aucun enregistrement'] });
    }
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
  console.log(`products-service demarre sur le port ${PORT}`);
});
