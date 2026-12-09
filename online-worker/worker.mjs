const PATH = '/v1/online';
const TTL = 360_000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const COUNT = 'SELECT status, COUNT(*) AS total FROM online_sessions WHERE expires > ? GROUP BY status';
const HEARTBEAT = 'INSERT INTO online_sessions (id, status, expires) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, expires = excluded.expires';

function counts(rows) {
  const result = { launcher: 0, game: 0 };
  for (const { status, total } of rows) result[status] = total;
  return result;
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: HEADERS });
}

async function body(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 160) return null;
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    const keys = Object.keys(data ?? {});
    if (typeof data?.id !== 'string' || !ID.test(data.id)) return null;
    if (request.method === 'DELETE') return keys.length === 1 ? { id: data.id } : null;
    if (keys.length !== 2 || !['launcher', 'game'].includes(data.status)) return null;
    return { id: data.id, status: data.status };
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== PATH) return json({ error: 'Not found.' }, 404);
    const method = request.method;
    if (!['GET', 'POST', 'DELETE'].includes(method)) return json({ error: 'Method not allowed.' }, 405);
    const address = request.headers.get('CF-Connecting-IP') || 'local';
    const { success } = await env.ONLINE_LIMIT.limit({ key: address });
    if (!success) return json({ error: 'Too many requests.' }, 429);

    const database = env.ONLINE_DB;
    const now = Date.now();
    const count = database.prepare(COUNT).bind(now);
    try {
      if (method === 'GET') return json(counts((await count.all()).results));

      const data = await body(request);
      if (!data) return json({ error: 'Invalid session.' }, 400);
      if (method === 'DELETE') {
        await database.prepare('DELETE FROM online_sessions WHERE id = ?').bind(data.id).run();
        return new Response(null, { status: 204, headers: HEADERS });
      }

      const save = database.prepare(HEARTBEAT).bind(data.id, data.status, now + TTL);
      const [, current] = await database.batch([save, count]);
      return json(counts(current.results));
    } catch (error) {
      console.error('Could not access the online counter D1 database:', error.message);
      return json({ error: 'Online count unavailable.' }, 503);
    }
  },

  async scheduled(_event, env) {
    await env.ONLINE_DB.prepare('DELETE FROM online_sessions WHERE expires <= ?').bind(Date.now()).run();
  }
};
