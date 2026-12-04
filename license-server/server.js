// =====================================================================
// AutoType Keyboard — License Activation Server
//
// Endpoints:
//   POST /activate   { code, deviceId }                 -> binds a code to a device (once)
//   POST /verify      { code, deviceId }                 -> re-checks a binding is still valid
//   POST /admin/generate  { count }  [X-Admin-Key header] -> creates new unused codes (you only)
//
// All endpoints (except /admin/generate's extra header) require:
//   header  X-API-Key: <APP_API_KEY>      (shared secret baked into your Android app)
//
// Env vars required (see .env.example):
//   DATABASE_URL   - Postgres connection string (e.g. from Supabase)
//   APP_API_KEY    - secret shared with the Android app
//   ADMIN_KEY      - secret only you know, used to generate codes
//   JWT_SECRET     - secret used to sign activation tokens
// =====================================================================

require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const crypto = require('crypto');

const {
  DATABASE_URL,
  APP_API_KEY,
  ADMIN_KEY,
  JWT_SECRET,
  PORT = 3000,
} = process.env;

if (!DATABASE_URL || !APP_API_KEY || !ADMIN_KEY || !JWT_SECRET) {
  console.error('[FATAL] Missing required environment variables. Check .env');
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }, // Supabase requires SSL
});

const app = express();
app.use(helmet());
app.use(express.json({ limit: '10kb' }));

// ---------- rate limiting ----------
// generous limit per IP to stop brute-force code guessing / scripted abuse
const activateLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 120 });
const adminLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });

// ---------- shared-secret auth for the mobile app ----------
function requireAppKey(req, res, next) {
  const key = req.get('X-API-Key');
  if (!key || key !== APP_API_KEY) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

function requireAdminKey(req, res, next) {
  const key = req.get('X-Admin-Key');
  if (!key || key !== ADMIN_KEY) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

// ---------- helpers ----------
function signToken(code, deviceId) {
  return jwt.sign({ code, deviceId }, JWT_SECRET, { expiresIn: '30d' });
}

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

// =====================================================================
// POST /activate
// First call for a given code binds it to deviceId permanently.
// Subsequent calls from the SAME device are allowed (reinstalls).
// Calls from a DIFFERENT device for an already-bound code are rejected.
// =====================================================================
app.post('/activate', requireAppKey, activateLimiter, async (req, res) => {
  const code = normalizeCode(req.body.code);
  const deviceId = String(req.body.deviceId || '').trim();

  if (!code || !deviceId) {
    return res.status(400).json({ error: 'code and deviceId are required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT code, status, device_id FROM activation_codes WHERE code = $1 FOR UPDATE',
      [code]
    );

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'invalid_code' });
    }

    const row = rows[0];

    if (row.status === 'active' && row.device_id && row.device_id !== deviceId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'code_already_used_on_another_device' });
    }

    if (row.status !== 'active') {
      await client.query(
        `UPDATE activation_codes
         SET status = 'active', device_id = $1, activated_at = NOW()
         WHERE code = $2`,
        [deviceId, code]
      );
    }
    // else: same device re-activating (reinstall) -> allowed, no change needed

    await client.query('COMMIT');

    const token = signToken(code, deviceId);
    return res.json({ success: true, token });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[activate] error:', err.message);
    return res.status(500).json({ error: 'server_error' });
  } finally {
    client.release();
  }
});

// =====================================================================
// POST /verify
// The app should call this periodically (e.g. on launch, and every
// few days in the background) to confirm the license is still valid.
// This also lets you revoke a code server-side at any time.
// =====================================================================
app.post('/verify', requireAppKey, verifyLimiter, async (req, res) => {
  const code = normalizeCode(req.body.code);
  const deviceId = String(req.body.deviceId || '').trim();

  if (!code || !deviceId) {
    return res.status(400).json({ error: 'code and deviceId are required' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT status, device_id FROM activation_codes WHERE code = $1',
      [code]
    );

    if (rows.length === 0) {
      return res.status(404).json({ valid: false, reason: 'invalid_code' });
    }

    const row = rows[0];
    const valid = row.status === 'active' && row.device_id === deviceId;

    if (!valid) {
      return res.json({ valid: false, reason: 'not_bound_to_this_device' });
    }

    // refresh the token so the client's local copy stays current
    const token = signToken(code, deviceId);
    return res.json({ valid: true, token });
  } catch (err) {
    console.error('[verify] error:', err.message);
    return res.status(500).json({ error: 'server_error' });
  }
});

// =====================================================================
// POST /admin/generate   { count }
// Generates new unused codes. Protected by a SEPARATE admin secret —
// never ship ADMIN_KEY inside the Android app.
// =====================================================================
app.post('/admin/generate', requireAdminKey, adminLimiter, async (req, res) => {
  const count = Math.min(Math.max(parseInt(req.body.count, 10) || 1, 1), 500);
  const codes = [];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < count; i++) {
      const code = generateCode();
      await client.query(
        `INSERT INTO activation_codes (code, status) VALUES ($1, 'unused')`,
        [code]
      );
      codes.push(code);
    }
    await client.query('COMMIT');
    return res.json({ success: true, codes });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[admin/generate] error:', err.message);
    return res.status(500).json({ error: 'server_error' });
  } finally {
    client.release();
  }
});

function generateCode() {
  // Format: XXXX-XXXX-XXXX using an unambiguous alphabet (no 0/O, 1/I, etc.)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const groups = [];
  for (let g = 0; g < 3; g++) {
    let group = '';
    for (let i = 0; i < 4; i++) {
      group += alphabet[crypto.randomInt(alphabet.length)];
    }
    groups.push(group);
  }
  return groups.join('-');
}

// ---------- health check ----------
app.get('/', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`License server listening on port ${PORT}`);
});
