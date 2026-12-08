const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const GOAL = 9;

async function redis(...cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d.result;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const input = (req.method === 'POST' ? req.body : req.query) || {};
    const phone = String(input.phone || '').replace(/\D/g, '');
    if (phone.length < 7 || phone.length > 15) return res.status(400).json({ error: 'Enter a valid phone number' });
    const key = `card:${phone}`;

    if (req.method === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0];
      const fails = `fail:${ip}`;
      if (Number(await redis('GET', fails)) >= 5) return res.status(429).json({ error: 'Too many wrong PINs. Wait 15 minutes' });
      if (!process.env.STAFF_PIN || input.pin !== process.env.STAFF_PIN) {
        await redis('INCR', fails);
        await redis('EXPIRE', fails, 900);
        return res.status(401).json({ error: 'Wrong PIN' });
      }
      if (input.action === 'stamp') {
        if (await redis('INCR', key) > GOAL) await redis('SET', key, GOAL);
      } else if (input.action === 'redeem') {
        if (Number(await redis('GET', key)) < GOAL) return res.status(400).json({ error: 'Card is not full yet' });
        await redis('SET', key, 0);
      } else return res.status(400).json({ error: 'Unknown action' });
    }
    res.json({ stamps: Number(await redis('GET', key)) || 0, goal: GOAL });
  } catch (e) {
    res.status(500).json({ error: 'Server error. Check the database settings' });
  }
}
