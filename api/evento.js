// Recolector propio de eventos de la landing /respira (sin cookies, sin datos personales).
// Guarda contadores diarios en Upstash Redis (REST). Si no está configurado, no hace nada.
const TTL = 60 * 60 * 24 * 400;

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  const ev = String(b.e || '');
  if (!/^respira_[a-z0-9_]{1,30}$/.test(ev)) return res.status(204).end();
  const det = String(b.d == null ? '' : b.d).toLowerCase().replace(/[^a-z0-9_.\-]/g, '').slice(0, 30);
  const vid = String(b.v || '').replace(/[^a-z0-9]/g, '').slice(0, 24);

  const cfg = redisConfig();
  if (!cfg) return res.status(204).end();

  const day = new Date().toISOString().slice(0, 10);
  const field = det ? `${ev}|${det}` : ev;
  const cmds = [
    ['HINCRBY', `ev:${day}`, field, 1],
    ['EXPIRE', `ev:${day}`, TTL],
  ];
  if (vid) {
    cmds.push(['PFADD', `uv:${day}:${field}`, vid]);
    cmds.push(['EXPIRE', `uv:${day}:${field}`, TTL]);
  }

  try {
    await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds),
    });
  } catch (e) {
    console.error('evento error:', e.message);
  }
  return res.status(204).end();
};
