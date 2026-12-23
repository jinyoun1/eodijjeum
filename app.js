/* 어디쯤 — 카카오맵 버전. 구조와 규칙은 SPEC.md 참고 */
const showSetup = (title, text) => {
  document.body.innerHTML = `<div id="setup"><h1>어디쯤</h1><h2>${title}</h2><p>${text}</p><p>자세한 순서는 README.md에 있어요.</p></div>`;
};

const loadKakao = () =>
  new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src =
      'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey=' +
      encodeURIComponent(window.KAKAO_JS_KEY);
    s.onload = () => (window.kakao?.maps ? kakao.maps.load(() => ok(kakao.maps)) : no());
    s.onerror = no;
    document.head.append(s);
  });

async function boot() {
  if (!window.KAKAO_JS_KEY)
    return showSetup('카카오 키가 필요해요', 'config.js를 열어 JavaScript 키를 넣고 새로고침하세요.');
  let K;
  try {
    K = await loadKakao();
  } catch {
    return showSetup(
      '카카오맵을 불러오지 못했어요',
      `키가 맞는지, JavaScript SDK 도메인에 ${location.origin} 이 등록됐는지, 카카오맵 사용 설정이 켜져 있는지 확인하세요.`,
    );
  }
  const get = (u) =>
    fetch(u).then((r) => {
      if (!r.ok) throw Error(u);
      return r.json();
    });
  let G;
  try {
    G = await get('data/spots.json?v=3');
  } catch {
    return showSetup(
      '지도 데이터를 읽지 못했어요',
      '파일을 바로 열지 말고, 로컬 서버로 실행했는지 확인하세요.',
    );
  }
  start(K, G);
}

function start(K, G) {
  const $ = (s) => document.querySelector(s),
    svg = $('#svg'),
    panel = $('#panel'),
    over = $('#over');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const josa = (w, a, b) => {
    const c = w.charCodeAt(w.length - 1) - 44032;
    return w + (c >= 0 && c < 11172 && c % 28 ? a : b);
  };
  const ro = (w) => {
    const c = (w.charCodeAt(w.length - 1) - 44032) % 28;
    return w + (c > 0 && c !== 8 ? '으로' : '로');
  };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /* 지도 좌표 1 = 10m. 서울 테두리 */
  const RIM = G.o
    .split(/[MZ]+/)
    .filter(Boolean)
    .map((t) => {
      const [m, ...d] = t.split('l'),
        p = [m.trim().split(/[ ,]+/).map(Number)];
      const v = (d.join(' ').match(/-?\d+/g) || []).map(Number);
      for (let i = 0; i < v.length; i += 2) {
        const q = p[p.length - 1];
        p.push([q[0] + v[i], q[1] + v[i + 1]]);
      }
      return p;
    });
  /* 점 p가 여러 고리로 된 모양 안에 있는지 */
  const within = (rings, p) => {
    let c = false;
    for (const g of rings)
      for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
        const a = g[i],
          b = g[j];
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
          c = !c;
      }
    return c;
  };
  const inSeoul = (p) => within(RIM, p);
  const HOT =
    '홍대입구 강남 건대입구 잠실 여의도 서울역 사당 성수 혜화 신촌 종로3가 왕십리 이태원 고속터미널 신림 노원 신도림 목동 연신내 청량리 천호 수유 발산 상봉 합정 명동 광화문 용산 삼성 신사 군자 영등포 서울대입구 성신여대입구 문정'.split(
      ' ',
    );
  /* 역과 동네. l(노선 수)이 0이면 역에서 떨어진 동네, path가 없으면 서울 밖이라 출발지로만 쓴다 */
  const ALLST = G.s.map(([a, x, y, l, path], i) => {
    const s = a.replace(/ *\((?!경의).*/, ''),
      h = HOT.indexOf(s),
      rings = (path || '')
        .split(/[MZ]+/)
        .filter(Boolean)
        .map((t) => t.split('L').map((q) => q.split(' ').map(Number))),
      xs = rings.flatMap((g) => g.map((q) => q[0])),
      ys = rings.flatMap((g) => g.map((q) => q[1]));
    return {
      i,
      s,
      l,
      n: !l || s.endsWith('역') || s.endsWith(')') ? s : s + '역',
      p: [x, y],
      c: [x, y],
      bb: path && [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      rings,
      path,
      h: h < 0 ? 99 - l * 10 : h - 99,
    };
  });
  const D = ALLST.filter((s) => s.path),
    ST = [...D].sort((a, b) => a.h - b.h),
    STOPS = ST.filter((s) => s.l);
  const holds = (d, p) =>
    p[0] >= d.bb[0] && p[0] <= d.bb[2] && p[1] >= d.bb[1] && p[1] <= d.bb[3] && within(d.rings, p);
  const near = (p, px) =>
    STOPS.filter((s) => dist(s.p, p) < px * k).sort((a, b) => dist(a.p, p) - dist(b.p, p))[0];
  /* ---- 지하철 이동 시간 (분) ----
   역 사이는 열차 시간표, 처음 기다리는 시간은 평일 낮 배차 간격의 절반. 역까지 걷는 시간은 뺀다 */
  const LINES = G.l.map(([n, wait, f]) => {
      const to = {};
      for (let i = 0; i < f.length; i += 3) {
        (to[f[i]] ??= []).push([f[i + 1], f[i + 2]]);
        (to[f[i + 1]] ??= []).push([f[i], f[i + 2]]);
      }
      return { n, wait, to };
    }),
    timed = {},
    /* 환승역마다 갈아타는 데 걸리는 시간. 자료가 없으면 걷기 3분 + 기다리기 */
    CHANGE = {};
  for (let i = 0; i < G.t.length; i += 4) {
    const [u, a, b, t] = G.t.slice(i, i + 4);
    CHANGE[[u, a, b]] = CHANGE[[u, b, a]] = t;
  }
  /* 역에서 떨어진 동네는 가까운 역에서 걷거나 버스를 타는 시간을 어림해 더한다.
     길은 직선의 1.3배, 걷기 시속 4km, 버스 시속 15km에 5분 기다림 */
  const extra = (d) => Math.min((d * 13) / 67, 5 + (d * 13) / 250);
  const TOWNS = D.filter((d) => !d.l).map((d) => ({
    i: d.i,
    by: ALLST.filter((s) => s.l && dist(s.p, d.p) < 500).map((s) => [s.i, extra(dist(s.p, d.p))]),
  }));
  const times = (from) => {
    if (timed[from]) return timed[from];
    const best = new Array(ALLST.length).fill(Infinity),
      seen = LINES.map(() => new Map()),
      q = [];
    const add = (t, u, l) => {
      if (LINES[l].to[u] && !(seen[l].get(u) <= t)) {
        seen[l].set(u, t);
        q.push([t, u, l]);
      }
    };
    best[from] = 0;
    LINES.forEach((L, l) => add(L.wait, from, l));
    while (q.length) {
      let m = 0;
      for (let i = 1; i < q.length; i++) if (q[i][0] < q[m][0]) m = i;
      const [t, u, l] = q[m];
      q[m] = q[q.length - 1];
      q.pop();
      if (seen[l].get(u) < t) continue;
      best[u] = Math.min(best[u], t);
      for (const [v, w] of LINES[l].to[u]) add(t + w, v, l);
      LINES.forEach((L, o) => {
        if (o !== l)
          add(t + (CHANGE[[u, l, o]] ?? L.wait + (L.n[0] === '9' && LINES[l].n[0] === '9' ? 0 : 3)), u, o);
      });
    }
    for (const t of TOWNS) best[t.i] = Math.min(...t.by.map(([i, w]) => best[i] + w));
    return (timed[from] = best);
  };
  /* 출발역에서 min분 안에 갈 수 있는 서울의 역과 동네 */
  const reach = (from, min) => {
    if (from == null) return new Set();
    const t = times(from);
    return new Set(D.filter((s) => t[s.i] <= min).map((s) => s.i));
  };
  const MINS = [20, 30, 40, 50, 60];
  /* 서버 주소(api.js)가 비어 있으면 예시 친구들과 이 기기 안에서만 도는 미리보기가 된다 */
  const SERVER = (window.EODI_SERVER || '').replace(/\/+$/, '');
  let room = null; /* { id, member, token, state } 서버에 있는 약속과 그 안의 나 */
  /* 핀 색: 사람마다 하나. 칠하는 색(주황)과 헷갈리지 않는 색만 쓴다. 순서는 주최자, 친구, 예시 친구들 */
  const HUES = ['#1557ff', '#d81b72', '#0b7a43', '#7b2fd0', '#8a5a00', '#00818f'];
  const hue = (p) =>
    HUES[
      (SERVER
        ? (p.m || room?.member || 1) - 1
        : p.mine
          ? ['host', 'guest'].indexOf(p.mine)
          : 2 + F.findIndex((f) => f.n === p.by)) % HUES.length
    ];
  const DROP = (c) =>
      `<path d="M0 0C-1.2 0-2.1-.6-2.9-1.5L-10.4-11.6A13.4 13.4 0 1 1 10.4-11.6L2.9-1.5C2.1-.6 1.2 0 0 0Z" fill="${c}" stroke="#fff" stroke-width="1.6" paint-order="stroke"/>`,
    PIN = (c) => DROP(c) + `<circle cy="-20" r="5.2" fill="#fff"/>`;
  /* 가상의 친구들 */
  const at$ = (n) => ALLST.find((s) => s.s === n).i;
  const F = [
    { n: '민서', from: at$('연신내'), min: 40, a: -2.4 },
    { n: '도윤', from: at$('영등포'), min: 30, a: 0.6 },
    { n: '하은', from: at$('왕십리'), min: 30, a: -0.3 },
    { n: '지호', from: at$('사당'), min: 40, a: 1.8 },
  ];
  const samplePins = (c) => [
    { id: 1, n: '단체석 있는 고깃집', u: '', by: '도윤', l: 2, x: c[0] + 18, y: c[1] + 22 },
    { id: 2, n: '조용한 보드게임 카페', u: '', by: '민서', l: 1, x: c[0] - 38, y: c[1] + 34 },
  ];
  let S = {
    name: '연말 동아리 모임',
    mode: 'open',
    c: ST[0].p,
    cn: ST[0].n,
    r: 150,
    me: '',
    my: [],
    ed: {} /* 손으로 칠하거나 지운 역: 번호 → 칠함 여부 */,
    from: null,
    min: 40,
    pins: samplePins(ST[0].p),
    final: null,
    role: 'host',
    other: null,
  };
  try {
    const o = SERVER ? null : JSON.parse(localStorage.eodijjeumYeok || 'null');
    if (SERVER) S = { ...S, name: '', pins: [], me: localStorage.eodijjeumMe || '' };
    else if (o && Array.isArray(o.my)) S = { ...S, ...o };
    else {
      /* 동을 칠하던 이전 버전: 칠한 곳은 단위가 달라 버리고 약속과 핀만 가져온다 */
      const old = JSON.parse(localStorage.eodijjeumKakao || 'null');
      if (old && Array.isArray(old.my)) S = { ...S, ...old, my: [], other: null, final: null };
    }
  } catch {}
  let raf = 0;
  let view = 'paint',
    tool = 'paint',
    sel = null,
    undo = [],
    draft = null,
    vb = [0, 0, 1, 1],
    k = 1,
    cam = null,
    q = '',
    role = !SERVER && /^#join/.test(location.hash) ? 'guest' : 'host',
    base = null; /* base: 만들기에서 고치는 동안 지켜 둘 원래 설정 */
  const NEAR = 3.4; /* 이보다 확대하면 핀과 역마다의 인원수를 다 보여준다 */
  /* 카카오 검색에서 고른 핀은 장소 ID, 링크, 사용자가 확인한 이름만 남기고 좌표는 저장하지 않는다 */
  const save = () => {
    if (SERVER) return keepMe();
    const pins = S.pins.map((p) => (p.kid ? { ...p, x: undefined, y: undefined } : p));
    try {
      localStorage.eodijjeumYeok = JSON.stringify({ ...S, pins, ...(base || {}) });
    } catch {}
  };
  /* 예시 핀은 '대략 정했어요'에서만, 직접 꽂은 핀은 어디서나 보인다 */
  const pinsNow = () => (SERVER || S.mode === 'range' ? S.pins : S.pins.filter((p) => p.mine));
  /* 같은 기기에서 역할을 바꾸면 내 응답과 상대 응답을 맞바꿈 */
  const be = (x) => {
    role = x;
    if (S.role !== x) {
      const m = { me: S.me, my: S.my, ed: S.ed, from: S.from, min: S.min };
      S.me = S.other?.me || '';
      S.my = S.other?.my || [];
      S.ed = S.other?.ed || {};
      S.from = S.other?.from ?? null;
      S.min = S.other?.min || 40;
      fromQ = '';
      S.other = m;
      S.role = x;
      undo = [];
    }
  };
  /* 칸이 늘거나 시간표가 바뀌었을 수 있으니, 출발역으로 칠한 곳은 열 때마다 다시 계산한다 */
  const recount = () => {
    if (S.from == null || S.mode === 'range') return;
    const b = reach(S.from, S.min);
    S.my = D.map((d) => d.i).filter((i) => S.ed[i] ?? b.has(i));
  };
  recount();
  for (const p of S.pins) {
    if (p.mine === 1) p.mine = 'host';
    if (p.me === true) {
      p.host = 1;
      delete p.me;
    }
  }
  const likes = (p) => p.l + (p.host ? 1 : 0) + (p.guest ? 1 : 0);
  const inRange = () => {
    const r = D.filter((d) => dist(d.c, S.c) <= S.r);
    return r.length ? r : [D.reduce((a, b) => (dist(a.c, S.c) < dist(b.c, S.c) ? a : b))];
  };
  const tiles = () => (S.mode === 'range' ? inRange() : D);
  const seen = (c) => c[0] > vb[0] && c[0] < vb[0] + vb[2] && c[1] > vb[1] && c[1] < vb[1] + vb[3];
  /* 목록에는 지금 화면에 보이는 역만, 많이 찾는 곳부터 */
  const listed = () => {
    const a = new Set(tiles());
    return ST.filter((s) => a.has(s) && (S.mode === 'range' || seen(s.c))).slice(0, 40);
  };
  const friendSet = (f) =>
    S.mode === 'open'
      ? reach(f.from, f.min)
      : new Set(
          inRange()
            .filter(
              (d) => (d.c[0] - S.c[0]) * Math.cos(f.a) + (d.c[1] - S.c[1]) * Math.sin(f.a) > -0.12 * S.r,
            )
            .map((d) => d.i),
        );
  /* from: 이동 시간을 견줄 출발역. 이미 근처로 정한 약속에서는 쓰지 않는다 */
  const start$ = (i) => (S.mode === 'open' ? i : null);
  const people = () =>
    SERVER
      ? mates()
      : [
          ...F.map((f) => ({ n: f.n, s: friendSet(f), from: start$(f.from) })),
          ...(S.other?.my.length
            ? [
                {
                  n: S.other.me.trim() || (role === 'host' ? '친구' : '주최자'),
                  s: new Set(S.other.my),
                  from: start$(S.other.from),
                },
              ]
            : []),
          ...(S.my.length ? [{ n: S.me.trim() || '나', s: new Set(S.my), from: start$(S.from) }] : []),
        ];
  const mates = () =>
    room.state.members
      .filter((m) => m.done)
      .map((m) => ({
        n: m.id === room.member ? S.me.trim() || m.name || '나' : m.name || (m.id === 1 ? '주최자' : '친구'),
        s: new Set(m.spots),
      }));
  const about = (t) => Math.max(5, Math.round(t / 5) * 5);
  /* ---- 서버 연결 ---- 약속마다 내 번호, 토큰, 칠한 곳, 출발역을 이 기기에 둔다. 출발역은 서버에 보내지 않는다 */
  const WHY = {
    offline: '연결이 끊겼어요. 잠시 뒤 다시 해보세요',
    no_room: '없어졌거나 주소가 잘못된 약속이에요',
    room_full: '한 약속에는 30명까지 참여할 수 있어요',
    pins_full: '핀은 60개까지 꽂을 수 있어요',
    too_many: '오늘 쓸 수 있는 만큼 다 썼어요. 내일 다시 해보세요',
    bad_token: '이 기기에서 참여한 기록을 찾지 못했어요. 새로고침해 주세요',
    no_key: '이동 시간은 아직 준비 중이에요',
    kakao_key: '이동 시간은 아직 준비 중이에요',
  };
  const why = (e) => WHY[e.message] || '문제가 생겼어요. 잠시 뒤 다시 해보세요';
  const call = async (method, path, body, more) => {
    let r;
    try {
      r = await fetch(SERVER + path, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(room?.token ? { Authorization: 'Bearer ' + room.token } : {}),
          ...more,
        },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw Error('offline');
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(d.error || 'server');
    return d;
  };
  const shelf = () => {
    try {
      return JSON.parse(localStorage.eodijjeumRooms || '{}');
    } catch {
      return {};
    }
  };
  const keepMe = () => {
    if (!room) return;
    const all = shelf();
    const { me, my, ed, from, min } = S;
    all[room.id] = {
      member: room.member,
      token: room.token,
      me,
      my,
      ed,
      from,
      min,
      name: room.state?.plan.name,
      at: Date.now(),
    };
    const l = Object.entries(all).sort((a, b) => b[1].at - a[1].at);
    try {
      localStorage.eodijjeumRooms = JSON.stringify(Object.fromEntries(l.slice(0, 20)));
      if (S.me.trim()) localStorage.eodijjeumMe = S.me.trim();
    } catch {}
  };
  const spots$ = {}; /* 카카오에서 고른 핀의 위치. 이 화면이 열려 있는 동안만 기억한다 */
  const mate = (id) => room?.state.members.find((m) => m.id === id);
  const answered = () => !!mate(room?.member)?.done;
  /* 서버에서 받은 약속을 화면 상태로 옮긴다 */
  const apply = (st) => {
    room.state = st;
    S = { ...S, ...st.plan, final: st.final };
    S.pins = st.pins.map((p) => {
      const at = p.kid ? spots$[p.kid] : [p.x, p.y],
        mine = p.member === room.member;
      return {
        id: p.id,
        m: p.member,
        n: p.n,
        u: p.u,
        kid: p.kid,
        x: at?.[0],
        y: at?.[1],
        by: mate(p.member)?.name || (p.member === 1 ? '주최자' : '친구'),
        mine: mine ? role : null,
        l: p.likes.filter((m) => m !== room.member).length,
        [role]: p.likes.includes(room.member) ? 1 : 0,
      };
    });
    locatePins();
  };
  const join = async () => {
    if (room.token) return;
    const j = await call('POST', `/rooms/${room.id}/join`, { name: S.me.trim() });
    Object.assign(room, j);
    keepMe();
  };
  /* 바꾸는 요청은 한 번에 하나씩. 성공하면 최신 약속으로 화면을 맞춘다 */
  let busy = false;
  const send = async (method, path, body) => {
    if (busy) return false;
    busy = true;
    try {
      await join();
      apply(await call(method, `/rooms/${room.id}${path}`, body));
      return true;
    } catch (e) {
      say(why(e));
      return false;
    } finally {
      busy = false;
    }
  };
  /* 다른 사람의 응답은 10초마다 확인한다. 화면을 안 보고 있으면 쉰다 */
  const poll = async () => {
    if (!room?.state || busy || document.hidden || view === 'make') return;
    try {
      const st = await call('GET', '/rooms/' + room.id);
      if (busy || view === 'make' || JSON.stringify(st) === JSON.stringify(room.state)) return;
      apply(st);
      if (
        motion ||
        pts.size ||
        draft ||
        tool === 'pin' ||
        card != null ||
        document.activeElement?.tagName === 'INPUT'
      )
        colour();
      else {
        draw.list = !!$('#dl')?.open;
        draw();
      }
    } catch {}
  };
  /* 역 하나의 인원과, 그중 출발지를 아는 사람의 가장 긴 이동 시간 */
  const score = (d, P) => {
    const who = P.filter((p) => p.s.has(d.i)),
      t = who.filter((p) => p.from != null).map((p) => times(p.from)[d.i]),
      f = room?.state.far[d.i];
    return {
      d,
      m: who.length,
      who: who.map((p) => p.n),
      far: f ? f[0] : t.length ? Math.max(...t) : 0,
      known: f ? f[1] : t.length,
    };
  };
  /* 많이 겹친 순서. 같으면 가장 먼 사람이 덜 걸리는 곳(5분 단위), 그다음 많이 찾는 역 */
  const ranked = () => {
    const P = people();
    return {
      P,
      R: tiles()
        .map((d) => score(d, P))
        .sort((a, b) => b.m - a.m || about(a.far) - about(b.far) || a.d.h - b.d.h),
    };
  };
  /* 바로 옆 역만 줄줄이 나오지 않도록 2km 넘게 떨어진 곳끼리 셋을 고른다 */
  const topOf = (R) => {
    const l = [];
    for (const t of R)
      if (t.m && l.length < 3 && (S.mode === 'range' || l.every((o) => dist(o.d.c, t.d.c) > 200))) l.push(t);
    return l;
  };
  const say = (t) => {
    const e = $('#say');
    e.textContent = t;
    e.classList.add('on');
    clearTimeout(say.t);
    say.t = setTimeout(() => e.classList.remove('on'), 2600);
  };

  svg.innerHTML = `<g pointer-events="none"><path id="out" fill-rule="evenodd" d="M-9000-9000H13000V12000H-9000Z${G.o}"/></g><g id="land">${D.map((d) => `<path d="${d.path}"/>`).join('')}</g><g pointer-events="none" fill="none" stroke-linejoin="round"><path id="rim" d="${G.o}"/><path id="dots"/><path id="ring" stroke-width="3"/></g>
<g id="way" pointer-events="none"></g><g id="ci" pointer-events="none"><circle fill="#1557ff1f" stroke="var(--pin)" stroke-width="4" vector-effect="non-scaling-stroke"/></g><g id="lb"></g><g id="pn"></g>`;
  const P_ = [...$('#land').children];
  $('#ring').style.stroke = 'var(--ink)';

  const box = (l) =>
      l.reduce(
        (s, d) => [
          Math.min(s[0], d.bb[0]),
          Math.min(s[1], d.bb[1]),
          Math.max(s[2], d.bb[2]),
          Math.max(s[3], d.bb[3]),
        ],
        [1e9, 1e9, -1e9, -1e9],
      ),
    ALL = box(
      RIM.map((g) => ({
        bb: [
          Math.min(...g.map((p) => p[0])),
          Math.min(...g.map((p) => p[1])),
          Math.max(...g.map((p) => p[0])),
          Math.max(...g.map((p) => p[1])),
        ],
      })),
    );
  const size = () => [svg.clientWidth || 600, svg.clientHeight || 400];
  function aim(b, top = 62, pad = 12) {
    const [W, H] = size();
    const z = Math.max((b[2] - b[0]) / (W - 2 * pad), (b[3] - b[1]) / (H - top - pad));
    return { k: z, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 - ((top - pad) * z) / 2 };
  }
  /* ---- 카카오맵 연결 ----
   우리 좌표(x, y)는 10m 단위 평면 좌표. 화면의 기준은 cam(가운데 x, y와 배율 k)이고, 카카오맵이 cam을 따라온다.
   카카오맵 확대 레벨은 정수뿐이라, 가까운 레벨을 띄운 뒤 CSS로 늘리거나 줄여 중간 배율을 채운다. */
  const KX = Math.cos((37.56 * Math.PI) / 180) * 11132;
  const toLL = (x, y) => new K.LatLng(37.705 - y / 11100, 126.76 + x / KX);
  const toXY = (lat, lng) => [(lng - 126.76) * KX, (37.705 - lat) * 11100];
  const map = new K.Map($('#kakao'), {
    center: toLL(...S.c),
    level: 9,
    draggable: false,
    scrollwheel: false,
    disableDoubleClick: true,
    disableDoubleClickZoom: true,
    keyboardShortcuts: false,
  });
  const places = new K.services.Places();
  const seoulBounds = () => new K.LatLngBounds(toLL(ALL[0], ALL[3]), toLL(ALL[2], ALL[1]));
  const base$ = $('#kakao');
  let frame = [0, 0];
  const unitAt = (P) =>
    1000 /
    (P.containerPointFromCoords(toLL(cam.x + 500, cam.y)).x -
      P.containerPointFromCoords(toLL(cam.x - 500, cam.y)).x);
  /* 카카오맵을 cam에 맞춘다. 멈췄을 때(still)는 선명한 레벨과 딱 맞는 크기로 정리한다 */
  function place(still) {
    const [W, H] = size();
    let u = unitAt(map.getProjection()),
      s = u / k;
    if (still ? s < 0.75 || s >= 1.5 : s < 0.5 || s > 2.4) {
      const L = Math.min(13, Math.max(1, map.getLevel() - Math.floor(Math.log2(s / 0.75))));
      if (L !== map.getLevel()) {
        map.setLevel(L, { animate: false });
        u = unitAt(map.getProjection());
        s = u / k;
      }
    }
    const need = [Math.ceil(W / s) + 4, Math.ceil(H / s) + 4];
    if (still ? need[0] !== frame[0] || need[1] !== frame[1] : need[0] > frame[0] || need[1] > frame[1]) {
      frame = still ? need : need.map((v) => Math.ceil(v * 1.35));
      Object.assign(base$.style, {
        width: frame[0] + 'px',
        height: frame[1] + 'px',
        left: (W - frame[0]) / 2 + 'px',
        top: (H - frame[1]) / 2 + 'px',
      });
      map.relayout();
    }
    map.setCenter(toLL(cam.x, cam.y));
    align();
    if (still) svg.style.setProperty('--logo', s);
  }
  /* 카카오맵이 실제로 그린 위치를 읽어, 남은 어긋남까지 CSS로 맞춘다 */
  function align() {
    const P = map.getProjection(),
      o = P.coordsFromContainerPoint(new K.Point(frame[0] / 2, frame[1] / 2)),
      [x, y] = toXY(o.getLat(), o.getLng());
    base$.style.transform = `translate(${(x - cam.x) / k}px,${(y - cam.y) / k}px) scale(${unitAt(P) / k})`;
  }
  function look(c) {
    const [W, H] = size();
    k = Math.min(aim(ALL).k * 1.25, Math.max(0.05, c.k));
    cam = {
      k,
      x: Math.min(ALL[2], Math.max(ALL[0], c.x)),
      y: Math.min(ALL[3], Math.max(ALL[1], c.y)),
    };
    vb = [cam.x - (W * k) / 2, cam.y - (H * k) / 2, W * k, H * k];
  }
  let motion = 0;
  const halt = () => {
    cancelAnimationFrame(motion);
    motion = 0;
  };
  /* 카카오맵과 SVG를 같은 프레임에 함께 옮긴다. 따로 옮기면 칠한 칸이 지도에서 미끄러져 보인다 */
  const show = (still) => {
    svg.setAttribute('viewBox', vb.join(' '));
    place(still);
  };
  const render = () => {
    show(false);
    colour(true);
    clearTimeout(soon.t);
    soon.t = setTimeout(settle, 200);
  };
  /* 바로 옮기기 */
  function put(c) {
    halt();
    look(c);
    show(true);
  }
  /* 부드럽게 옮기기 */
  function glide(c) {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return (put(c), soon());
    halt();
    const a = { ...cam },
      t0 = performance.now(),
      z = Math.log(c.k / a.k);
    const step = (t) => {
      const p = Math.min(1, Math.max(0, (t - t0) / 320)),
        e = 1 - (1 - p) ** 3,
        nk = a.k * Math.exp(z * e),
        w = Math.abs(z) < 0.01 ? e : (nk - a.k) / (c.k - a.k);
      look({ k: nk, x: a.x + (c.x - a.x) * w, y: a.y + (c.y - a.y) * w });
      if (p === 1 && c.home) cam.home = 1;
      motion = p < 1 ? requestAnimationFrame(step) : 0;
      render();
    };
    motion = requestAnimationFrame(step);
  }
  const home = () => {
    const R = S.r * 1.7;
    return {
      ...aim(
        S.mode === 'range'
          ? view === 'make'
            ? [S.c[0] - R, S.c[1] - R, S.c[0] + R, S.c[1] + R]
            : box(inRange())
          : ALL,
      ),
      home: 1,
    };
  };
  function fit() {
    put(home());
    cam.home = 1;
  }
  /* 누른 자리(px, py)를 붙잡은 채 배율만 바꾼 cam */
  const around = (px, py, nk) => {
    const [W, H] = size();
    nk = Math.min(aim(ALL).k * 1.25, Math.max(0.05, nk));
    return {
      k: nk,
      x: vb[0] + px * k - (px - W / 2) * nk,
      y: vb[1] + py * k - (py - H / 2) * nk,
    };
  };
  /* 휠은 목표 배율만 바꾸고, 화면이 매 프레임 조금씩 따라간다 */
  let aimK = 0,
    aimAt = [0, 0];
  const roll = (px, py, f) => {
    aimK = Math.min(aim(ALL).k * 1.25, Math.max(0.05, (motion && aimK ? aimK : k) * f));
    aimAt = [px, py];
    if (motion && roll.on) return;
    halt();
    roll.on = true;
    const step = () => {
      const d = Math.log(aimK / k),
        end = Math.abs(d) < 0.004;
      look(around(...aimAt, end ? aimK : k * Math.exp(d * 0.22)));
      motion = end ? 0 : requestAnimationFrame(step);
      if (end) {
        roll.on = false;
        aimK = 0;
      }
      render();
    };
    motion = requestAnimationFrame(step);
  };
  const pan = (dx, dy) => {
    look({ k, x: cam.x - dx * k, y: cam.y - dy * k });
    soon();
  };
  for (const x of ['zoom_changed', 'idle']) K.event.addListener(map, x, align);
  /* 움직이는 동안은 지도와 이름표만, 멈추면 선명하게 정리하고 목록까지 다시 그림 */
  const soon = () => {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        render();
      });
  };
  const settle = () => {
    if (motion || pts.size) return (soon.t = setTimeout(settle, 120));
    show(true);
    colour();
    if (
      S.mode === 'open' &&
      view !== 'make' &&
      !draft &&
      card == null &&
      tool !== 'pin' &&
      document.activeElement?.tagName !== 'INPUT'
    ) {
      draw.list = !!$('#dl')?.open;
      draw();
    }
  };
  let memo = null;
  /* light: 칠한 색은 그대로 두고 이름표와 핀만 새 배율에 맞춤 */
  function colour(light) {
    if (light && !memo) light = false;
    const T = light ? memo.T : tiles(),
      res = view === 'result',
      my = new Set(S.my);
    let num = light ? memo.num : {},
      top = light ? memo.top : [];
    if (!light) {
      const on = new Set(T.map((d) => d.i));
      let N = 1;
      if (res) {
        const { P, R } = ranked();
        N = P.length || 1;
        for (const t of R) num[t.d.i] = t.m;
        top = topOf(R).map((t) => t.d.i);
      }
      P_.forEach((e, i) => {
        const d = D[i],
          f = !on.has(d.i)
            ? 0
            : view === 'make'
              ? S.mode === 'range'
                ? 0.55
                : 0
              : res
                ? (num[d.i] / N) ** 1.6
                : +my.has(d.i);
        {
          const c = f ? `color-mix(in srgb,var(--paint) ${Math.round(f * 100)}%,#fff6ee)` : '';
          e.style.fill = c;
          e.style.setProperty('--c', c);
        }
        e.classList.toggle('off', view === 'make' || !on.has(d.i));
        e.classList.toggle('on', f > 0);
      });
    }
    $('#land').classList.toggle('far', !close() && S.mode === 'open');
    $('#dots').style.display = view === 'make' ? 'none' : '';
    if (!light)
      $('#dots').setAttribute(
        'd',
        T.filter((d) => d.l)
          .map((d) => `M${d.p[0]} ${d.p[1]}h0`)
          .join(''),
      );
    memo = { T, num, top };
    const ringed = res ? sel : view === 'paint' ? card : null;
    $('#ring').setAttribute('d', ringed != null ? ALLST[ringed].path : '');
    const ci = $('#ci'),
      mk = view === 'make' && S.mode === 'range';
    ci.style.display = mk ? '' : 'none';
    if (mk) {
      const c = ci.firstChild;
      c.setAttribute('cx', S.c[0]);
      c.setAttribute('cy', S.c[1]);
      c.setAttribute('r', S.r);
    }
    /* 이름표: 중요한 것부터, 겹치면 생략 */
    const used = [],
      free = (x, y, w, h) => {
        const a = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        if (
          a[2] < vb[0] ||
          a[0] > vb[0] + vb[2] ||
          a[3] < vb[1] ||
          a[1] > vb[1] + vb[3] ||
          used.some((p) => a[0] < p[2] && a[2] > p[0] && a[1] < p[3] && a[3] > p[1])
        )
          return false;
        used.push(a);
        return true;
      };
    const mx = Math.max(0, ...Object.values(num));
    used.push([vb[0], vb[1] + vb[3] - 32 * k, vb[0] + 240 * k, vb[1] + vb[3]]);
    let h = '';
    const fs = 13 * k,
      wOf = (s) => [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 1 : 0.6), 0) * fs;
    /* 멀리서는 추천하는 세 곳과 고른 곳만, 확대하면 역마다 인원수를 보여준다 */
    const badges = () => {
      const first = [...new Set([...(sel != null ? [sel] : []), ...top])];
      const rest = close()
        ? T.map((d) => d.i)
            .filter((i) => !first.includes(i))
            .sort((a, b) => num[b] - num[a] || ALLST[a].h - ALLST[b].h)
        : [];
      for (const i of [...first, ...rest]) {
        const v = num[i],
          { c, n } = ALLST[i];
        if (!v || !free(c[0], c[1] - 9 * k, Math.max(wOf(n), 20 * k), 38 * k)) continue;
        h += `<circle cx="${c[0]}" cy="${c[1] - 16 * k}" r="${11 * k}" fill="${v === mx ? '#1557ff' : '#2d333b'}" stroke="#fff" stroke-width="${1.8 * k}"/><text class="nb" x="${c[0]}" y="${c[1] - 11 * k}" font-size="${14 * k}">${v}</text><text class="gu" x="${c[0]}" y="${c[1] + fs * 0.6}" font-size="${fs}" stroke-width="${4 * k}">${n}</text>`;
      }
    };
    const big = view !== 'make' && close();
    if (big)
      for (const p of pinsNow().filter((p) => p.x != null)) {
        used.push([p.x - 12 * k, p.y - 38 * k, p.x + 12 * k, p.y + 2 * k]);
        const n = p.n.length > 11 ? p.n.slice(0, 10) + '…' : p.n;
        if (free(p.x, p.y + 11 * k, wOf(n), fs * 1.2))
          h += `<text class="pnn" x="${p.x}" y="${p.y + 15 * k}" font-size="${fs}" stroke-width="${3.5 * k}">${esc(n)}</text>`;
      }
    if (mk) {
      const x = S.c[0] + S.r,
        y = S.c[1];
      used.push([x - 20 * k, y - 20 * k, x + 20 * k, y + 20 * k]);
      ci.children[1]?.remove();
      ci.insertAdjacentHTML(
        'beforeend',
        `<g transform="translate(${x} ${y}) scale(${k})"><circle r="16" fill="#1557ff" stroke="#fff" stroke-width="3"/><path d="M-3-5-8 0-3 5M3-5 8 0 3 5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>`,
      );
    } else if (res) badges();
    $('#lb').innerHTML = '<g pointer-events="none">' + h + '</g>';
    const ps =
      view !== 'make'
        ? [...pinsNow().filter((p) => p.x != null), ...(draft ? [{ ...draft, id: 0, mine: role }] : [])]
        : [];
    $('#pn').innerHTML = ps
      .map((p) =>
        big || p.id === 0 || S.final === p.n
          ? `<g transform="translate(${p.x} ${p.y}) scale(${k * 1.1})" pointer-events="none"><ellipse rx="5" ry="1.8" fill="#2d333b" opacity=".25"/>${pinOf(p)}</g>`
          : `<circle cx="${p.x}" cy="${p.y}" r="${5 * k}" fill="${hue(p)}" stroke="#fff" stroke-width="${1.8 * k}" pointer-events="none"/>`,
      )
      .join('');
  }
  function overlay(msg) {
    const t =
      view === 'paint'
        ? tool === 'pin'
          ? draft
            ? ''
            : '지도를 누르거나 아래에서 찾으세요'
          : tool === 'paint' && !S.my.length
            ? '갈 수 있는 곳을 쓱 칠하세요'
            : ''
        : '';
    const bt = (x, n) => `<button data-a="tool" data-x="${x}" aria-pressed="${tool === x}">${n}</button>`;
    over.innerHTML =
      (view === 'paint'
        ? `<div class="seg">${bt('paint', '칠하기')}${bt('hand', '옮기기')}${bt('pin', '<svg class="pi" viewBox="-15 -35 30 36" aria-hidden="true">' + PIN(hue({ mine: role })) + '</svg>핀 꽂기')}</div>`
        : '') + (msg || t ? `<span class="tip">${esc(msg || t)}</span>` : '');
    $('#map').classList.toggle('pan', view !== 'paint' || tool === 'hand');
    /* 마우스 모양도 내 핀 색으로 */
    $('#map').style.setProperty(
      '--cursor',
      `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="-16 -36 32 38">${PIN(hue({ mine: role }))}</svg>`)}") 17 40, crosshair`,
    );
    $('#map').classList.toggle('pin', view === 'paint' && tool === 'pin');
  }
  const pinList = () =>
    pinsNow().length
      ? `<ul>${pinsNow()
          .map(
            (p) =>
              `<li class="pin"><span><button class="lk pl" data-a="seepin" data-x="${p.id}">${esc(p.n)}</button><br><span class="soft"><i class="who" style="background:${hue(p)}"></i>${p.mine === role ? '내가' : esc(josa(p.by === '나' ? (role === 'host' ? '친구' : '주최자') : p.by, '이', '가'))} 추천${!SERVER && p.id < 3 ? ' (예시)' : ''}${/^https?:\/\//.test(p.u) ? ` · <a href="${esc(p.u)}" target="_blank" rel="noopener">링크 보기</a>` : ''}</span></span><span class="row">${p.mine === role && view !== 'result' ? `<button class="b" data-a="unpin" data-x="${p.id}">빼기</button>` : ''}${view === 'result' ? `<span class="soft">좋아요 ${likes(p)}</span>${role === 'host' ? `<button class="b" data-a="fix" data-x="${esc(p.n)}">정하기</button>` : ''}` : `<button class="b" data-a="like" data-x="${p.id}" aria-pressed="${!!p[role]}">좋아요 ${likes(p)}</button>`}</span></li>`,
          )
          .join('')}</ul>`
      : '<p class="soft">아직 꽂힌 핀이 없어요.</p>';
  const ctr = () => (S.cn ? esc(S.cn) + ' 근처' : '지도에서 고른 곳 근처');
  let hits = [],
    pinHits = [],
    pinText = { n: '', u: '' };
  const noPin = () => {
    draft = null;
    pinHits = [];
    pinText = { n: '', u: '' };
  };
  /* 카카오 장소 검색. 검색 결과는 화면에만 쓰고, 사용자가 고른 것만 약속에 남긴다 */
  const toShop = (p) => ({
    id: p.id,
    n: p.place_name,
    sub: p.road_address_name || p.address_name || '',
    kind: (p.category_name || '').split('>').pop().trim(),
    far: +p.distance || 0,
    u: (p.place_url || '').replace(/^http:/, 'https:'),
    p: toXY(+p.y, +p.x),
  });
  const reply = (done) => (a, b, page) => {
    const [list, status] = Array.isArray(a) ? [a, b] : [b, a];
    done(status === K.services.Status.OK ? list.map(toShop) : [], status, page);
  };
  const search = (word, opt, done) => places.keywordSearch(word, reply(done), opt);
  /* 저장된 핀의 위치는 열 때마다 이름으로 다시 검색해, 장소 ID가 같은 것을 찾아 채운다 */
  const locatePins = () => {
    for (const p of S.pins.filter((p) => p.kid && p.x == null))
      search(p.n, { bounds: seoulBounds(), size: 15 }, (l) => {
        const hit = l.find((s) => s.id === p.kid);
        if (hit) {
          [p.x, p.y] = hit.p;
          colour();
        }
      });
  };
  /* 결과 화면의 근처 가게. 버튼을 눌렀을 때만 카카오에 묻고, 결과는 저장하지 않는다 */
  const KINDS = { FD6: '식당', CE7: '카페' };
  let shop = null;
  const SHOP = 70; /* 역에서 700m 안 */
  const askShops = (at, code) => {
    const mine = (shop = { key: at.i, code, at, l: [], wait: true, bad: false, more: null });
    places.categorySearch(
      code,
      reply((l, status, page) => {
        if (shop !== mine) return;
        mine.wait = false;
        mine.bad = status === K.services.Status.ERROR;
        mine.l.push(...l.filter((s) => !mine.l.some((o) => o.id === s.id)));
        mine.more = page?.hasNextPage ? () => page.nextPage() : null;
        showShops();
      }),
      {
        location: toLL(...at.p),
        radius: SHOP * 10,
        sort: K.services.SortBy.DISTANCE,
        size: 15,
      },
    );
  };
  const shopList = () => {
    if (!shop) return '';
    if (shop.wait && !shop.l.length) return '<p class="soft">찾는 중이에요…</p>';
    if (shop.bad) return '<p class="soft">카카오에서 가게를 불러오지 못했어요. 잠시 뒤 다시 눌러보세요.</p>';
    if (!shop.l.length) return `<p class="soft">${shop.at.n} 근처에서 찾은 곳이 없어요.</p>`;
    return `<p class="soft">${shop.at.n}에서 가까운 순서예요. 이름을 누르면 카카오맵에서 리뷰를 볼 수 있어요.</p><ul>${shop.l
      .map((s, i) => {
        const on = S.pins.some((p) => p.kid === s.id);
        return `<li class="pin"><a class="shop" href="${esc(s.u)}" target="_blank" rel="noopener"><b>${esc(s.n)}</b><span class="soft">${esc(s.kind)}${s.far ? ` · ${s.far}m` : ''}</span></a><button class="b" data-a="pinshop" data-x="${i}" ${on ? 'disabled' : ''}>${on ? '꽂았어요' : '핀 꽂기'}</button></li>`;
      })
      .join('')}</ul>${shop.more ? '<button class="b" data-a="moreshops">더 보기</button>' : ''}`;
  };
  const showShops = () => {
    const e = $('#shops');
    if (e) e.innerHTML = shopList();
  };
  const shopBox = (t) => {
    if (shop && shop.key !== t.i) shop = null;
    return `<section><h3>${t.n} 근처에서 뭐 먹지?</h3><div class="row">${Object.entries(KINDS)
      .map(
        ([c, n]) =>
          `<button class="b" data-a="shops" data-x="${c}" aria-pressed="${shop?.code === c}">${n}</button>`,
      )
      .join('')}</div><div id="shops">${shopList()}</div></section>`;
  };
  const hitList = (l, a) =>
    l
      .map(
        (s, i) =>
          `<li><button class="hit" type="button" data-a="${a}" data-x="${i}"><b>${esc(s.n)}</b><span class="soft">${esc(s.sub)}</span></button></li>`,
      )
      .join('');
  const later = (f) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => f(...a), 300);
    };
  };
  const findSpot = later(() => {
    const w = q.trim();
    if (!w) {
      hits = [];
      const e = $('#sf');
      if (e) e.innerHTML = '';
      return;
    }
    search(w, { bounds: seoulBounds(), size: 8 }, (l, st) => {
      if (w !== q.trim()) return;
      hits = l.filter((s) => inSeoul(s.p)).slice(0, 5);
      const e = $('#sf');
      if (e)
        e.innerHTML = hits.length
          ? hitList(hits, 'st')
          : `<li class="soft">${st === K.services.Status.ERROR ? '검색에 문제가 생겼어요. 잠시 뒤 다시 해보세요.' : '서울 안에서 찾지 못했어요.'}</li>`;
    });
  });
  const findPin = later((w) => {
    w = w.trim();
    if (!w) {
      pinHits = [];
      const e = $('#ph');
      if (e) e.innerHTML = '';
      return;
    }
    const where =
      S.mode === 'open'
        ? { bounds: seoulBounds() }
        : { location: toLL(...S.c), radius: Math.min(20000, Math.round(S.r * 15)) };
    search(w, { ...where, size: 15 }, (l) => {
      if ($('#pnm')?.value.trim() !== w) return;
      pinHits = l.filter((s) => inSeoul(s.p)).slice(0, 5);
      const e = $('#ph');
      if (e)
        e.innerHTML = pinHits.length
          ? hitList(pinHits, 'pinhit')
          : '<li class="soft">찾지 못했어요. 지도에서 직접 눌러도 돼요.</li>';
    });
  });
  /* 출발역 찾기: 앱에 든 역 이름에서 바로 찾는다 */
  let fromQ = '';
  const fromHits = () => {
    const w = fromQ.replace(/\s/g, '').replace(/역$/, '') || fromQ.trim();
    if (!w) return [];
    return ALLST.filter((s) => s.l && s.s.includes(w))
      .sort((a, b) => b.s.startsWith(w) - a.s.startsWith(w) || a.s.length - b.s.length || a.h - b.h)
      .slice(0, 5);
  };
  const fromList = () => {
    const l = fromHits();
    return l.length
      ? l
          .map(
            (s) =>
              `<li><button class="hit" type="button" data-a="from" data-x="${s.i}"><b>${s.n}</b></button></li>`,
          )
          .join('')
      : fromQ.trim()
        ? '<li class="soft">그런 이름의 역을 찾지 못했어요.</li>'
        : '';
  };
  const fromBox = () =>
    S.from == null
      ? `<section><label>어디서 출발해요?<input type="text" id="fq" autocomplete="off" placeholder="가까운 역 이름" value="${esc(fromQ)}"></label><ul class="found" id="ff">${fromList()}</ul><p class="soft">갈 수 있는 곳을 대신 칠해드려요. 바로 칠해도 괜찮아요.</p></section>`
      : `<section><div class="row"><h3>${ALLST[S.from].n}에서 출발</h3><button class="lk" data-a="nofrom">바꾸기</button></div><div class="row">${MINS.map((m) => `<button class="b" data-a="min" data-x="${m}" aria-pressed="${S.min === m}">${m}분</button>`).join('')}</div><p class="soft">지하철로 약 ${S.min}분 안에 닿는 곳이에요. 안 갈 곳은 문질러 지우세요.</p></section>`;
  /* 출발역이나 시간을 바꿔도 손으로 고친 역은 그대로 둔다 */
  const refill = (from, min) => {
    push();
    S.from = from;
    S.min = min;
    recount();
    if (from == null && S.mode === 'open') S.my = D.map((d) => d.i).filter((i) => S.ed[i]);
  };
  /* 카카오맵 길찾기 화면을 여는 공식 링크 */
  const spot = (s) => {
    const p = toLL(...s.p);
    return `${encodeURIComponent(s.n)},${p.getLat().toFixed(6)},${p.getLng().toFixed(6)}`;
  };
  /* ---- 이동 시간 ---- 카카오에서 그때그때 받아 보여주기만 하고 저장하지 않는다 */
  const WAYS = [
    ['transit', '지하철·버스', 'traffic'],
    ['car', '택시', 'car'],
    ['bike', '자전거', 'bicycle'],
  ];
  let card = null /* 칠하기 화면에서 눌러 본 곳 */,
    trip = null; /* { from, to, got: { 수단: 경로 | 'wait' | 'none' | 'fail' }, pick } */
  const long = (sec) => {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? m + '분' : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
  };
  const ask = (to) => {
    if (S.from == null || S.from === to) return (trip = null);
    if (trip?.to === to && trip.from === S.from) return;
    const mine = (trip = { from: S.from, to, got: {}, pick: null, err: '' });
    if (!SERVER) return;
    const ll = (s) => {
      const p = toLL(...s.p);
      return p.getLng().toFixed(6) + ',' + p.getLat().toFixed(6);
    };
    for (const [w] of WAYS) mine.got[w] = 'wait';
    const done = () => {
      if (trip !== mine) return;
      const e = $('#trip');
      if (e) e.innerHTML = tripBox(ALLST[to]);
    };
    join()
      .then(() =>
        Promise.all(
          WAYS.map(async ([w]) => {
            try {
              const d = await call('GET', `/rooms/${room.id}/route?mode=${w}&to=${ll(ALLST[to])}`, null, {
                'X-From': ll(ALLST[mine.from]),
              });
              mine.got[w] = d.route || 'none';
            } catch (e) {
              mine.got[w] = 'fail';
              mine.err = why(e);
            }
            done();
          }),
        ),
      )
      .catch((e) => {
        for (const [w] of WAYS) mine.got[w] = 'fail';
        mine.err = why(e);
        done();
      });
  };
  const STEP = { walk: '도보', subway: '지하철', bus: '버스' };
  const tripBox = (d) => {
    if (S.from == null) return '';
    if (S.from === d.i) return '<p class="soft">내가 출발하는 곳이에요.</p>';
    if (!trip || trip.to !== d.i) return '<button class="b" data-a="mytrip">내가 가는 시간 보기</button>';
    const cell = ([w, n]) => {
      const g = trip.got[w],
        est = w === 'transit' && (!g || g === 'fail' || g === 'none');
      const [a, b] =
        g === 'wait'
          ? ['…', '']
          : est
            ? [`약 ${about(times(S.from)[d.i])}분`, '시간표 기준']
            : !g || g === 'fail' || g === 'none'
              ? ['—', g === 'none' ? '길이 없어요' : '카카오맵에서']
              : [
                  long(g.sec),
                  w === 'car'
                    ? `약 ${g.fare.toLocaleString('ko')}원`
                    : w === 'bike'
                      ? (g.m / 1000).toFixed(1) + 'km'
                      : g.transfers
                        ? `환승 ${g.transfers}번`
                        : '환승 없이',
                ];
      return `<button class="way" data-a="way" data-x="${w}" aria-pressed="${trip.pick === w}"><span>${n}</span><b>${a}</b><span class="soft">${b}</span></button>`;
    };
    const way = WAYS.find((w) => w[0] === trip.pick),
      g = way && trip.got[way[0]];
    return `<p class="soft">${ALLST[S.from].n}에서</p><div class="ways">${WAYS.map(cell).join('')}</div>${trip.err ? `<p class="soft">${trip.err}</p>` : ''}${
      way
        ? `${
            g?.steps && way[0] === 'transit'
              ? `<ol class="steps">${g.steps
                  .map(
                    (t) =>
                      `<li class="${t.kind}"><b>${STEP[t.kind]}${t.name ? ' ' + esc(t.name) : ''}</b> ${long(t.sec)}${t.from ? `<br><span class="soft">${esc(t.from)} → ${esc(t.to)}</span>` : ''}</li>`,
                  )
                  .join('')}</ol>`
              : ''
          }${way[0] === 'car' && g?.sec ? '<p class="soft">지금 도로 상황 기준이에요. 택시를 잡는 시간은 빠져 있어요.</p>' : ''}<p><a href="https://map.kakao.com/link/by/${way[2]}/${spot(ALLST[S.from])}/${spot(d)}" target="_blank" rel="noopener">카카오맵에서 자세히 보기</a></p>`
        : ''
    }`;
  };
  const INK = { walk: '#5f6875', subway: '#2446c8', bus: '#0b7a43', car: '#2d333b', bike: '#2d333b' };
  /* 고른 이동 수단의 경로를 지도에 그린다 */
  const drawTrip = () => {
    const g = trip?.pick && trip.got[trip.pick],
      show = g?.steps && (view === 'paint' ? card === trip.to : view === 'result');
    const path = (t) =>
      'M' +
      t.line
        .map((q) =>
          toXY(q[1], q[0])
            .map((v) => v.toFixed(1))
            .join(' '),
        )
        .join('L');
    const l = show ? g.steps.filter((t) => t.line.length > 1) : [],
      dot = (s) =>
        `<path d="M${s.p[0]} ${s.p[1]}h0" class="tip0"/><path d="M${s.p[0]} ${s.p[1]}h0" class="tip1"/>`;
    $('#way').innerHTML = l.length
      ? l.map((t) => `<path class="case" d="${path(t)}"/>`).join('') +
        l.map((t) => `<path class="${t.kind}" stroke="${INK[t.kind]}" d="${path(t)}"/>`).join('') +
        dot(ALLST[trip.from]) +
        dot(ALLST[trip.to])
      : '';
    $('#land').classList.toggle('faint', !!l.length);
  };
  const showTrip = () => {
    const g = trip?.got[trip.pick];
    if (!g?.steps) return;
    const p = g.steps.flatMap((t) => t.line.map((q) => toXY(q[1], q[0])));
    if (p.length < 2) return;
    glide(
      aim(
        [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...p.map((q) => q[i % 2]))),
        70,
        34,
      ),
    );
    scrollTo(0, 0);
  };
  const shareBox = () =>
    SERVER ? '<button class="b share" data-a="share">친구에게 링크 보내기</button>' : '';
  const rText = () => `${(S.r / 100).toFixed(1)}km · 고를 곳 ${inRange().length}곳`;
  function draw() {
    document
      .querySelectorAll('nav button')
      .forEach((b) =>
        b.dataset.v === view ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'),
      );
    let h = '';
    if (view === 'make') {
      h = `<h2>어떤 약속인가요?</h2><label>약속 이름<input type="text" id="nm" maxlength="40" placeholder="예: 연말 동아리 모임" value="${esc(S.name)}"></label>
    <section><h3>만날 곳이 대략 정해졌나요?</h3><div class="two"><button class="pick" data-a="mode" data-x="open" aria-pressed="${S.mode === 'open'}"><b>아직이요</b><span class="soft">서울 전체에서</span></button><button class="pick" data-a="mode" data-x="range" aria-pressed="${S.mode === 'range'}"><b>대략 정했어요</b><span class="soft">근처에서</span></button></div></section>
    ${S.mode === 'range' ? `<section><h3 id="ctr">${ctr()}</h3><p class="soft" id="rt">${rText()}</p><label><input type="text" id="sq" aria-label="역이나 장소 찾기" placeholder="역이나 장소 찾기" autocomplete="off" value="${esc(q)}"></label><ul class="found" id="sf">${q.trim() ? hitList(hits, 'st') : ''}</ul><label class="sr">범위 크기<input type="range" id="rg" min="50" max="500" step="10" value="${Math.round(S.r)}"></label></section>` : ''}
    <div class="cta" id="foot">${foot()}</div>`;
    } else if (view === 'paint') {
      const pinning = draft || tool === 'pin';
      const on = new Set(tiles().map((d) => d.i)),
        my = new Set(S.my),
        mine = ST.filter((d) => my.has(d.i) && on.has(d.i)),
        T = listed();
      h = `<div><h2>${esc(S.name || '이름 없는 약속')}</h2><p class="soft">${S.mode === 'range' ? (S.cn ? esc(S.cn) + ' 근처' : '지정한 범위') + ' · ' : ''}${SERVER ? `${people().length}명 응답` : '4명 응답 (예시 데이터)'}</p></div>
    ${S.mode === 'open' ? fromBox() : ''}
    <label><input type="text" id="me" maxlength="12" aria-label="이름" placeholder="내 이름" value="${esc(S.me)}"></label>
    ${
      S.my.length || undo.length
        ? `<section><p>${
            mine.length
              ? mine
                  .slice(0, 3)
                  .map((d) => d.n)
                  .join(', ') + (mine.length > 3 ? ` 등 ${mine.length}곳` : '')
              : '<span class="soft">아직 칠한 곳이 없어요</span>'
          }</p><div class="row"><button class="b" data-a="undo" ${undo.length ? '' : 'disabled'}>되돌리기</button><button class="b" data-a="clear" ${S.my.length ? '' : 'disabled'}>지우기</button></div></section>`
        : ''
    }
    ${role === 'host' ? shareBox() : ''}
    <details ${draw.list ? 'open' : ''} id="dl"><summary>목록에서 고르기</summary><div class="row">${T.map((t) => `<button class="b" data-a="tog" data-x="${t.i}" aria-pressed="${my.has(t.i)}">${t.n}</button>`).join('')}</div>${T.length === 40 ? '<p class="soft">지도를 확대하면 그 근처가 더 나와요.</p>' : ''}</details>
    ${pinsNow().length ? `<section><h3>핀 꽂은 가게와 장소</h3>${pinList()}</section>` : ''}
    ${SERVER ? (role === 'guest' && answered() ? '<button class="lk" data-a="peek">결과 보기</button>' : '') : role === 'host' ? '<button class="lk" data-a="guest">친구가 보는 화면 열기</button>' : ''}
    <div class="cta"><button class="go" data-a="done">${SERVER ? (answered() ? '고친 응답 보내기' : '응답 보내기') : role === 'host' ? '결과 보기' : '응답 보내기'}</button></div>`;
      /* 지도에서 한 곳을 누르면 그곳까지 걸리는 시간을 보고 갈지 정한다 */
      if (card != null) {
        const d = ALLST[card],
          can = my.has(card);
        h = `<section class="box" id="card"><div class="head"><h3>${d.n}</h3><button class="lk" data-a="closecard">닫기</button></div><div class="two"><button class="b" data-a="can" data-x="1" aria-pressed="${can}">갈 수 있어요</button><button class="b" data-a="can" data-x="" aria-pressed="${!can && S.ed[card] === false}">어려워요</button></div><div id="trip">${tripBox(d)}</div>${S.from == null ? `<label>어디서 출발해요?<input type="text" id="fq" autocomplete="off" placeholder="가까운 역 이름" value="${esc(fromQ)}"></label><ul class="found" id="ff">${fromList()}</ul><p class="soft">출발지를 넣으면 가는 시간이 나와요.</p>` : ''}</section>`;
      }
      /* 핀을 꽂는 동안에는 핀 칸만 보여준다 */
      if (pinning)
        h =
          `<form id="pf" class="box"><h3>${draft ? '여기에 핀을 꽂을게요' : '가고 싶은 곳에 핀을 꽂아요'}</h3><label>가게나 장소 이름<input type="text" id="pnm" maxlength="40" autocomplete="off" required placeholder="이름으로 찾기" value="${esc(pinText.n)}"></label><ul class="found" id="ph">${hitList(pinHits, 'pinhit')}</ul>${draft ? `<label>지도 링크 (선택)<input type="url" id="pu" placeholder="https://" value="${esc(pinText.u)}"></label>` : ''}<div class="two"><button class="b" type="button" data-a="nopin">취소</button><button class="go" ${draft ? '' : 'disabled'}>핀 꽂기</button></div></form>` +
          (pinsNow().length ? `<section><h3>핀 꽂은 가게와 장소</h3>${pinList()}</section>` : '');
    } else {
      const { P, R } = ranked(),
        m = R[0].m,
        same = R.filter((t) => t.m === m).length,
        top = topOf(R),
        host = role === 'host';
      const cur = R.find((t) => t.d.i === sel) || R[0],
        no = P.map((p) => p.n).filter((n) => !cur.who.includes(n)),
        name = cur.d.n,
        all = m === P.length;
      const far = (t) => (t.known ? `가장 먼 사람이 약 ${about(t.far)}분` : '');
      h = S.final
        ? `<div class="box"><p>${esc(S.name || '약속')} 장소</p><h2>${esc(ro(S.final))} 정했어요</h2>${host ? '<div class="two"><button class="b" data-a="copy">문구 복사</button><button class="b" data-a="reopen">다시 고르기</button></div>' : ''}</div>`
        : `<div><h2>${m < 2 ? '아직 겹친 곳이 없어요' : `${josa(R[0].d.n, '이', '가')} 가장 좋아요`}</h2><p class="soft">${m < 2 ? (SERVER ? `지금까지 ${P.length}명이 응답했어요` : '') : `${P.length}명 ${all ? '모두' : `중 ${m}명이`} 갈 수 있는 곳이 ${same}곳이에요${R[0].known > 1 && same > 1 ? '. 가장 먼 사람이 덜 걸리는 순서예요' : ''}`}${(SERVER ? answered() : S.my.length) ? '' : `${m < 2 && !SERVER ? '' : '. '}내 응답은 아직 없어요`}</p></div>${m < 2 ? shareBox() : ''}`;
      h += `<section class="rank"><ol>${top
        .map(
          (t) =>
            `<li><button data-a="sel" data-x="${t.d.i}" aria-pressed="${t === cur}"><span><b>${t.d.n}</b><span class="sub">${far(t)}</span></span><span>${t.m}명</span><i style="--w:${(t.m / P.length) * 100}%"></i></button></li>`,
        )
        .join('')}</ol></section>
    <section class="box"><h3>${name}</h3><p>갈 수 있어요: ${cur.who.map(esc).join(', ') || '없음'}${no.length ? `<br><span class="soft">어려워요: ${no.map(esc).join(', ')}</span>` : ''}${cur.known ? `<br><span class="soft">${far(cur)} 걸려요${cur.known < cur.m ? ` (출발지를 적은 ${cur.known}명 기준)` : ''}</span>` : ''}</p>
    <div id="trip">${tripBox(cur.d)}</div>
    ${host ? `<button class="go" data-a="fix" data-x="${esc(name)}">${ro(name)} 정하기</button>` : ''}</section>
    ${shopBox(cur.d)}
    ${pinsNow().length ? `<section><h3>핀 꽂은 가게와 장소</h3>${pinList()}</section>` : ''}
`;
    }
    if (view === 'result' && role === 'guest' && !S.final)
      h += '<div class="cta"><button class="b" data-a="again">내 응답 고치기</button></div>';
    else if (view === 'result')
      h +=
        '<p class="soft end">이동 시간은 지하철 시간표 기준이에요. 역에서 떨어진 동네는 버스나 걷는 시간을 어림해 더했어요.<br>시간표: 서울 열린데이터광장, vuski/seoulsubway · 역 자료: © OpenStreetMap 기여자 · 서울과 동네 경계: 통계청 · 동네 중심: 소상공인시장진흥공단</p>';
    $('nav').hidden = role === 'guest' || (SERVER && !room);
    $('#hostbtn').hidden = SERVER || role !== 'guest';
    panel.innerHTML = h;
    overlay();
    colour();
    drawTrip();
    save();
  }
  const pts = new Map();
  const hashOf = (v) =>
    SERVER
      ? v + (room ? '/' + room.id : '')
      : role === 'guest'
        ? v === 'result'
          ? 'join-result'
          : 'join'
        : v;
  const same = () =>
    base && S.mode === base.mode && (S.mode === 'open' || (S.r === base.r && dist(S.c, base.c) < 1));
  const used0 = () => S.my.length || S.other?.my.length || S.final || S.pins.some((p) => p.mine);
  const recent = () => {
    const l = Object.entries(shelf()).sort((a, b) => b[1].at - a[1].at)[0];
    return l
      ? `<button class="b" data-a="open" data-x="${l[0]}">최근 약속 열기: ${esc(l[1].name || '이름 없는 약속')}</button>`
      : '';
  };
  const foot = () =>
    SERVER
      ? !room
        ? `<button class="go" data-a="start">조율 시작하기</button>${recent()}`
        : same()
          ? '<button class="go" data-a="keep">이어서 하기</button><button class="b" data-a="start">새 약속 만들기</button>'
          : '<p class="soft">범위를 바꾸면 새 약속이 만들어져요. 지금 약속은 그대로 남아요.</p><button class="go" data-a="start">새 약속 만들기</button>'
      : !used0()
        ? '<button class="go" data-a="start">조율 시작하기</button>'
        : same()
          ? '<button class="go" data-a="keep">이어서 하기</button><button class="b" data-a="start">응답 지우고 새로 시작하기</button>'
          : '<p class="soft">새로 시작하면 지금까지의 응답이 지워져요.</p><button class="go" data-a="start">새로 시작하기</button>';
  /* 내가 좋아요 = 하트, 정해진 곳 = 체크, 나머지 = 동그라미 */
  const pinOf = (p) =>
    S.final === p.n
      ? DROP(hue(p)) +
        '<path d="M-5.4-19.8-1.6-16 5.6-23.6" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'
      : p[role]
        ? DROP(hue(p)) +
          '<path d="M0-13.2C-4.2-16.4-6.8-18.8-6.8-21.9A3.6 3.6 0 0 1 0-23.6 3.6 3.6 0 0 1 6.8-21.9C6.8-18.8 4.2-16.4 0-13.2Z" fill="#fff"/>'
        : PIN(hue(p));
  const homeK = () => aim(box(inRange())).k,
    close = () => (S.mode === 'range' ? k < homeK() * 0.85 : k < NEAR);
  const toPin = (p) => {
    glide({ k: Math.min(k, S.mode === 'range' ? homeK() * 0.5 : 0.8), x: p.x, y: p.y });
    scrollTo(0, 0);
  };
  const setMy = (s) => {
    S.my = [...s];
  };
  const go = (v, t) => {
    if (role === 'guest' && v === 'make') v = 'paint';
    if (SERVER && !room) v = 'make';
    /* 약속 이름만 바꿨으면 바로 반영한다 */
    if (SERVER && view === 'make' && v !== 'make' && role === 'host' && S.name !== room.state.plan.name)
      send('PUT', '', { name: S.name }).then((ok) => ok && draw());
    if (v === 'make') {
      base ??= { mode: S.mode, c: S.c, cn: S.cn, r: S.r };
    } else if (base) {
      Object.assign(S, base);
      base = null;
    }
    view = v;
    sel = null;
    card = trip = null;
    noPin();
    if (tool === 'pin') tool = 'paint';
    fit();
    draw();
    panel.scrollTop = 0;
    if (!t) scrollTo(0, 0);
    const H = hashOf(v);
    if (location.hash !== '#' + H) location.hash = H;
  };
  const A = {
    mode(x) {
      if (S.mode === x) return;
      S.mode = x;
      fit();
      draw();
      scrollTo(0, 0);
    },
    st(x) {
      const s = hits[x];
      S.c = s.p;
      S.cn = s.n;
      q = '';
      hits = [];
      fit();
      draw();
    },
    pinhit(x) {
      const s = pinHits[x];
      draft = { x: s.p[0], y: s.p[1], kid: s.id };
      pinHits = [];
      pinText = { n: s.n, u: s.u || '' };
      glide({ k: Math.min(k, 1.2), x: s.p[0], y: s.p[1] });
      draw();
      $('#pf .go').focus({ preventScroll: true });
    },
    zin() {
      const [W, H] = size();
      glide(around(W / 2, H / 2, k * 0.55));
    },
    zout() {
      const [W, H] = size();
      glide(around(W / 2, H / 2, k / 0.55));
    },
    fit() {
      glide(home());
      sel = null;
      draw();
    },
    async start() {
      if (SERVER) {
        if (busy) return;
        busy = true;
        const { name, mode, c, cn, r } = S;
        try {
          const n = await call('POST', '/rooms', { name, mode, c, cn, r });
          room = { ...n };
          role = 'host';
          reset();
          apply(await call('GET', '/rooms/' + n.id));
        } catch (e) {
          if (room && !room.state) room = null;
          return say(why(e));
        } finally {
          busy = false;
        }
      } else reset();
      base = null;
      tool = 'paint';
      go('paint');
    },
    fresh() {
      location.hash = 'make';
      location.reload();
    },
    retry() {
      location.reload();
    },
    open(x) {
      location.hash = 'paint/' + x;
    },
    peek() {
      go('result');
    },
    async share() {
      const url = location.href.split('#')[0] + '#paint/' + room.id,
        title = `${S.name || '약속'} 장소 같이 정해요`;
      if (navigator.share && matchMedia('(pointer:coarse)').matches)
        try {
          return await navigator.share({ title, text: title, url });
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      try {
        await navigator.clipboard.writeText(`${title}\n${url}`);
        say('링크를 복사했어요. 단톡방에 붙여넣으세요');
      } catch {
        prompt('이 링크를 복사해서 보내세요', url);
      }
    },
    closecard() {
      card = trip = null;
      draw();
    },
    can(x) {
      push();
      const s = new Set(S.my),
        n = ALLST[card].n;
      if (x) s.add(card);
      else s.delete(card);
      S.ed[card] = !!x;
      setMy(s);
      A.closecard();
      overlay(x ? `${n}, 갈 수 있어요` : `${n}, 뺐어요`);
    },
    mytrip() {
      const i = sel ?? ranked().R[0].d.i;
      sel = i;
      ask(i);
      draw();
    },
    way(x) {
      trip.pick = trip.pick === x ? null : x;
      draw();
      showTrip();
    },
    keep() {
      go('paint');
    },
    guest() {
      be('guest');
      tool = 'paint';
      go('paint');
    },
    host() {
      be('host');
      tool = 'paint';
      go('paint');
    },
    again() {
      go('paint');
    },
    tool(x) {
      tool = x;
      card = trip = null;
      noPin();
      draw();
    },
    from(x) {
      refill(+x, S.min);
      fromQ = '';
      trip = null;
      if (card != null) ask(card);
      draw();
    },
    min(x) {
      refill(S.from, +x);
      draw();
    },
    nofrom() {
      refill(null, S.min);
      trip = null;
      draw();
      $('#fq').focus();
    },
    undo() {
      Object.assign(S, undo.pop());
      draw();
    },
    clear() {
      push();
      S.my = [];
      S.ed = {};
      S.from = null;
      draw();
    },
    tog(x) {
      push();
      const s = new Set(S.my);
      if (!s.delete(+x)) s.add(+x);
      S.ed[x] = s.has(+x);
      setMy(s);
      draw();
    },
    async done() {
      const on = new Set(tiles().map((d) => d.i)),
        spots = S.my.filter((i) => on.has(i));
      if (!spots.length) return say('갈 수 있는 곳을 하나 이상 칠해 주세요');
      if (!S.me.trim()) {
        say('이름을 적어 주세요');
        return $('#me').focus();
      }
      if (SERVER) {
        const t = S.from == null ? null : times(S.from);
        const ok = await send('PUT', '/me', {
          name: S.me.trim(),
          spots,
          mins: t ? spots.map((i) => Math.min(600, about(t[i]))) : [],
        });
        if (!ok) return;
        keepMe();
      }
      go('result');
    },
    shops(x) {
      const d = sel != null ? ALLST[sel] : ranked().R[0].d;
      if (shop?.code === x) shop = null;
      else {
        sel = d.i;
        askShops(d, x);
      }
      draw();
    },
    moreshops() {
      const f = shop?.more;
      if (!f) return;
      shop.more = null;
      f();
    },
    async pinshop(x) {
      const s = shop.l[x];
      if (await addPin({ n: s.n, u: s.u, kid: s.id, x: s.p[0], y: s.p[1] })) say('핀을 꽂았어요');
      draw();
    },
    seepin(x) {
      const p = S.pins.find((p) => p.id == x);
      if (p.x == null) return say('지도에서 위치를 찾지 못했어요. 링크로 확인해 주세요');
      toPin(p);
      draw();
    },
    nopin() {
      noPin();
      tool = 'paint';
      draw();
    },
    async unpin(x) {
      if (SERVER) await send('DELETE', '/pins/' + x);
      else S.pins = S.pins.filter((p) => p.id != x);
      draw();
    },
    async like(x) {
      const p = S.pins.find((p) => p.id == x);
      if (SERVER) await send('PUT', '/pins/' + x, { like: !p[role] });
      else p[role] = p[role] ? 0 : 1;
      draw();
    },
    sel(x) {
      sel = +x;
      trip = null;
      draw();
    },
    async fix(x) {
      if (SERVER) await send('PUT', '', { final: x });
      else S.final = x;
      draw();
      panel.scrollTop = 0;
    },
    async reopen() {
      if (SERVER) await send('PUT', '', { final: null });
      else S.final = null;
      draw();
    },
    async copy() {
      try {
        await navigator.clipboard.writeText(`${S.name || '약속'} 장소는 ${ro(S.final)} 정했어요!`);
        say('복사했어요. 단톡방에 붙여넣으세요');
      } catch {
        say('복사하지 못했어요');
      }
    },
  };
  const addPin = async (p) => {
    if (SERVER) {
      if (p.kid) spots$[p.kid] = [p.x, p.y];
      return send('POST', '/pins', p.kid ? { n: p.n, u: p.u, kid: p.kid } : p);
    }
    S.pins.push({ id: Date.now(), ...p, by: S.me.trim() || '나', mine: role, [role]: 1, l: 0 });
    return true;
  };
  const push = () => {
    undo.push({ my: S.my.slice(), ed: { ...S.ed }, from: S.from, min: S.min });
    if (undo.length > 50) undo.shift();
  };
  function reset() {
    S.my = [];
    S.ed = {};
    S.from = null;
    S.min = 40;
    fromQ = '';
    S.other = null;
    S.final = null;
    undo = [];
    S.pins = SERVER ? [] : samplePins(S.c);
    card = trip = null;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (b) {
      if (b.closest('.zoom') && b.dataset.a !== 'fit') return A[b.dataset.a]();
      draw.list = !!$('#dl')?.open;
      const f = [b.dataset.a, b.dataset.x];
      A[f[0]](f[1]);
      if (!document.activeElement || document.activeElement === document.body)
        [...document.querySelectorAll('[data-a="' + f[0] + '"]')]
          .find((n) => n.dataset.x === f[1])
          ?.focus({ preventScroll: true });
    }
    const n = e.target.closest('[data-v]');
    if (n) go(n.dataset.v);
  });
  panel.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'nm') S.name = t.value;
    if (t.id === 'me') S.me = t.value;
    if (t.id === 'sq') {
      q = t.value;
      findSpot();
    }
    if (t.id === 'fq') {
      fromQ = t.value;
      $('#ff').innerHTML = fromList();
    }
    if (t.id === 'pu') pinText.u = t.value;
    if (t.id === 'pnm') {
      pinText.n = t.value;
      /* 이름을 바꾸면 더는 고른 그 가게가 아니다 */
      if (draft) delete draft.kid;
      findPin(t.value);
    }
    if (t.id === 'rg') {
      S.r = +t.value;
      $('#rt').textContent = rText();
      $('#foot').innerHTML = foot();
      fit();
      colour();
    }
    save();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'fq' && !e.isComposing) {
      const s = fromHits()[0];
      if (s) A.from(s.i);
    }
  });
  panel.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = $('#pnm').value.trim();
    if (!n || !draft) return;
    const p = { ...draft, n, u: $('#pu').value.trim() };
    if (!(await addPin(p))) return;
    toPin(p);
    noPin();
    tool = 'paint';
    draw();
  });
  /* 손가락 하나: 칠하기 또는 옮기기 · 둘: 확대와 이동 · 휠: 확대 */
  /* 붓: 누른 자리의 칸과, 화면에서 손가락 굵기(14px) 안에 중심이 든 칸. 확대할수록 하나씩 고르게 된다 */
  const at = (p, wide) => {
    if (!inSeoul(p)) return [];
    const T = tiles(),
      d =
        T.find((d) => holds(d, p)) ||
        (S.mode === 'open' && T.reduce((a, b) => (dist(a.p, p) < dist(b.p, p) ? a : b)));
    if (!d) return [];
    return wide ? [d, ...T.filter((o) => o !== d && dist(o.p, p) < 14 * k)] : [d];
  };
  const loc = (e) => {
    const r = svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const xy = (e) => {
    const p = loc(e);
    return [vb[0] + p[0] * k, vb[1] + p[1] * k];
  };
  let brush = null,
    act = null,
    pinch = null;
  const two = () => {
    const [a, b] = [...pts.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(20, dist(a, b)) };
  };
  const live = () => {
    const c = $('#ctr'),
      r = $('#rt'),
      g = $('#rg');
    if (c) c.textContent = S.cn ? S.cn + ' 근처' : '지도에서 고른 곳 근처';
    if (r) r.textContent = rText();
    if (g) g.value = S.r;
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        colour();
      });
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    halt();
    roll.on = false;
    e.preventDefault();
    document.activeElement?.blur?.();
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {}
    pts.set(e.pointerId, loc(e));
    if (pts.size === 2) {
      if (brush) {
        Object.assign(S, undo.pop());
        brush = null;
        colour();
      }
      act = null;
      pinch = two();
      return;
    }
    if (pts.size > 2) return;
    const p = xy(e),
      mk = view === 'make' && S.mode === 'range',
      t = view === 'paint' && tool === 'paint' ? at(p, 1) : [];
    act = { t: 'pan', p: loc(e), s: loc(e) };
    if (mk) {
      if (dist(p, [S.c[0] + S.r, S.c[1]]) < 28 * k) act.t = 'size';
      else if (dist(p, S.c) < S.r) {
        act.t = 'move';
        act.o = [S.c[0] - p[0], S.c[1] - p[1]];
      }
    } else if (t.length) {
      /* 문지르기 시작해야 칠한다. 그냥 누르면 end에서 이동 시간 카드를 연다 */
      act.t = 'brush';
      act.hit = t;
      act.from = p;
    }
    if (act.t !== 'brush') $('#map').classList.add('drag');
  });
  const dab = (t) => {
    if (!t.length) return;
    for (const d of t) {
      if (brush.on) brush.s.add(d.i);
      else brush.s.delete(d.i);
      S.ed[d.i] = brush.on;
    }
    setMy(brush.s);
    colour();
    const s = t.length > 1 ? ST.find((d) => t.includes(d)) : t[0];
    overlay(s.n + (t.length > 1 ? ` 외 ${t.length - 1}곳` : ''));
  };
  svg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const l = loc(e);
    pts.set(e.pointerId, l);
    if (pinch) {
      if (pts.size < 2) return;
      const n = two();
      const c = around(pinch.x, pinch.y, (k * pinch.d) / n.d);
      look({ k: c.k, x: c.x - (n.x - pinch.x) * c.k, y: c.y - (n.y - pinch.y) * c.k });
      soon();
      pinch = n;
      return;
    }
    if (!act) return;
    if (!act.moved && dist(l, act.s) < 6) return;
    if (act.t === 'brush' && !act.moved) {
      if (card != null) A.closecard();
      push();
      brush = { on: !S.my.includes(act.hit[0].i), p: act.from, s: new Set(S.my) };
      dab(act.hit);
    }
    act.moved = 1;
    if (act.t === 'pan') pan(l[0] - act.p[0], l[1] - act.p[1]);
    else if (act.t === 'move') {
      const p = xy(e);
      S.c = [p[0] + act.o[0], p[1] + act.o[1]];
      S.c = [Math.min(ALL[2], Math.max(ALL[0], S.c[0])), Math.min(ALL[3], Math.max(ALL[1], S.c[1]))];
      S.cn = near(S.c, 14)?.n || '';
      live();
    } else if (act.t === 'size') {
      S.r = Math.min(500, Math.max(50, dist(xy(e), S.c)));
      live();
    } else if (brush) {
      const a = brush.p,
        b = xy(e),
        n = Math.max(1, Math.ceil(dist(a, b) / (8 * k)));
      const hit = new Set();
      for (let i = 1; i <= n; i++)
        for (const d of at([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], 1)) hit.add(d);
      dab([...hit]);
      brush.p = b;
    }
    act.p = l;
  });
  const end = (e, cancel) => {
    if (!pts.delete(e.pointerId)) return;
    if (pinch) {
      if (!pts.size) {
        pinch = null;
        soon();
      }
      return;
    }
    const a = act;
    act = null;
    $('#map').classList.remove('drag');
    if (!a) return;
    if (brush) {
      brush = null;
      draw.list = !!$('#dl')?.open;
      return draw();
    }
    if (cancel) return;
    const mk = view === 'make' && S.mode === 'range';
    if (a.moved) {
      if (a.t === 'move') {
        const s = near(S.c, 14);
        if (s) S.c = s.p;
      }
      if (a.t !== 'pan') {
        if (
          S.c[0] - S.r < vb[0] ||
          S.c[0] + S.r > vb[0] + vb[2] - 24 * k ||
          S.c[1] - S.r < vb[1] ||
          S.c[1] + S.r > vb[1] + vb[3]
        )
          fit();
        draw();
      } else soon();
      return;
    }
    const p = xy(e);
    if (mk) {
      if (a.t === 'size') return;
      const s = near(p, 24);
      S.c = s ? s.p : p;
      S.cn = s ? s.n : '';
      return draw();
    }
    if (view === 'result') {
      const t = at(p)[0];
      if (t) {
        sel = t.i;
        trip = null;
        draw();
      }
    } else if (a.t === 'brush') {
      card = a.hit[0].i;
      trip = null;
      ask(card);
      draw();
      if (S.from == null) overlay('문지르면 여러 곳을 칠할 수 있어요');
    } else if (view === 'paint' && tool === 'paint' && !at(p, 1).length)
      say(!inSeoul(p) ? '지금은 서울 안에서만 고를 수 있어요' : '정한 범위 밖이에요');
    else if (view === 'paint' && tool === 'pin') {
      if (!inSeoul(p)) return say('지금은 서울 안에서만 고를 수 있어요');
      draft = { x: p[0], y: p[1] };
      /* 멀리서 눌렀으면 확대해서 자리를 다시 맞출 수 있게 한다 */
      if (k > 1.5) glide({ k: 1.2, x: p[0], y: p[1] });
      draw();
      overlay('자리가 다르면 다시 누르세요');
      setTimeout(() => $('#pnm')?.focus(), 0);
    }
  };
  svg.addEventListener('pointerup', (e) => end(e));
  svg.addEventListener('pointercancel', (e) => end(e, 1));
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1),
        p = loc(e);
      roll(p[0], p[1], Math.exp(Math.max(-120, Math.min(120, d)) * (e.ctrlKey ? 0.012 : 0.0028)));
    },
    { passive: false },
  );
  for (const x of ['gesturestart', 'gesturechange']) $('#map').addEventListener(x, (e) => e.preventDefault());
  const route = () => {
    const h = location.hash.slice(1),
      g = /^join/.test(h);
    return {
      r: g ? 'guest' : 'host',
      v: g
        ? h === 'join-result'
          ? 'result'
          : 'paint'
        : ['make', 'paint', 'result'].includes(h)
          ? h
          : 'paint',
    };
  };
  /* 서버 약속의 주소: #paint/약속ID */
  const where = () => {
    const [v, id] = location.hash.slice(1).split('/');
    return {
      v: ['make', 'paint', 'result'].includes(v) ? v : 'paint',
      id: /^[A-Za-z0-9]{12}$/.test(id || '') ? id : null,
    };
  };
  const enter = async () => {
    const { v, id } = where();
    if (!id) return go('make');
    const rec = shelf()[id];
    room = { id, member: rec?.member, token: rec?.token };
    role = rec?.member === 1 ? 'host' : 'guest';
    if (rec) for (const x of ['me', 'my', 'ed', 'from', 'min']) S[x] = rec[x] ?? S[x];
    try {
      const st = await call('GET', '/rooms/' + id);
      apply(st);
      recount();
      go(v);
    } catch (e) {
      room = null;
      $('nav').hidden = true;
      panel.innerHTML = `<h2>약속을 열지 못했어요</h2><p>${why(e)}</p><button class="go" data-a="${e.message === 'no_room' ? 'fresh' : 'retry'}">${e.message === 'no_room' ? '새 약속 만들기' : '다시 해보기'}</button>`;
    }
  };
  addEventListener('hashchange', () => {
    if (SERVER) {
      const x = where();
      if (x.id !== (room?.id ?? null) && x.id) return location.reload();
      if (x.v !== view && room) go(x.v);
      return;
    }
    const x = route();
    if (x.v !== view || x.r !== role) {
      be(x.r);
      go(x.v);
    }
  });
  if (!SERVER) be(role);
  view = SERVER ? 'make' : route().v;
  if (view === 'make') base = { mode: S.mode, c: S.c, cn: S.cn, r: S.r };
  fit();
  if (SERVER) {
    panel.innerHTML = '<p class="soft">불러오는 중이에요…</p>';
    colour();
    enter();
    setInterval(poll, 10000);
    document.addEventListener('visibilitychange', poll);
  } else {
    draw();
    locatePins();
  }
  const obs = new ResizeObserver(() => {
    const h = !cam || cam.home,
      c = { ...cam };
    frame = [0, 0];
    if (h) fit();
    else put(c);
    colour();
  });
  obs.observe(svg);
}

boot();
