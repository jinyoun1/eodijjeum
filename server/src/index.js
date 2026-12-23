/* 어디쯤 서버 (Cloudflare Workers + D1). 규칙은 저장소의 SPEC.md 참고
   - 로그인 없이, 약속 주소(추측할 수 없는 ID)와 사람마다 받은 토큰으로 구분한다
   - 출발지는 받지 않는다. 역마다 걸리는 시간(5분 단위)만 받고, 밖으로는 '가장 먼 사람'만 알려준다
   - 카카오 경로 응답은 저장하지 않고 그대로 전달만 한다 */
const LIMIT = {
  body: 20000,
  members: 30,
  pins: 60,
  spots: 400,
  keepDays: 60,
  roomsPerIp: 30,
  joinsPerIp: 100,
  routesPerMember: 80,
  /* 카카오 하루 무료 제공량(대중교통·자전거·도보 1,000건, 자동차 10,000건)보다 조금 낮게 */
  transit: 900,
  bike: 900,
  walk: 900,
  car: 5000,
};
const DAY = 86400000;

class Fail extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
const need = (ok, status, code) => {
  if (!ok) throw new Fail(status, code);
};

let ready;
const tables = (db) =>
  (ready ??= db
    .batch(
      [
        'CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, plan TEXT NOT NULL, final TEXT, seen INTEGER NOT NULL)',
        'CREATE TABLE IF NOT EXISTS members (room TEXT NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL, spots TEXT NOT NULL, mins TEXT NOT NULL, done INTEGER NOT NULL, PRIMARY KEY (room, id))',
        'CREATE TABLE IF NOT EXISTS pins (id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, member INTEGER NOT NULL, n TEXT NOT NULL, u TEXT NOT NULL, kid TEXT, x INTEGER, y INTEGER)',
        'CREATE INDEX IF NOT EXISTS pins_room ON pins (room)',
        'CREATE TABLE IF NOT EXISTS likes (room TEXT NOT NULL, pin INTEGER NOT NULL, member INTEGER NOT NULL, PRIMARY KEY (room, pin, member))',
        'CREATE TABLE IF NOT EXISTS used (k TEXT PRIMARY KEY, day INTEGER NOT NULL, n INTEGER NOT NULL)',
      ].map((q) => db.prepare(q)),
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    }));

const random = (n) => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  while (s.length < n)
    for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 224 && s.length < n) s += A[b % 56];
  return s;
};
const digest = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
const text = (v, max) => {
  need(typeof v === 'string', 400, 'bad_text');
  return v
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
};
const num = (v, lo, hi) => {
  need(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi, 400, 'bad_number');
  return Math.round(v);
};
const link = (v) => {
  const u = v ? text(v, 300) : '';
  need(!u || /^https?:\/\//i.test(u), 400, 'bad_link');
  return u;
};
/* 하루 사용량을 하나 올리고, 한도를 넘었으면 거절한다. 날짜는 한국 시간 기준 */
const today = () => Math.floor((Date.now() + 9 * 3600000) / DAY);
const spend = async (db, key, max) => {
  const day = today();
  const r = await db
    .prepare(
      'INSERT INTO used (k, day, n) VALUES (?1, ?2, 1) ON CONFLICT (k) DO UPDATE SET n = CASE WHEN day = ?2 THEN n + 1 ELSE 1 END, day = ?2 RETURNING n',
    )
    .bind(key, day)
    .first();
  need(r.n <= max, 429, 'too_many');
};
const ipKey = async (req) =>
  (await digest(today() + '|' + (req.headers.get('CF-Connecting-IP') || ''))).slice(0, 20);

const makePlan = (b) => {
  const p = { name: text(b.name ?? '', 40), mode: b.mode === 'range' ? 'range' : 'open' };
  if (p.mode === 'range')
    Object.assign(p, {
      c: [num(b.c?.[0], -500, 5000), num(b.c?.[1], -500, 5000)],
      cn: text(b.cn ?? '', 60),
      r: num(b.r, 10, 1000),
    });
  return p;
};
const makeAnswer = (b) => {
  need(Array.isArray(b.spots) && b.spots.length <= LIMIT.spots, 400, 'bad_spots');
  const spots = [...new Set(b.spots.map((i) => num(i, 0, 5000)))];
  need(spots.length === b.spots.length, 400, 'bad_spots');
  const mins = b.mins ?? [];
  need(Array.isArray(mins) && (!mins.length || mins.length === spots.length), 400, 'bad_mins');
  return { spots, mins: mins.map((t) => num(t, 0, 600)) };
};

const addMember = async (db, room, name, id) => {
  const token = random(24),
    hash = await digest(token);
  if (id) {
    await db
      .prepare("INSERT INTO members VALUES (?, ?, ?, ?, '[]', '[]', 0)")
      .bind(room, id, name, hash)
      .run();
    return { member: id, token };
  }
  const r = await db
    .prepare(
      "INSERT INTO members SELECT ?1, COALESCE(MAX(id), 0) + 1, ?2, ?3, '[]', '[]', 0 FROM members WHERE room = ?1 HAVING COUNT(*) < ?4 RETURNING id",
    )
    .bind(room, name, hash, LIMIT.members)
    .first();
  need(r, 409, 'room_full');
  return { member: r.id, token };
};

const readRoom = async (db, id) => {
  const [room, members, pins, likes] = await db.batch([
    db.prepare('SELECT plan, final, seen FROM rooms WHERE id = ?').bind(id),
    db.prepare('SELECT id, name, spots, mins, done FROM members WHERE room = ? ORDER BY id').bind(id),
    db.prepare('SELECT id, member, n, u, kid, x, y FROM pins WHERE room = ? ORDER BY id').bind(id),
    db.prepare('SELECT pin, member FROM likes WHERE room = ?').bind(id),
  ]);
  const r = room.results[0];
  need(r, 404, 'no_room');
  if (Date.now() - r.seen > DAY)
    await db.prepare('UPDATE rooms SET seen = ? WHERE id = ?').bind(Date.now(), id).run();
  /* 역마다 '가장 먼 사람'의 시간. 한 사람 것만 있으면 누구 것인지 드러나므로 빼고 보낸다 */
  const far = {};
  for (const m of members.results) {
    const t = JSON.parse(m.mins);
    JSON.parse(m.spots).forEach((s, i) => {
      if (!t[i]) return;
      const f = (far[s] ??= [0, 0]);
      f[0] = Math.max(f[0], t[i]);
      f[1]++;
    });
  }
  for (const s in far) if (far[s][1] < 2) delete far[s];
  return {
    plan: JSON.parse(r.plan),
    final: r.final,
    members: members.results.map((m) => ({
      id: m.id,
      name: m.name,
      spots: m.done ? JSON.parse(m.spots) : [],
      done: !!m.done,
    })),
    far,
    pins: pins.results.map((p) => ({
      ...p,
      likes: likes.results.filter((l) => l.pin === p.id).map((l) => l.member),
    })),
  };
};

/* ---- 카카오 경로 ---- 응답에서 화면에 필요한 것만 추려 보낸다. 저장하지 않는다 */
const thin = (pts) => {
  const l = [];
  for (const [x, y] of pts) {
    const q = l[l.length - 1];
    if (!q || Math.abs(q[0] - x) + Math.abs(q[1] - y) > 0.00015) l.push([+(+x).toFixed(5), +(+y).toFixed(5)]);
  }
  return l;
};
const KIND = { BUS: 'bus', SUBWAY: 'subway', WALKING: 'walk' };
const askKakao = async (env, mode, a, b) => {
  const headers = { Authorization: 'KakaoAK ' + env.KAKAO_REST_KEY };
  const base = env.KAKAO_BASE || 'https://dapi.kakao.com',
    navi = env.KAKAO_BASE || 'https://apis-navi.kakaomobility.com';
  const q = `start_x=${a[0]}&start_y=${a[1]}&end_x=${b[0]}&end_y=${b[1]}`;
  const url = {
    transit: `${base}/v2/routing/publictraffic?${q}`,
    bike: `${base}/v2/routing/bicycle?${q}`,
    walk: `${base}/v2/routing/walk?${q}`,
    car: `${navi}/v1/directions?origin=${a}&destination=${b}`,
  }[mode];
  const r = await fetch(url, { headers });
  if (!r.ok) {
    console.log('kakao', mode, r.status, (await r.text()).slice(0, 300));
    throw new Fail(
      502,
      r.status === 401 || r.status === 403 ? 'kakao_key' : r.status === 429 ? 'too_many' : 'kakao',
    );
  }
  const d = await r.json();
  if (mode === 'car') {
    const t = d.routes?.[0];
    if (!t || t.result_code !== 0) return null;
    const v = (t.sections || []).flatMap((s) => (s.roads || []).flatMap((o) => o.vertexes || [])),
      line = [];
    for (let i = 0; i + 1 < v.length; i += 2) line.push([v[i], v[i + 1]]);
    return {
      sec: t.summary.duration,
      m: t.summary.distance,
      fare: t.summary.fare?.taxi || 0,
      steps: [{ kind: 'car', line: thin(line) }],
    };
  }
  if (d.status !== 'OK') return null;
  if (mode !== 'transit') {
    const p = d.route.properties;
    return {
      sec: p.totalTime,
      m: p.totalDistance,
      fare: 0,
      steps: [
        {
          kind: mode,
          line: thin(
            (d.route.legs || []).flatMap((l) => (l.steps || []).flatMap((s) => s.path?.points || [])),
          ),
        },
      ],
    };
  }
  const t = [...(d.routes || [])].sort((x, y) => x.properties.totalTime - y.properties.totalTime)[0];
  if (!t) return null;
  return {
    sec: t.properties.totalTime,
    m: t.properties.totalDistance,
    fare: t.properties.fare?.value || 0,
    transfers: t.properties.transfers,
    steps: (t.steps || []).map((s) => {
      const p = s.properties,
        stops = p.stops || [];
      return {
        kind: KIND[p.type] || 'walk',
        sec: p.time,
        m: p.distance,
        name: [...new Set((p.vehicles || []).map((v) => v.name))].slice(0, 3).join(', '),
        from: stops[0]?.name || '',
        to: stops[stops.length - 1]?.name || '',
        stops: Math.max(0, stops.length - 1),
        line: thin(s.path?.points || []),
      };
    }),
  };
};
const point = (s) => {
  const p = (s || '').split(',').map(Number);
  /* 수도권과 그 둘레만 */
  need(p.length === 2 && p[0] > 126 && p[0] < 128.2 && p[1] > 36.5 && p[1] < 38.4, 400, 'bad_point');
  return p.map((v) => +v.toFixed(6));
};

async function handle(req, env) {
  const url = new URL(req.url),
    path = url.pathname.split('/').filter(Boolean),
    db = env.DB,
    way = req.method + ' ' + path.map((p, i) => (i === 1 ? ':id' : i === 3 ? ':pin' : p)).join('/');
  if (way === 'GET ') return { ok: true, routes: /^[0-9a-f]{32}$/i.test(env.KAKAO_REST_KEY || '') };
  let body = {};
  if (req.method === 'POST' || req.method === 'PUT') {
    const raw = await req.text();
    need(raw.length <= LIMIT.body, 413, 'too_big');
    try {
      body = JSON.parse(raw || '{}');
    } catch {}
    need(body && typeof body === 'object' && !Array.isArray(body), 400, 'bad_json');
  }
  await tables(db);

  if (way === 'POST rooms') {
    const plan = makePlan(body);
    await spend(db, 'new|' + (await ipKey(req)), LIMIT.roomsPerIp);
    const id = random(12),
      old = Date.now() - LIMIT.keepDays * DAY;
    await db.batch([
      ...['members', 'pins', 'likes'].map((t) =>
        db.prepare(`DELETE FROM ${t} WHERE room IN (SELECT id FROM rooms WHERE seen < ?)`).bind(old),
      ),
      db.prepare('DELETE FROM rooms WHERE seen < ?').bind(old),
      db.prepare('DELETE FROM used WHERE day < ?').bind(today() - 1),
      db.prepare('INSERT INTO rooms VALUES (?, ?, NULL, ?)').bind(id, JSON.stringify(plan), Date.now()),
    ]);
    return { id, ...(await addMember(db, id, '', 1)) };
  }

  const id = path[1];
  need(path[0] === 'rooms' && /^[A-Za-z0-9]{12}$/.test(id || ''), 404, 'not_found');
  if (way === 'GET rooms/:id') return readRoom(db, id);
  if (way === 'POST rooms/:id/join') {
    need(await db.prepare('SELECT 1 FROM rooms WHERE id = ?').bind(id).first(), 404, 'no_room');
    await spend(db, 'join|' + (await ipKey(req)), LIMIT.joinsPerIp);
    return addMember(db, id, text(body.name ?? '', 12));
  }

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  need(token, 401, 'no_token');
  const me = await db
    .prepare('SELECT id FROM members WHERE room = ? AND token = ?')
    .bind(id, await digest(token))
    .first();
  need(me, 401, 'bad_token');
  const host = me.id === 1;

  if (way === 'PUT rooms/:id/me') {
    const a = makeAnswer(body);
    await db
      .prepare('UPDATE members SET name = ?, spots = ?, mins = ?, done = 1 WHERE room = ? AND id = ?')
      .bind(text(body.name ?? '', 12), JSON.stringify(a.spots), JSON.stringify(a.mins), id, me.id)
      .run();
    return readRoom(db, id);
  }
  if (way === 'PUT rooms/:id') {
    need(host, 403, 'host_only');
    if ('final' in body)
      await db
        .prepare('UPDATE rooms SET final = ? WHERE id = ?')
        .bind(body.final === null ? null : text(body.final, 60), id)
        .run();
    if ('name' in body)
      await db
        .prepare("UPDATE rooms SET plan = json_set(plan, '$.name', ?) WHERE id = ?")
        .bind(text(body.name, 40), id)
        .run();
    return readRoom(db, id);
  }
  if (way === 'POST rooms/:id/pins') {
    const n = text(body.n, 40),
      kid = body.kid ? text(body.kid, 20) : null;
    need(n, 400, 'bad_text');
    /* 카카오에서 고른 곳은 위치를 저장하지 않는다. 화면에서 이름으로 다시 찾는다 */
    const r = await db
      .prepare(
        'INSERT INTO pins (room, member, n, u, kid, x, y) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM pins WHERE room = ?1) < ?8 RETURNING id',
      )
      .bind(
        id,
        me.id,
        n,
        link(body.u),
        kid,
        kid ? null : num(body.x, -500, 5000),
        kid ? null : num(body.y, -500, 5000),
        LIMIT.pins,
      )
      .first();
    need(r, 409, 'pins_full');
    await db.prepare('INSERT OR IGNORE INTO likes VALUES (?, ?, ?)').bind(id, r.id, me.id).run();
    return readRoom(db, id);
  }
  const pin = +path[3];
  if (way === 'DELETE rooms/:id/pins/:pin') {
    const r = await db
      .prepare('DELETE FROM pins WHERE room = ? AND id = ? AND member = ? RETURNING id')
      .bind(id, pin, me.id)
      .first();
    need(r, 404, 'no_pin');
    await db.prepare('DELETE FROM likes WHERE room = ? AND pin = ?').bind(id, pin).run();
    return readRoom(db, id);
  }
  if (way === 'PUT rooms/:id/pins/:pin') {
    if (body.like)
      await db
        .prepare('INSERT OR IGNORE INTO likes SELECT room, id, ? FROM pins WHERE room = ? AND id = ?')
        .bind(me.id, id, pin)
        .run();
    else
      await db
        .prepare('DELETE FROM likes WHERE room = ? AND pin = ? AND member = ?')
        .bind(id, pin, me.id)
        .run();
    return readRoom(db, id);
  }
  if (way === 'GET rooms/:id/route') {
    const mode = url.searchParams.get('mode');
    need(['transit', 'bike', 'walk', 'car'].includes(mode), 400, 'bad_mode');
    need(/^[0-9a-f]{32}$/i.test(env.KAKAO_REST_KEY || ''), 503, 'no_key');
    const a = point(req.headers.get('X-From')),
      b = point(url.searchParams.get('to'));
    await spend(db, `route|${id}|${me.id}`, LIMIT.routesPerMember * 3);
    await spend(db, 'kakao|' + mode, LIMIT[mode]);
    return { route: await askKakao(env, mode, a, b) };
  }
  throw new Fail(404, 'not_found');
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '',
      ok = (env.ALLOWED_ORIGINS || '').split(',').includes(origin);
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (ok)
      Object.assign(headers, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-From',
        'Access-Control-Max-Age': '86400',
      });
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers });
    if (origin && !ok) return Response.json({ error: 'bad_origin' }, { status: 403, headers });
    try {
      return Response.json(await handle(req, env), { headers });
    } catch (e) {
      if (e instanceof Fail) return Response.json({ error: e.message }, { status: e.status, headers });
      console.log('error', e?.message);
      return Response.json({ error: 'server' }, { status: 500, headers });
    }
  },
};
