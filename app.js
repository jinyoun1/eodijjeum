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
  let G, STATIONS;
  try {
    [G, STATIONS] = await Promise.all([get('data/areas.json?v=2'), get('data/stations.json?v=1')]);
  } catch {
    return showSetup(
      '지도 데이터를 읽지 못했어요',
      '파일을 바로 열지 말고, 로컬 서버로 실행했는지 확인하세요.',
    );
  }
  start(K, G, STATIONS);
}

function start(K, G, STATIONS) {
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
  /* 지도 좌표 1 = 10m */
  const arcs = G.a.map((f) => {
    const p = [[f[0], f[1]]];
    for (let i = 2; i < f.length; i += 2) {
      const q = p[p.length - 1];
      p.push([q[0] + f[i], q[1] + f[i + 1]]);
    }
    return p;
  });
  const owner = arcs.map(() => []);
  const D = G.d.map(([code, n, polys], i) => {
    const rings = [];
    let path = '',
      best = 0,
      c = [0, 0],
      bb = [1e9, 1e9, -1e9, -1e9];
    for (const poly of polys)
      poly.forEach((ring, ri) => {
        const p = [];
        for (const a of ring) {
          const k = a < 0 ? ~a : a;
          owner[k].push(i);
          const q = a < 0 ? arcs[k].slice().reverse() : arcs[k];
          p.push(...(p.length ? q.slice(1) : q));
        }
        path += 'M' + p.map((q) => q.join(' ')).join('L') + 'Z';
        rings.push(p);
        let A = 0,
          x = 0,
          y = 0;
        for (let j = 0; j < p.length; j++) {
          const a = p[j],
            b = p[(j + 1) % p.length],
            w = a[0] * b[1] - b[0] * a[1];
          A += w;
          x += (a[0] + b[0]) * w;
          y += (a[1] + b[1]) * w;
          bb = [Math.min(bb[0], a[0]), Math.min(bb[1], a[1]), Math.max(bb[2], a[0]), Math.max(bb[3], a[1])];
        }
        if (!ri && Math.abs(A) > best) {
          best = Math.abs(A);
          c = [x / 3 / A, y / 3 / A];
        }
      });
    return { i, n, g: code.slice(0, 5), path, rings, c, bb, area: best };
  });
  const GU = Object.entries(G.gu)
    .map(([k, n]) => {
      const d = D.filter((x) => x.g === k),
        A = d.reduce((s, x) => s + x.area, 0);
      return {
        k,
        n,
        d: d.map((x) => x.i),
        c: [0, 1].map((j) => d.reduce((s, x) => s + x.c[j] * x.area, 0) / A),
      };
    })
    .sort((a, b) => a.n.localeCompare(b.n, 'ko'));
  const guOf = (k) => GU.find((g) => g.k === k),
    line = (a) => 'M' + a.map((q) => q.join(' ')).join('L');
  let guLine = '';
  owner.forEach((o, k) => {
    if (o.length === 1 || D[o[0]].g !== D[o[1]].g) guLine += line(arcs[k]);
  });
  const HOT =
    '홍대입구 강남 건대입구 잠실 여의도 서울역 사당 성수 혜화 신촌 종로3가 왕십리 이태원 고속터미널 신림 노원 신도림 목동 연신내 청량리 천호 수유 발산 상봉 합정 명동 광화문 용산 삼성 신사 군자 영등포 서울대입구 성신여대입구 문정'.split(
      ' ',
    );
  const inside = (d, p) => {
    if (p[0] < d.bb[0] || p[0] > d.bb[2] || p[1] < d.bb[1] || p[1] > d.bb[3]) return false;
    let c = false;
    for (const g of d.rings)
      for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
        const a = g[i],
          b = g[j];
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
          c = !c;
      }
    return c;
  };
  const ST = STATIONS.map(([a, x, y, l]) => {
    const s = a.replace(/ *\(.*/, ''),
      h = HOT.indexOf(s),
      p = [x, y];
    return {
      s,
      n: s.endsWith('역') ? s : s + '역',
      p,
      l,
      h: h < 0 ? 99 - l * 10 : h - 99,
      d: D.find((d) => inside(d, p))?.i,
    };
  })
    .filter((s) => s.d !== undefined)
    .sort((a, b) => a.h - b.h);
  const stIn = (t) =>
    ST.filter((s) => t.d.includes(s.d))
      .slice(0, 3)
      .map((s) => s.s)
      .join(', ');
  const near = (p, px) =>
    ST.filter((s) => dist(s.p, p) < px * k).sort((a, b) => dist(a.p, p) - dist(b.p, p))[0];
  /* 가상의 친구들 */
  const F = [
    { n: '민서', o: { 마포구: ['서교동', '연남동', '합정동'], 서대문구: 0, 은평구: 0 }, a: -2.4 },
    { n: '도윤', o: { 마포구: 0, 영등포구: 0, 용산구: 0 }, a: 0.6 },
    { n: '하은', o: { 용산구: 0, 성동구: 0, 중구: 0, 종로구: 0 }, a: -0.3 },
    { n: '지호', o: { 마포구: ['서교동', '합정동', '망원1동'], 영등포구: 0, 동작구: 0 }, a: 1.8 },
  ];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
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
    pins: samplePins(ST[0].p),
    final: null,
    role: 'host',
    other: null,
  };
  try {
    const o = JSON.parse(localStorage.eodijjeumKakao);
    if (o && Array.isArray(o.my)) S = { ...S, ...o };
  } catch {}
  let raf = 0,
    unit = '';
  let view = 'paint',
    tool = 'paint',
    sel = null,
    undo = [],
    draft = null,
    vb = [0, 0, 1, 1],
    k = 1,
    cam = null,
    q = '',
    role = /^#join/.test(location.hash) ? 'guest' : 'host',
    base = null; /* base: 만들기에서 고치는 동안 지켜 둘 원래 설정 */
  const NEAR = 3.4; /* 이보다 확대하면 구 대신 동 단위 */
  /* 카카오 검색에서 고른 핀은 장소 ID, 링크, 사용자가 확인한 이름만 남기고 좌표는 저장하지 않는다 */
  const save = () => {
    const pins = S.pins.map((p) => (p.kid ? { ...p, x: undefined, y: undefined } : p));
    try {
      localStorage.eodijjeumKakao = JSON.stringify({ ...S, pins, ...(base || {}) });
    } catch {}
  };
  /* 예시 핀은 '대략 정했어요'에서만, 직접 꽂은 핀은 어디서나 보인다 */
  const pinsNow = () => (S.mode === 'range' ? S.pins : S.pins.filter((p) => p.mine));
  /* 같은 기기에서 역할을 바꾸면 내 응답과 상대 응답을 맞바꿈 */
  const be = (x) => {
    role = x;
    if (S.role !== x) {
      const m = { me: S.me, my: S.my };
      S.me = S.other?.me || '';
      S.my = S.other?.my || [];
      S.other = m;
      S.role = x;
      undo = [];
    }
  };
  for (const p of S.pins) {
    if (p.mine === 1) p.mine = 'host';
    if (p.me === true) {
      p.host = 1;
      delete p.me;
    }
  }
  const likes = (p) => p.l + (p.host ? 1 : 0) + (p.guest ? 1 : 0);
  const inRange = () => {
    const r = D.filter((d) => dist(d.c, S.c) - 0.55 * Math.sqrt(d.area / 2 / Math.PI) <= S.r);
    return r.length ? r : [D.reduce((a, b) => (dist(a.c, S.c) < dist(b.c, S.c) ? a : b))];
  };
  const dT = (d) => ({ k: 'd' + d.i, n: d.n, c: d.c, d: [d.i] }),
    gT = (g) => ({ k: 'g' + g.k, n: g.n, c: g.c, d: g.d });
  const fine = () => S.mode === 'range' || k < NEAR;
  const allT = () => (S.mode === 'range' ? inRange().map(dT) : fine() ? D.map(dT) : GU.map(gT));
  const seen = (c) => c[0] > vb[0] && c[0] < vb[0] + vb[2] && c[1] > vb[1] && c[1] < vb[1] + vb[3];
  /* 목록에는 지금 화면에 보이는 동만 */
  const tiles = () => {
    const a = allT();
    if (S.mode === 'range' || !fine()) return a;
    const o = [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2],
      v = a.filter((t) => seen(t.c) || inside(D[t.d[0]], o));
    return v.length ? v : a;
  };
  const nameOf = (t) => (S.mode === 'open' && t.k[0] === 'd' ? guOf(D[t.d[0]].g).n + ' ' + t.n : t.n);
  const friendSet = (f) =>
    new Set(
      S.mode === 'open'
        ? Object.entries(f.o).flatMap(([g, l]) =>
            GU.find((x) => x.n === g).d.filter((i) => !l || l.includes(D[i].n)),
          )
        : inRange()
            .filter(
              (d) => (d.c[0] - S.c[0]) * Math.cos(f.a) + (d.c[1] - S.c[1]) * Math.sin(f.a) > -0.12 * S.r,
            )
            .map((d) => d.i),
    );
  const people = () => [
    ...F.map((f) => ({ n: f.n, s: friendSet(f) })),
    ...(S.other?.my.length
      ? [{ n: S.other.me.trim() || (role === 'host' ? '친구' : '주최자'), s: new Set(S.other.my) }]
      : []),
    ...(S.my.length ? [{ n: S.me.trim() || '나', s: new Set(S.my) }] : []),
  ];
  const stRank = {};
  ST.forEach((x, i) => {
    stRank[x.d] ??= i;
  });
  const score = (t, P) => {
    let m = 0,
      b = [];
    for (const i of t.d) {
      const n = P.reduce((a, p) => a + p.s.has(i), 0);
      if (n > m) {
        m = n;
        b = [i];
      } else if (n && n === m) b.push(i);
    }
    b.sort((x, y) => (stRank[x] ?? 999) - (stRank[y] ?? 999));
    const who = P.filter((p) => b.length && p.s.has(b[0])).map((p) => p.n);
    b = b.filter((i) => P.every((p) => p.s.has(i) === p.s.has(b[0]))); /* 같은 사람들이 고른 동끼리만 묶음 */
    return {
      ...t,
      m,
      best: b,
      who,
      part: P.filter((p) => !who.includes(p.n) && t.d.some((i) => p.s.has(i))).map((p) => p.n),
    };
  };
  const ranked = () => {
    const P = people();
    return {
      P,
      R: tiles()
        .map((t) => score(t, P))
        .sort((a, b) => b.m - a.m),
    };
  };
  ranked.one = (x, P) => {
    const t = x && allT().find((t) => t.k === x);
    return t && score(t, P);
  };
  const bestOf = (t) =>
    t.k[0] === 'd' || !t.m
      ? ''
      : t.best.length === t.d.length
        ? '모든 동'
        : t.best.length < 3
          ? t.best.map((i) => D[i].n).join(', ')
          : D[t.best[0]].n + ' 등 ' + t.best.length + '개 동';
  const lvl = (t, my) => {
    const n = t.d.filter((i) => my.has(i)).length;
    return n === 0 ? 0 : n === t.d.length ? 2 : 1;
  };
  const say = (t) => {
    const e = $('#say');
    e.textContent = t;
    e.classList.add('on');
    clearTimeout(say.t);
    say.t = setTimeout(() => e.classList.remove('on'), 2600);
  };

  svg.innerHTML = `<g pointer-events="none"><path id="out" fill-rule="evenodd" d="M-9000-9000H13000V12000H-9000Z${G.o}"/><path id="rim" d="${G.o}"/></g><g id="land">${D.map((d) => `<path d="${d.path}" data-i="${d.i}" stroke-width="1.2"/>`).join('')}</g><g pointer-events="none" fill="none" stroke-linejoin="round"><path id="gl" d="${guLine}"/><path id="ring" stroke-width="3"/></g>
<g id="ci" pointer-events="none"><circle fill="#1557ff1f" stroke="var(--pin)" stroke-width="4" vector-effect="non-scaling-stroke"/></g><g id="lb"></g><g id="pn"></g>`;
  const P_ = [...$('#land').children];
  $('#gl').style.stroke = 'var(--edge)';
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
    ALL = box(D);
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
    const turned = unit !== fine();
    colour(!turned);
    if (turned) {
      unit = fine();
      overlay();
    }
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
    if (S.mode === 'open' && view !== 'make' && !draft && !/me|nm/.test(document.activeElement?.id || '-')) {
      draw.list = !!$('#dl')?.open;
      draw();
    }
  };
  let memo = null;
  /* light: 칠한 색은 그대로 두고 이름표와 핀만 새 배율에 맞춤 */
  function colour(light) {
    if (light && !memo) light = false;
    const T = light ? memo.T : allT(),
      my = new Set(S.my),
      fills = new Array(D.length).fill(null),
      num = light ? memo.num : {};
    const gu = T[0].k[0] === 'g',
      res = view === 'result',
      P = res && !light ? people() : null,
      N = P?.length;
    const mix = (f) =>
        f <= 0 ? 'transparent' : `color-mix(in srgb,var(--paint) ${Math.round(f * 64)}%,transparent)`,
      dim = 'rgb(255 255 255/.6)';
    if (!light)
      for (const t of T) {
        const f =
          view === 'make'
            ? S.mode === 'range'
              ? 0.55
              : 0
            : res
              ? ((num[t.k] = score(t, P).m) / N) ** 1.4
              : [0, 0.45, 1][lvl(t, my)];
        for (const i of t.d) fills[i] = mix(f);
      }
    if (!light)
      P_.forEach((e, i) => {
        e.style.fill = fills[i] || (view === 'make' ? 'transparent' : dim);
        e.style.stroke = gu ? 'none' : 'var(--edge)';
      });
    memo = { T, num };
    $('#gl').style.strokeWidth = gu ? 1.8 : 3;
    const st = sel && res && !gu && T.find((t) => t.k === sel);
    $('#ring').setAttribute('d', st ? D[st.d[0]].path : '');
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
    /* 지명은 카카오맵에 이미 있으므로, 결과 화면의 인원수 배지만 직접 그린다 */
    const badges = () => {
      for (const t of [...T].sort((a, b) => num[b.k] - num[a.k])) {
        const v = num[t.k],
          c = t.c,
          n = gu && t.n.length > 2 ? t.n.slice(0, -1) : t.n;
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
        ? [...pinsNow().filter((p) => p.x != null), ...(draft ? [{ ...draft, id: 0 }] : [])]
        : [];
    $('#pn').innerHTML = ps
      .map((p) =>
        big || p.id === 0 || S.final === p.n
          ? `<g transform="translate(${p.x} ${p.y}) scale(${k * 1.1})" pointer-events="none"><ellipse rx="5" ry="1.8" fill="#2d333b" opacity=".25"/>${pinOf(p)}</g>`
          : `<circle cx="${p.x}" cy="${p.y}" r="${5 * k}" fill="#1557ff" stroke="#fff" stroke-width="${1.8 * k}" pointer-events="none"/>`,
      )
      .join('');
  }
  function overlay(msg) {
    const open = S.mode === 'open';
    const t =
      view === 'paint'
        ? tool === 'pin'
          ? draft
            ? ''
            : '가고 싶은 곳을 누르세요'
          : tool === 'paint' && !S.my.length
            ? '갈 수 있는 곳을 쓱 칠하세요'
            : ''
        : '';
    const bt = (x, n) => `<button data-a="tool" data-x="${x}" aria-pressed="${tool === x}">${n}</button>`;
    over.innerHTML =
      (view === 'paint'
        ? `<div class="seg">${bt('paint', '칠하기')}${bt('hand', '옮기기')}${open ? '' : bt('pin', '<svg class="pi" viewBox="-15 -35 30 36" aria-hidden="true">' + PIN + '</svg>핀 꽂기')}</div>`
        : '') + (msg || t ? `<span class="tip">${esc(msg || t)}</span>` : '');
    $('#map').classList.toggle('pan', view !== 'paint' || tool === 'hand');
    $('#map').classList.toggle('pin', view === 'paint' && tool === 'pin');
  }
  const pinList = () =>
    pinsNow().length
      ? `<ul>${pinsNow()
          .map(
            (p) =>
              `<li class="pin"><span><button class="lk pl" data-a="seepin" data-x="${p.id}">${esc(p.n)}</button><br><span class="soft">${p.mine === role ? '내가' : esc(josa(p.by === '나' ? (role === 'host' ? '친구' : '주최자') : p.by, '이', '가'))} 추천${p.id < 3 ? ' (예시)' : ''}${/^https?:\/\//.test(p.u) ? ` · <a href="${esc(p.u)}" target="_blank" rel="noopener">링크 보기</a>` : ''}</span></span><span class="row">${p.mine === role && view !== 'result' ? `<button class="b" data-a="unpin" data-x="${p.id}">빼기</button>` : ''}${view === 'result' ? `<span class="soft">좋아요 ${likes(p)}</span>${role === 'host' ? `<button class="b" data-a="fix" data-x="${esc(p.n)}">정하기</button>` : ''}` : `<button class="b" data-a="like" data-x="${p.id}" aria-pressed="${!!p[role]}">좋아요 ${likes(p)}</button>`}</span></li>`,
          )
          .join('')}</ul>`
      : '<p class="soft">아직 꽂힌 핀이 없어요.</p>';
  const ctr = () => (S.cn ? esc(S.cn) + ' 근처' : '지도에서 고른 곳 근처');
  let hits = [],
    pinHits = [];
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
  const shopSpot = (t) => {
    const d = D[t.best[0] ?? t.d[0]],
      s = ST.find((s) => s.d === d.i);
    return { d, from: s ? s.n : d.n + ' 가운데', p: s ? s.p : d.c };
  };
  const askShops = (t, code) => {
    const at = shopSpot(t),
      mine = (shop = { key: t.k, code, at, l: [], wait: true, bad: false, more: null });
    places.categorySearch(
      code,
      reply((l, status, page) => {
        if (shop !== mine) return;
        mine.wait = false;
        mine.bad = status === K.services.Status.ERROR;
        mine.l.push(...l.filter((s) => inside(at.d, s.p) && !mine.l.some((o) => o.id === s.id)));
        mine.more = page?.hasNextPage ? () => page.nextPage() : null;
        showShops();
      }),
      {
        location: toLL(...at.p),
        radius: Math.min(3000, Math.round(Math.hypot(at.d.bb[2] - at.d.bb[0], at.d.bb[3] - at.d.bb[1]) * 10)),
        sort: K.services.SortBy.DISTANCE,
        size: 15,
      },
    );
  };
  const shopList = () => {
    if (!shop) return '';
    if (shop.wait && !shop.l.length) return '<p class="soft">찾는 중이에요…</p>';
    if (shop.bad) return '<p class="soft">카카오에서 가게를 불러오지 못했어요. 잠시 뒤 다시 눌러보세요.</p>';
    if (!shop.l.length) return `<p class="soft">${shop.at.d.n}에서 찾은 곳이 없어요.</p>`;
    return `<p class="soft">${shop.at.from}에서 가까운 순서예요. 이름을 누르면 카카오맵에서 리뷰를 볼 수 있어요.</p><ul>${shop.l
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
    if (shop && shop.key !== t.k) shop = null;
    return `<section><h3>${shopSpot(t).d.n}에서 뭐 먹지?</h3><div class="row">${Object.entries(KINDS)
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
      hits = l.filter((s) => D.some((d) => inside(d, s.p))).slice(0, 5);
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
    search(w, { location: toLL(...S.c), radius: Math.min(20000, Math.round(S.r * 15)), size: 5 }, (l) => {
      pinHits = l;
      const e = $('#ph');
      if (e && $('#pnm')?.value.trim() === w) e.innerHTML = hitList(l, 'pinhit');
    });
  });
  const rText = () => `${(S.r / 100).toFixed(1)}km · 동네 ${inRange().length}곳`;
  function draw() {
    document
      .querySelectorAll('nav button')
      .forEach((b) =>
        b.dataset.v === view ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'),
      );
    let h = '';
    if (view === 'make') {
      h = `<h2>어떤 약속인가요?</h2><label>약속 이름<input type="text" id="nm" maxlength="40" value="${esc(S.name)}"></label>
    <section><h3>만날 곳이 대략 정해졌나요?</h3><div class="two"><button class="pick" data-a="mode" data-x="open" aria-pressed="${S.mode === 'open'}"><b>아직이요</b><span class="soft">서울 전체에서</span></button><button class="pick" data-a="mode" data-x="range" aria-pressed="${S.mode === 'range'}"><b>대략 정했어요</b><span class="soft">근처에서</span></button></div></section>
    ${S.mode === 'range' ? `<section><h3 id="ctr">${ctr()}</h3><p class="soft" id="rt">${rText()}</p><label><input type="text" id="sq" aria-label="역이나 장소 찾기" placeholder="역이나 장소 찾기" autocomplete="off" value="${esc(q)}"></label><ul class="found" id="sf">${q.trim() ? hitList(hits, 'st') : ''}</ul><label class="sr">범위 크기<input type="range" id="rg" min="50" max="500" step="10" value="${Math.round(S.r)}"></label></section>` : ''}
    <div class="cta" id="foot">${foot()}</div>`;
    } else if (view === 'paint') {
      const T = tiles(),
        my = new Set(S.my);
      let mine;
      if (S.mode === 'open')
        mine = GU.map((x) => {
          const n = x.d.filter((i) => my.has(i));
          return !n.length
            ? ''
            : n.length === x.d.length
              ? x.n
              : x.n + ' ' + (n.length > 2 ? n.length + '개 동' : n.map((i) => D[i].n).join('·'));
        })
          .filter(Boolean)
          .join(', ');
      else
        mine = T.filter((t) => lvl(t, my))
          .map((t) => t.n)
          .join(', ');
      h = `<div><h2>${esc(S.name || '이름 없는 약속')}</h2><p class="soft">${S.mode === 'range' ? (S.cn ? esc(S.cn) + ' 근처' : '지정한 범위') + ' · ' : ''}4명 응답 (예시 데이터)</p></div>
    <label><input type="text" id="me" maxlength="12" aria-label="이름" placeholder="내 이름" value="${esc(S.me)}"></label>
    ${draft ? `<form id="pf" class="box"><h3>여기에 핀을 꽂을게요</h3><label>가게나 장소 이름<input type="text" id="pnm" maxlength="40" autocomplete="off" required></label><ul class="found" id="ph"></ul><label>지도 링크 (선택)<input type="url" id="pu" placeholder="https://"></label><div class="two"><button class="b" type="button" data-a="nopin">취소</button><button class="go">핀 꽂기</button></div></form>` : ''}
    ${S.my.length || undo.length ? `<section><p>${mine || '<span class="soft">아직 칠한 곳이 없어요</span>'}</p><div class="row"><button class="b" data-a="undo" ${undo.length ? '' : 'disabled'}>되돌리기</button><button class="b" data-a="clear" ${S.my.length ? '' : 'disabled'}>지우기</button></div></section>` : ''}
    <details ${draw.list ? 'open' : ''} id="dl"><summary>목록에서 고르기</summary><div class="row">${T.map((t) => `<button class="b" data-a="tog" data-x="${t.k}" aria-pressed="${lvl(t, my) === 2}">${t.n}</button>`).join('')}</div></details>
    ${pinsNow().length ? `<section><h3>핀 꽂은 가게와 장소</h3>${pinList()}</section>` : ''}
    ${role === 'host' ? '<button class="lk" data-a="guest">친구가 보는 화면 열기</button>' : ''}
    <div class="cta"><button class="go" data-a="done">${role === 'host' ? '결과 보기' : '응답 보내기'}</button></div>`;
    } else {
      const { P, R } = ranked(),
        m = R[0].m,
        top = R.filter((t) => t.m === m),
        host = role === 'host';
      const cur = ranked.one(sel, P) || R[0],
        no = P.map((p) => p.n).filter((n) => !cur.who.includes(n) && !cur.part.includes(n)),
        full = nameOf(cur),
        bo = bestOf(cur);
      h = S.final
        ? `<div class="box"><p>${esc(S.name || '약속')} 장소</p><h2>${esc(ro(S.final))} 정했어요</h2>${host ? '<div class="two"><button class="b" data-a="copy">문구 복사</button><button class="b" data-a="reopen">다시 고르기</button></div>' : ''}</div>`
        : `<div><h2>${!m ? '아직 겹친 곳이 없어요' : top.length > 1 ? `${top[0].n} 외 ${top.length - 1}곳이 똑같이 많이 겹쳐요` : `${josa(top[0].n, '이', '가')} 가장 많이 겹쳐요`}</h2><p class="soft">${P.length}명 중 최대 ${m}명이 같은 동을 골랐어요${S.my.length ? '' : '. 내 응답은 아직 없어요'}</p></div>`;
      h += `<section class="rank"><ol>${R.filter((t) => t.m)
        .slice(0, 3)
        .map(
          (t) =>
            `<li><button data-a="sel" data-x="${t.k}" aria-pressed="${t.k === cur.k}"><span><b>${t.n}</b><span class="sub">${bestOf(t) || stIn(t)}</span></span><span>${t.m}명</span><i style="--w:${(t.m / P.length) * 100}%"></i></button></li>`,
        )
        .join('')}</ol></section>
    <section class="box"><h3>${full}</h3><p>${bo && bo !== '모든 동' ? bo + '에' : ''} 갈 수 있어요: ${cur.who.map(esc).join(', ') || '없음'}${cur.part.length ? `<br><span class="soft">${cur.n}의 다른 동만: ${cur.part.map(esc).join(', ')}</span>` : ''}${no.length ? `<br><span class="soft">어려워요: ${no.map(esc).join(', ')}</span>` : ''}</p>
    ${host ? `<button class="go" data-a="fix" data-x="${esc(full)}">${ro(cur.n)} 정하기</button>` : ''}</section>
    ${shopBox(cur)}
    ${pinsNow().length ? `<section><h3>핀 꽂은 가게와 장소</h3>${pinList()}</section>` : ''}
`;
    }
    if (view === 'result' && role === 'guest' && !S.final)
      h += '<div class="cta"><button class="b" data-a="again">내 응답 고치기</button></div>';
    else if (view === 'result')
      h += '<p class="soft end">동 경계: 통계청 2013년 · 역 자료: © OpenStreetMap 기여자</p>';
    $('nav').hidden = role === 'guest';
    $('#hostbtn').hidden = role !== 'guest';
    panel.innerHTML = h;
    unit = fine();
    overlay();
    colour();
    save();
  }
  const pts = new Map();
  const hashOf = (v) => (role === 'guest' ? (v === 'result' ? 'join-result' : 'join') : v);
  const same = () =>
    base && S.mode === base.mode && (S.mode === 'open' || (S.r === base.r && dist(S.c, base.c) < 1));
  const used0 = () => S.my.length || S.other?.my.length || S.final || S.pins.some((p) => p.mine);
  const foot = () =>
    !used0()
      ? '<button class="go" data-a="start">조율 시작하기</button>'
      : same()
        ? '<button class="go" data-a="keep">이어서 하기</button><button class="b" data-a="start">응답 지우고 새로 시작하기</button>'
        : '<p class="soft">새로 시작하면 지금까지의 응답이 지워져요.</p><button class="go" data-a="start">새로 시작하기</button>';
  const DROP = `<path d="M0 0C-1.2 0-2.1-.6-2.9-1.5L-10.4-11.6A13.4 13.4 0 1 1 10.4-11.6L2.9-1.5C2.1-.6 1.2 0 0 0Z" fill="#1557ff" stroke="#fff" stroke-width="1.6" paint-order="stroke"/>`,
    PIN = DROP + `<circle cy="-20" r="5.2" fill="#fff"/>`;
  /* 내가 좋아요 = 하트, 정해진 곳 = 체크, 나머지 = 동그라미 */
  const pinOf = (p) =>
    S.final === p.n
      ? DROP +
        '<path d="M-5.4-19.8-1.6-16 5.6-23.6" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'
      : p[role]
        ? DROP +
          '<path d="M0-13.2C-4.2-16.4-6.8-18.8-6.8-21.9A3.6 3.6 0 0 1 0-23.6 3.6 3.6 0 0 1 6.8-21.9C6.8-18.8 4.2-16.4 0-13.2Z" fill="#fff"/>'
        : PIN;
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
    if (v === 'make') {
      base ??= { mode: S.mode, c: S.c, cn: S.cn, r: S.r };
    } else if (base) {
      Object.assign(S, base);
      base = null;
    }
    view = v;
    sel = null;
    draft = null;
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
      glide({ k, x: s.p[0], y: s.p[1] });
      draw();
      $('#pnm').value = s.n;
      $('#pu').value = s.u || '';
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
    start() {
      base = null;
      reset();
      tool = 'paint';
      go('paint');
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
      draft = null;
      draw();
    },
    all() {
      push();
      const s = new Set(S.my);
      tiles().forEach((t) => t.d.forEach((i) => s.add(i)));
      setMy(s);
      draw();
    },
    undo() {
      if (undo.length) S.my = undo.pop();
      draw();
    },
    clear() {
      push();
      S.my = [];
      draw();
    },
    tog(x) {
      push();
      const t = allT().find((t) => t.k === x),
        s = new Set(S.my),
        on = lvl(t, s) < 2;
      t.d.forEach((i) => (on ? s.add(i) : s.delete(i)));
      setMy(s);
      draw();
    },
    done() {
      if (!S.my.length) return say('갈 수 있는 곳을 하나 이상 칠해 주세요');
      if (!S.me.trim()) {
        say('이름을 적어 주세요');
        return $('#me').focus();
      }
      go('result');
    },
    shops(x) {
      const t = ranked.one(sel, people()) || ranked().R[0];
      if (shop?.code === x) shop = null;
      else {
        sel = t.k;
        askShops(t, x);
      }
      draw();
    },
    moreshops() {
      const f = shop?.more;
      if (!f) return;
      shop.more = null;
      f();
    },
    pinshop(x) {
      const s = shop.l[x];
      S.pins.push({
        id: Date.now(),
        kid: s.id,
        n: s.n,
        u: s.u,
        by: S.me.trim() || '나',
        mine: role,
        [role]: 1,
        l: 0,
        x: s.p[0],
        y: s.p[1],
      });
      draw();
      say('핀을 꽂았어요');
    },
    seepin(x) {
      const p = S.pins.find((p) => p.id == x);
      if (p.x == null) return say('지도에서 위치를 찾지 못했어요. 링크로 확인해 주세요');
      toPin(p);
      draw();
    },
    nopin() {
      draft = null;
      draw();
    },
    unpin(x) {
      S.pins = S.pins.filter((p) => p.id != x);
      draw();
    },
    like(x) {
      const p = S.pins.find((p) => p.id == x);
      p[role] = p[role] ? 0 : 1;
      draw();
    },
    sel(x) {
      sel = x;
      draw();
    },
    fix(x) {
      S.final = x;
      draw();
      panel.scrollTop = 0;
    },
    reopen() {
      S.final = null;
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
  const push = () => {
    undo.push(S.my.slice());
    if (undo.length > 50) undo.shift();
  };
  function reset() {
    S.my = [];
    S.other = null;
    S.final = null;
    undo = [];
    S.pins = samplePins(S.c);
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
    if (t.id === 'pnm') findPin(t.value);
    if (t.id === 'rg') {
      S.r = +t.value;
      $('#rt').textContent = rText();
      $('#foot').innerHTML = foot();
      fit();
      colour();
    }
    save();
  });
  panel.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = $('#pnm').value.trim();
    if (!n) return;
    S.pins.push({
      id: Date.now(),
      n,
      u: $('#pu').value.trim(),
      by: S.me.trim() || '나',
      mine: role,
      [role]: 1,
      l: 0,
      ...(draft.kid ? { kid: draft.kid } : {}),
      x: draft.x,
      y: draft.y,
    });
    toPin(draft);
    draft = null;
    tool = 'paint';
    draw();
  });
  /* 손가락 하나: 칠하기 또는 옮기기 · 둘: 확대와 이동 · 휠: 확대 */
  const at = (x, y) => {
    const i = document.elementFromPoint(x, y)?.dataset?.i;
    if (i === undefined) return null;
    const d = D[+i];
    return S.mode === 'range' ? (inRange().includes(d) ? dT(d) : null) : fine() ? dT(d) : gT(guOf(d.g));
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
        S.my = undo.pop() || [];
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
      t = view === 'paint' && tool === 'paint' ? at(e.clientX, e.clientY) : null;
    act = { t: 'pan', p: loc(e), s: loc(e) };
    if (mk) {
      if (dist(p, [S.c[0] + S.r, S.c[1]]) < 28 * k) act.t = 'size';
      else if (dist(p, S.c) < S.r) {
        act.t = 'move';
        act.o = [S.c[0] - p[0], S.c[1] - p[1]];
      }
    } else if (t) {
      act.t = 'brush';
      push();
      brush = { on: lvl(t, new Set(S.my)) < 2, p: [e.clientX, e.clientY], s: new Set(S.my) };
      dab(t);
    }
    if (act.t !== 'brush') $('#map').classList.add('drag');
  });
  const dab = (t) => {
    if (!t) return;
    t.d.forEach((i) => (brush.on ? brush.s.add(i) : brush.s.delete(i)));
    setMy(brush.s);
    colour();
    const s = stIn(t);
    overlay(nameOf(t) + (s ? ' · ' + s : ''));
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
    if (!act.moved && act.t !== 'brush' && dist(l, act.s) < 5) return;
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
      const [a, b] = brush.p,
        n = Math.max(1, Math.ceil(Math.hypot(e.clientX - a, e.clientY - b) / 8));
      let last;
      for (let i = 1; i <= n; i++) {
        const t = at(a + ((e.clientX - a) * i) / n, b + ((e.clientY - b) * i) / n);
        if (t && t.k !== last) {
          last = t.k;
          dab(t);
        }
      }
      brush.p = [e.clientX, e.clientY];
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
      const t = at(e.clientX, e.clientY);
      if (t) {
        sel = t.k;
        draw();
      }
    } else if (view === 'paint' && tool === 'paint' && !at(e.clientX, e.clientY))
      say(D.some((d) => inside(d, p)) ? '정한 범위 밖이에요' : '지금은 서울 안에서만 고를 수 있어요');
    else if (view === 'paint' && tool === 'pin') {
      draft = { x: p[0], y: p[1] };
      draw();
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
  addEventListener('hashchange', () => {
    const x = route();
    if (x.v !== view || x.r !== role) {
      be(x.r);
      go(x.v);
    }
  });
  be(role);
  view = route().v;
  if (view === 'make') base = { mode: S.mode, c: S.c, cn: S.cn, r: S.r };
  fit();
  draw();
  locatePins();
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
