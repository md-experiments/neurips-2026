// Shared picks for the explorer.
//   GET  /api/picks  -> {shared: true, people: [{id, name, color, picks, updated}]}
//   POST /api/picks  {key, name, color, picks} -> saves the caller's picks and returns everyone's
// Storage is an Upstash Redis database (add one from the Vercel Marketplace). Without one, GET
// answers {shared: false} and the site keeps each person's picks in their own browser instead.
const crypto = require('crypto');

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const HASH = process.env.PICKS_KEY || 'neurips2026:picks';
const MAX_PEOPLE = 500;
const MAX_PICKS = 3000;
// Local development only (npm run dev): keeps picks in memory, lost when the server stops.
const memory = process.env.PICKS_STORE === 'memory' ? new Map() : null;

const configured = () => !!memory || (!!REDIS_URL && !!REDIS_TOKEN);

async function redis(command) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json'},
    body: JSON.stringify(command),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'store answered ' + r.status);
  return j.result;
}

async function readAll() {
  let pairs = [];
  if (memory) pairs = Array.from(memory.entries());
  else {
    const res = await redis(['HGETALL', HASH]);
    if (Array.isArray(res)) for (let i = 0; i + 1 < res.length; i += 2) pairs.push([res[i], res[i + 1]]);
    else if (res && typeof res === 'object') pairs = Object.entries(res);
  }
  const people = [];
  for (const [id, raw] of pairs) {
    try {
      const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
      people.push({id: String(id), name: String(v.name || ''), color: String(v.color ?? ''), picks: String(v.picks || ''), updated: String(v.updated || '')});
    } catch (e) { /* skip a damaged entry */ }
  }
  return people.sort((a, b) => a.id.localeCompare(b.id));
}

async function writeOne(id, value) {
  if (memory) memory.set(id, JSON.stringify(value));
  else await redis(['HSET', HASH, id, JSON.stringify(value)]);
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let parsed;
  try { parsed = req.body; } catch (e) { parsed = undefined; }
  if (parsed && typeof parsed === 'object' && !Buffer.isBuffer(parsed)) return parsed;
  if (typeof parsed === 'string') return JSON.parse(parsed || '{}');
  if (Buffer.isBuffer(parsed)) return JSON.parse(parsed.toString('utf8') || '{}');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 200000) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  if (!configured()) {
    // No store: tell the page so it keeps picks in the browser. Saving here is not possible.
    if (req.method === 'GET') return send(res, 200, {shared: false, reason: 'No picks store is connected to this deployment.'});
    return send(res, 501, {shared: false, error: 'No picks store is connected to this deployment.'});
  }
  try {
    if (req.method === 'GET') return send(res, 200, {shared: true, people: await readAll()});
    if (req.method === 'POST') {
      let b;
      try { b = await readBody(req); } catch (e) { return send(res, 400, {error: 'The request body is not valid JSON.'}); }
      const key = String((b && b.key) || '');
      if (!/^[0-9a-f]{32,128}$/.test(key)) return send(res, 400, {error: 'Missing or malformed key.'});
      // The public id is a hash of the caller's private key, so only that browser can change its own picks.
      const id = crypto.createHash('sha256').update('nx:' + key).digest('hex').slice(0, 20);
      const name = String(b.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
      const color = String(b.color ?? '');
      if (!/^\d{0,2}$/.test(color)) return send(res, 400, {error: 'Bad colour.'});
      const ids = String(b.picks || '').split(',').filter((x) => /^[\w.-]{1,64}$/.test(x));
      const picks = Array.from(new Set(ids)).slice(0, MAX_PICKS).join(',');
      const people = await readAll();
      if (!people.some((p) => p.id === id) && people.length >= MAX_PEOPLE) return send(res, 429, {error: 'This site has reached its limit of people.'});
      await writeOne(id, {name, color, picks, updated: new Date().toISOString()});
      return send(res, 200, {shared: true, id, people: await readAll()});
    }
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, {error: 'Use GET or POST.'});
  } catch (e) {
    console.error('picks', e);
    return send(res, 500, {error: 'The picks store could not be reached.'});
  }
};
