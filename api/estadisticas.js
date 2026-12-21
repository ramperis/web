// Lectura de las estadísticas de /respira para el panel /gestion (protegido con la misma clave).
const UNIQUE_FIELDS = [
  'respira_section|hero', 'respira_play', 'respira_25', 'respira_50', 'respira_75',
  'respira_complete', 'respira_form_start', 'respira_lead|newsletter',
  'respira_cta|comunidad', 'respira_cta|sobre_mi',
];

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { GESTION_PASS } = process.env;
  if (!GESTION_PASS || (req.headers['authorization'] || '') !== `Bearer ${GESTION_PASS}`) {
    await new Promise(r => setTimeout(r, 800));
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const cfg = redisConfig();
  if (!cfg) return res.json({ configured: false });

  const n = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 180);
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
  }

  const cmds = days.map(d => ['HGETALL', `ev:${d}`]);
  UNIQUE_FIELDS.forEach(f => cmds.push(['PFCOUNT', ...days.map(d => `uv:${d}:${f}`)]));

  try {
    const r = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds),
    });
    if (!r.ok) throw new Error(`Redis ${r.status}`);
    const out = await r.json();

    const daily = {}, totals = {};
    days.forEach((d, i) => {
      const arr = (out[i] && out[i].result) || [];
      const o = {};
      for (let k = 0; k < arr.length; k += 2) {
        const v = parseInt(arr[k + 1], 10) || 0;
        o[arr[k]] = v;
        totals[arr[k]] = (totals[arr[k]] || 0) + v;
      }
      daily[d] = o;
    });
    const uniques = {};
    UNIQUE_FIELDS.forEach((f, i) => { uniques[f] = (out[days.length + i] && out[days.length + i].result) || 0; });

    return res.json({ configured: true, days, daily, totals, uniques });
  } catch (e) {
    console.error('estadisticas error:', e.message);
    return res.status(500).json({ error: 'Error leyendo estadísticas' });
  }
};
