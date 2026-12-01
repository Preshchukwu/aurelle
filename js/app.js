/* =====================================================================
   AURELLE — interactive tower engine
   Modes:  loading → tower ⇄ (scrub / flying) ⇄ plan ⇄ (diving) ⇄ room
   ===================================================================== */
(function () {
  'use strict';

  const C = window.SITE;
  const $ = (s, r = document) => r.querySelector(s);
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const smooth = (t) => t * t * (3 - 2 * t);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const raf = () => new Promise((r) => requestAnimationFrame(r));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(pointer: fine)').matches;
  const LOGO = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 21a11 11 0 0 1 22 0"/><path d="M4 26h24"/><path d="M16 4v6"/><path d="M8.5 9.5l2.8 3M23.5 9.5l-2.8 3"/></svg>';
  const fmtPrice = (m) => '$' + m.toFixed(2).replace(/0$/, '') + 'M';

  /* ------------------------------------------------------------ elements */
  const body = document.body;
  const exp = $('#experience');
  const frame = $('#frame'), cam = $('#cam'), edge = $('#edge');
  const vT = $('#v-tower');
  const towerUI = $('#tower-ui'), planUI = $('#plan-ui');
  const planLight = $('#plan-light');
  const bloom = $('#bloom');
  const card = $('#floor-card'), leader = $('#leader');
  const timeline = $('#timeline'), tlTrack = $('#tl-track');
  const hudL = $('#hud-l'), hudR = $('#hud-r');
  const roomVid = {};

  /* ------------------------------------------------------------ state */
  const S = {
    mode: 'loading',
    busy: false,
    floor: C.tower.featuredFloor,
    room: null,
    p: 0,                // tower-video progress 0..1
    camMode: 'tower',    // 'tower' (follows S.p) | 'room'
    D: 5,                // tower duration
    dir: 0,              // last scrub direction
    lockY: 0,            // scroll position frozen while a clip plays / in a room
  };
  let roomS = 1;         // room-view scale (<1 on portrait screens so more of the room shows)
  let armed = null;      // touch: band that has been previewed once
  const view = { w: 0, h: 0, fw: 0, fh: 0 };
  let planCam = { s: 0.8, x: 0, y: 0 };
  const bias = { s: 1, x: 0, y: 0 };
  let hoverBand = null;
  let hideTimer = 0;

  const isLocked = (m) => m === 'flying' || m === 'diving' || m === 'room';   // page scroll is frozen in these modes
  function setMode(m) {
    if (isLocked(m) && !isLocked(S.mode)) S.lockY = window.scrollY;
    S.mode = m; body.dataset.mode = m;
  }
  function setUI(o) {
    const st = document.documentElement.style;
    if ('tower' in o) st.setProperty('--ui-tower', o.tower.toFixed(3));
    if ('plan' in o) st.setProperty('--ui-plan', o.plan.toFixed(3));
    if ('room' in o) st.setProperty('--ui-room', o.room.toFixed(3));
    if ('bars' in o) st.setProperty('--bars', o.bars.toFixed(3));
  }

  /* ------------------------------------------------------------ data helpers */
  const isAvail = (f) => C.tower.availableFloors.includes(f);
  const priceOf = (f) => C.tower.basePriceM + (f - C.tower.lowestFloor) * C.tower.pricePerFloorM;
  const unitName = (f) => (f === C.tower.penthouseFloor ? C.unit.penthouseName : C.unit.name);
  const roomById = (id) => C.rooms.find((r) => r.id === id);

  /* ------------------------------------------------------------ camera */
  function planK(p) { return smooth(clamp((p - 0.84) / 0.16, 0, 1)); }
  function baseCam() {
    if (S.camMode === 'room') return { s: roomS, x: 0, y: 0, k: roomS < 0.95 ? 1 : 0 };
    const k = planK(S.p);
    return { s: lerp(1, planCam.s, k), x: lerp(0, planCam.x, k), y: lerp(0, planCam.y, k), k };
  }
  function renderCam() {
    const b = baseCam();
    const s = b.s * bias.s, x = b.x + bias.x, y = b.y + bias.y;
    frame.style.transform = `translate(-50%,-50%) translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${s.toFixed(4)})`;
    frame.style.setProperty('--edge', b.k.toFixed(3));
  }
  let biasTween = 0;
  function tweenBias(to, ms, ease = easeIO) {
    const id = ++biasTween;
    const from = { ...bias };
    if (reduced || ms <= 0) { Object.assign(bias, to); renderCam(); return Promise.resolve(); }
    return new Promise((res) => {
      const t0 = performance.now();
      const step = (now) => {
        if (id !== biasTween) return res();
        const k = clamp((now - t0) / ms, 0, 1), e = ease(k);
        bias.s = lerp(from.s, to.s, e); bias.x = lerp(from.x, to.x, e); bias.y = lerp(from.y, to.y, e);
        renderCam();
        k < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
  }
  const resetBias = () => { biasTween++; bias.s = 1; bias.x = 0; bias.y = 0; };

  function layout() {
    view.w = exp.clientWidth; view.h = exp.clientHeight;
    const ar = 16 / 9;
    view.fw = Math.max(view.w, view.h * ar);
    view.fh = view.fw / ar;
    frame.style.width = view.fw + 'px';
    frame.style.height = view.fh + 'px';

    const mobile = view.w <= 820;
    const b = C.plan.bbox;
    const bw = (b.x1 - b.x0) * view.fw, bh = (b.y1 - b.y0) * view.fh;
    const m = Math.min(40, Math.max(16, view.w * 0.026));
    const box = mobile
      ? { l: 10, r: view.w - 10, t: 70, b: view.h * 0.5 }
      : { l: 28, r: view.w - (Math.min(380, view.w - 32) + m + 26), t: 84, b: view.h - 92 };
    const s = clamp(Math.min((box.r - box.l) / bw, (box.b - box.t) / bh), 0.3, 1.3);
    const cx = ((b.x0 + b.x1) / 2 - 0.5) * view.fw, cy = ((b.y0 + b.y1) / 2 - 0.5) * view.fh;
    planCam = {
      s,
      x: (box.l + box.r) / 2 - view.w / 2 - s * cx,
      y: (box.t + box.b) / 2 - view.h / 2 - s * cy,
    };
    const aspect = view.w / view.h;
    roomS = aspect >= 1 ? 1 : clamp(0.55 + (aspect - 0.5) * 0.9, 0.55, 1);
    renderCam();
    if (hoverBand) positionCard(hoverBand);
  }

  /* ------------------------------------------------------------ video helpers */
  const dur = (v) => Math.max(0.1, (v.duration || S.D) - 0.001);
  const timecode = (t) => {
    const f = Math.floor((t % 1) * 24), s = Math.floor(t) % 60, m = Math.floor(t / 60);
    return [m, s, f].map((n) => String(n).padStart(2, '0')).join(':');
  };

  let scrubId = 0;
  /* drive a video's currentTime with easing – works forwards AND backwards */
  function scrubVideoTo(v, target, ms, onFrame, ease = easeIO) {
    const id = ++scrubId;
    const from = v.currentTime;
    if (reduced || ms <= 0 || Math.abs(target - from) < 0.001) {
      v.currentTime = target; onFrame && onFrame(target); return Promise.resolve(true);
    }
    return new Promise((res) => {
      const t0 = performance.now();
      const step = (now) => {
        if (id !== scrubId) return res(false);
        const k = clamp((now - t0) / ms, 0, 1);
        const t = lerp(from, target, ease(k));
        if (!v.seeking || k === 1) v.currentTime = t;
        onFrame && onFrame(t);
        k < 1 ? requestAnimationFrame(step) : res(true);
      };
      requestAnimationFrame(step);
    });
  }

  function playToEnd(v, onFrame) {
    return new Promise((res) => {
      if (reduced) { v.currentTime = dur(v); onFrame && onFrame(v.currentTime); return res(); }
      let done = false;
      const finish = () => { if (done) return; done = true; v.pause(); v.currentTime = dur(v); onFrame && onFrame(v.currentTime); res(); };
      v.addEventListener('ended', finish, { once: true });
      const tick = () => {
        if (done) return;
        onFrame && onFrame(v.currentTime);
        if (v.currentTime >= dur(v) - 0.02) return finish();
        requestAnimationFrame(tick);
      };
      v.play().then(() => requestAnimationFrame(tick)).catch(() => {
        // autoplay blocked / decode issue → fall back to manual scrubbing
        scrubVideoTo(v, dur(v), (dur(v) - v.currentTime) * 1000, onFrame, (k) => k).then(finish);
      });
    });
  }

  const fade = (el, to, ms) => {
    const from = parseFloat(getComputedStyle(el).opacity);
    if (reduced || ms <= 0) { el.style.opacity = to; return Promise.resolve(); }
    const a = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
    return a.finished.then(() => { el.style.opacity = to; a.cancel(); }).catch(() => {});
  };

  /* ------------------------------------------------------------ tower progress → UI + camera */
  function applyTowerProgress(p) {
    S.p = p = clamp(p, 0, 1);
    setUI({
      tower: clamp(1 - p * 14, 0, 1),
      plan: clamp((p - 0.93) / 0.07, 0, 1),
      bars: clamp(Math.min(p / 0.06, (1 - p) / 0.05), 0, 1),
    });
    timeline.style.setProperty('--tp', p.toFixed(4));
    tlTrack.setAttribute('aria-valuenow', Math.round(p * 100));
    hudR.textContent = timecode(p * S.D);
    renderCam();
  }
  const driveTower = (toP, ms) =>
    scrubVideoTo(vT, toP * dur(vT), ms, (t) => applyTowerProgress(t / dur(vT)));

  /* ------------------------------------------------------------ build: floor bands */
  function buildBands() {
    const T = C.tower, x0 = T.bandX[0], w = T.bandX[1] - T.bandX[0];
    for (let i = 0; i < T.rows; i++) {
      const floor = T.topFloor - i;
      const yc = T.firstRowY + i * T.rowStep;
      const b = document.createElement('button');
      b.className = 'band';
      b.type = 'button';
      b.dataset.floor = floor;
      b.dataset.cursor = '';
      b.style.cssText = `left:${x0 * 100}%;width:${w * 100}%;top:${(yc - T.rowStep / 2) * 100}%;height:${T.rowStep * 100}%`;
      const avail = isAvail(floor);
      if (!avail) b.classList.add('is-sold');
      if (floor === T.featuredFloor) b.classList.add('is-featured');
      b.setAttribute('aria-label', `Level ${floor}, ${avail ? 'open for reservation from ' + fmtPrice(priceOf(floor)) : 'reserved'}`);
      b.addEventListener('pointerenter', () => hotBand(b));
      b.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') coolBand(b); });
      b.addEventListener('focus', () => hotBand(b));
      b.addEventListener('blur', () => coolBand(b));
      b.addEventListener('click', () => {
        if (!avail) return nudge(b);
        if (!finePointer && armed !== b) { armed = b; hotBand(b); return; }   // touch: first tap previews, second tap flies
        armed = null; enterFloor(floor);
      });
      towerUI.appendChild(b);
    }
  }
  const bandEl = (f) => towerUI.querySelector(`.band[data-floor="${f}"]`);
  function nudge(b) { b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 320 }); }

  function hotBand(b) {
    if (S.mode !== 'tower') return;
    clearTimeout(hideTimer);
    if (hoverBand && hoverBand !== b) hoverBand.classList.remove('is-hot');
    hoverBand = b;
    b.classList.add('is-hot');
    const f = +b.dataset.floor, avail = isAvail(f);
    $('#fc-num').textContent = f;
    $('#fc-title').textContent = avail ? unitName(f) : 'Reserved';
    $('#fc-spec').textContent = avail ? C.unit.spec : 'Already spoken for';
    const chip = $('#fc-chip');
    chip.textContent = avail ? 'Open · from ' + fmtPrice(priceOf(f)) : 'Reserved';
    chip.classList.toggle('is-sold', !avail);
    positionCard(b);
    card.classList.add('is-on'); leader.classList.add('is-on');
    body.classList.add('card-on');
    $('#hint-text').textContent = avail ? (finePointer ? 'Click to enter this level' : 'Tap again to enter') : (finePointer ? 'Move over the tower to pick a level' : 'Tap a level to preview it');
  }
  function coolBand(b) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (hoverBand === b) hideCard(); }, 140);
  }
  function hideCard() {
    if (hoverBand) hoverBand.classList.remove('is-hot');
    hoverBand = null; armed = null; body.classList.remove('card-on');
    card.classList.remove('is-on'); leader.classList.remove('is-on');
    $('#hint-text').textContent = finePointer ? 'Move over the tower to pick a level' : 'Tap a level to preview it';
  }
  function positionCard(b) {
    if (view.w <= 820) return;
    const E = exp.getBoundingClientRect(), br = b.getBoundingClientRect();
    // everything below is in experience-local coordinates (the section can be partly scrolled)
    const r = { left: br.left - E.left, right: br.right - E.left, top: br.top - E.top, height: br.height, width: br.width };
    const cw = card.offsetWidth || 340, ch = card.offsetHeight || 130;
    const gap = 46, cy = r.top + r.height / 2;
    let side = 'right', x = r.right + gap;
    if (x + cw > view.w - 16) { side = 'left'; x = r.left - gap - cw; }
    const y = clamp(cy - ch / 2, 84, view.h - ch - 96);
    card.style.left = x + 'px'; card.style.top = y + 'px';
    card.classList.toggle('is-left', side === 'left');
  }

  /* ------------------------------------------------------------ build: panel / hotspots / room ui */
  function buildPlan() {
    C.rooms.forEach((r) => {
      const hs = document.createElement('button');
      hs.className = 'hs'; hs.type = 'button'; hs.dataset.room = r.id; hs.dataset.cursor = '';
      hs.style.left = r.hotspot.x * 100 + '%'; hs.style.top = r.hotspot.y * 100 + '%';
      hs.setAttribute('aria-label', 'Explore ' + r.title);
      hs.innerHTML = `<i></i><b>${r.title}</b>`;
      hs.addEventListener('click', () => diveToRoom(r.id));
      hs.addEventListener('pointerenter', () => hotRoom(r.id, true));
      hs.addEventListener('pointerleave', () => hotRoom(r.id, false));
      planUI.appendChild(hs);

      const li = document.createElement('li');
      li.innerHTML = `<button type="button" data-room="${r.id}" data-cursor><i></i><span>${r.title}</span><em>→</em></button>`;
      const btn = li.firstChild;
      btn.addEventListener('click', () => diveToRoom(r.id));
      btn.addEventListener('pointerenter', () => hotRoom(r.id, true));
      btn.addEventListener('pointerleave', () => hotRoom(r.id, false));
      $('#p-rooms').appendChild(li);

      const tab = document.createElement('button');
      tab.type = 'button'; tab.role = 'tab'; tab.dataset.room = r.id; tab.dataset.cursor = '';
      tab.textContent = r.title;
      tab.addEventListener('click', () => switchRoom(r.id));
      $('#room-tabs').appendChild(tab);

      // room video element
      const v = document.createElement('video');
      v.id = 'v-' + r.id; v.className = 'vid room'; v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.setAttribute('disablepictureinpicture', ''); v.setAttribute('aria-hidden', 'true');
      v.poster = r.poster;
      cam.insertBefore(v, edge);
      roomVid[r.id] = v;
    });
  }
  function hotRoom(id, on) {
    document.querySelectorAll(`[data-room="${id}"]`).forEach((el) => {
      if (el.classList.contains('hs') || el.closest('.rooms')) el.classList.toggle('is-hot', on);
    });
  }
  function fillPanel() {
    const f = S.floor, u = C.unit;
    $('#p-eyebrow').textContent = `Level ${f} · Open for reservation`;
    $('#p-title').textContent = unitName(f);
    $('#p-beds').textContent = u.beds; $('#p-baths').textContent = u.baths; $('#p-sqft').textContent = u.size;
    $('#p-price').textContent = fmtPrice(priceOf(f));
    $('#p-blurb').textContent = u.blurb;
    hudL.textContent = `${unitName(f)} · Level ${f}`;
  }
  function fillRoom(id) {
    const r = roomById(id);
    $('#rc-eyebrow').textContent = `Level ${S.floor} · ${unitName(S.floor)}`;
    $('#rc-title').textContent = r.title;
    $('#rc-feats').innerHTML = r.features.map((x) => `<li>${x}</li>`).join('');
    document.querySelectorAll('#room-tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.room === id));
    hudL.textContent = `Level ${S.floor} · ${r.title}`;
  }

  /* ------------------------------------------------------------ flows */
  async function enterFloor(floor) {
    if (S.busy || S.mode !== 'tower') return;
    S.busy = true; S.floor = floor;
    hideCard(); fillPanel();
    setMode('flying');
    const b = bandEl(floor);
    b.classList.add('is-locked'); body.classList.add('locked');

    // lock-on: ease toward the chosen floor, then let the flight pull us back out
    const E = exp.getBoundingClientRect(), r = b.getBoundingClientRect();
    const px = r.left - E.left + r.width / 2, py = r.top - E.top + r.height / 2;
    const s = 1.06;
    await tweenBias({ s, x: (1 - s) * (px - view.w / 2), y: (1 - s) * (py - view.h / 2) }, 520, easeOut);
    tweenBias({ s: 1, x: 0, y: 0 }, 1900, easeIO);
    vT.currentTime = 0;
    await playToEnd(vT, (t) => applyTowerProgress(t / dur(vT)));
    b.classList.remove('is-locked'); body.classList.remove('locked');
    syncScroll(true);
    setMode('plan');
    S.busy = false;
  }

  async function backToTower() {
    if (S.busy || S.mode !== 'plan') return;
    S.busy = true;
    setMode('flying');
    await driveTower(0, 2600);
    applyTowerProgress(0);
    syncScroll(false);
    setMode('tower');
    S.busy = false;
  }

  async function diveToRoom(id) {
    if (S.busy || S.mode !== 'plan') return;
    S.busy = true; S.room = id;
    const r = roomById(id), v = roomVid[id];
    setMode('diving');
    setUI({ plan: 0 });
    fillRoom(id);

    // 1 · push into the hotspot
    const hx = (r.hotspot.x - 0.5) * view.fw, hy = (r.hotspot.y - 0.5) * view.fh;
    const k = 2.1, s2 = planCam.s * k;
    const push = tweenBias({ s: k, x: -s2 * hx - planCam.x, y: -s2 * hy - planCam.y }, 1100, easeIO);
    await wait(reduced ? 0 : 560);
    // 2 · light blooms over the cut (room clips start on a white plan)
    bloom.style.transition = '';
    await Promise.all([push, fade(bloom, 1, 520)]);

    // 3 · swap to the room clip, hold the bloom for a beat, then reveal
    S.camMode = 'room';
    resetBias(); bias.s = 1.07; renderCam();
    v.classList.add('instant', 'is-on');
    v.currentTime = 0;
    await new Promise((res) => { if (!v.seeking) res(); else v.addEventListener('seeked', res, { once: true }); });
    setUI({ bars: 1 });
    vT.style.visibility = 'hidden';
    void v.offsetWidth; v.classList.remove('instant');
    tweenBias({ s: 1, x: 0, y: 0 }, 3200, easeOut);
    fade(bloom, 0, 650);
    await playToEnd(v, (t) => { hudR.textContent = timecode(t); });

    setUI({ bars: 0, room: 1 });
    setMode('room');
    S.busy = false;
  }

  async function backToPlan() {
    if (S.busy || S.mode !== 'room') return;
    S.busy = true;
    const v = roomVid[S.room];
    setMode('diving');
    setUI({ room: 0, bars: 1 });
    await scrubVideoTo(v, 0, 1800, (t) => { hudR.textContent = timecode(t); });
    await fade(bloom, 1, 380);

    Object.values(roomVid).forEach((x) => { x.classList.add('instant'); x.classList.remove('is-on'); });
    vT.style.visibility = '';
    vT.currentTime = dur(vT);
    S.camMode = 'tower'; S.p = 1;
    const hot = roomById(S.room).hotspot;
    const k = 1.6, s2 = planCam.s * k;
    resetBias();
    bias.s = k; bias.x = -s2 * ((hot.x - 0.5) * view.fw) - planCam.x; bias.y = -s2 * ((hot.y - 0.5) * view.fh) - planCam.y;
    renderCam();
    setUI({ plan: 0 });
    await wait(120);
    Object.values(roomVid).forEach((x) => x.classList.remove('instant'));
    tweenBias({ s: 1, x: 0, y: 0 }, 1300, easeOut);
    setUI({ bars: 0, plan: 1 });
    await fade(bloom, 0, 700);
    S.room = null;
    setMode('plan');
    S.busy = false;
  }

  let zTop = 5;
  async function switchRoom(id) {
    if (S.busy || S.mode !== 'room' || id === S.room) return;
    S.busy = true;
    const nv = roomVid[id], ov = roomVid[S.room];
    const cap = $('#room-cap') || document.querySelector('.room-cap');
    cap.classList.add('is-swap');
    nv.style.zIndex = ++zTop;
    nv.currentTime = dur(nv);
    await new Promise((res) => { nv.addEventListener('seeked', res, { once: true }); setTimeout(res, 600); });
    nv.classList.add('is-on');
    tweenBias({ s: 1, x: 0, y: 0 }, 0);
    bias.s = 1.05; renderCam();
    tweenBias({ s: 1, x: 0, y: 0 }, 2200, easeOut);
    await wait(reduced ? 0 : 500);
    S.room = id;
    fillRoom(id);
    cap.classList.remove('is-swap');
    await wait(reduced ? 0 : 500);
    ov.classList.remove('is-on');
    S.busy = false;
  }

  /* ---------- the page scroll IS the camera: scroll position drives the fly-through ---------- */
  const journey = $('#journey');
  const journeyLen = () => Math.max(1, journey.offsetHeight - exp.clientHeight);
  let scrollSettle = 0, ignoreScroll = false;

  function beginScrub() {
    if (S.mode === 'scrub') return;
    hideCard();
    if (S.mode === 'tower') { S.floor = S.floor || C.tower.featuredFloor; fillPanel(); }
    vT.pause();
    resetBias();
    setMode('scrub');
  }
  function scrubTo(p) {
    p = clamp(p, 0, 1);
    if (Math.abs(p - S.p) > 0.002) S.dir = Math.sign(p - S.p);
    if (!vT.seeking) vT.currentTime = p * dur(vT);
    applyTowerProgress(p);
  }
  /* jump the page to the start/end of the journey without triggering the scroll handler */
  function syncScroll(toEnd) {
    ignoreScroll = true;
    scrollTo({ top: toEnd ? journeyLen() : 0, behavior: 'instant' });
    setTimeout(() => { ignoreScroll = false; }, 160);
  }
  function onJourneyScroll() {
    if (ignoreScroll) return;
    if (isLocked(S.mode)) { if (Math.abs(window.scrollY - S.lockY) > 1) scrollTo({ top: S.lockY, behavior: 'instant' }); return; }
    if (S.mode !== 'tower' && S.mode !== 'plan' && S.mode !== 'scrub') return;
    const L = journeyLen(), y = window.scrollY;
    const p = clamp(y / L, 0, 1);
    if (p < 0.004) {
      if (S.mode !== 'tower') { scrubTo(0); setMode('tower'); }
      return;
    }
    if (p > 0.996) {
      if (S.mode !== 'plan') { scrubTo(1); setMode('plan'); }
      return;
    }
    beginScrub();
    scrubTo(p);
    clearTimeout(scrollSettle);
    scrollSettle = setTimeout(settleJourney, 150);
  }
  /* stopped mid-flight? glide to whichever end you were heading for */
  function settleJourney() {
    if (S.mode !== 'scrub') return;
    const p = S.p;
    const to = S.dir > 0 ? (p > 0.06 ? 1 : 0) : S.dir < 0 ? (p < 0.94 ? 0 : 1) : (p > 0.5 ? 1 : 0);
    scrollTo({ top: to * journeyLen(), behavior: 'smooth' });
  }

  /* timeline knob = a scrollbar for the journey */
  let dragging = false;
  function seekFromPointer(e) {
    const r = tlTrack.getBoundingClientRect();
    scrollTo({ top: clamp((e.clientX - r.left) / r.width, 0, 1) * journeyLen(), behavior: 'instant' });
  }
  tlTrack.addEventListener('pointerdown', (e) => {
    if (S.mode !== 'tower' && S.mode !== 'plan' && S.mode !== 'scrub') return;
    dragging = true;
    tlTrack.setPointerCapture(e.pointerId);
    seekFromPointer(e);
  });
  tlTrack.addEventListener('pointermove', (e) => { if (dragging) seekFromPointer(e); });
  const endDrag = () => { dragging = false; };
  tlTrack.addEventListener('pointerup', endDrag);
  tlTrack.addEventListener('pointercancel', endDrag);
  tlTrack.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    scrollBy({ top: (e.key === 'ArrowRight' ? 1 : -1) * journeyLen() * 0.12, behavior: 'instant' });
  });

  /* ------------------------------------------------------------ pointer: parallax, light, cursor */
  const par = { nx: 0, ny: 0, cx: 0, cy: 0, amp: 0 };
  const cur = { x: -100, y: -100, tx: -100, ty: -100 };
  const cursorEl = $('#cursor');
  addEventListener('pointermove', (e) => {
    par.nx = (e.clientX / innerWidth - 0.5) * 2;
    par.ny = (e.clientY / innerHeight - 0.5) * 2;
    cur.tx = e.clientX; cur.ty = e.clientY;
    if (S.mode === 'plan' || S.mode === 'room') {
      const r = frame.getBoundingClientRect();
      planLight.style.setProperty('--mx', ((e.clientX - r.left) / r.width) * 100 + '%');
      planLight.style.setProperty('--my', ((e.clientY - r.top) / r.height) * 100 + '%');
    }
  }, { passive: true });
  if (finePointer) {
    body.classList.add('has-cursor');
    addEventListener('pointerdown', () => body.classList.add('cursor-down'));
    addEventListener('pointerup', () => body.classList.remove('cursor-down'));
    document.addEventListener('pointerover', (e) => body.classList.toggle('cursor-hover', !!e.target.closest('[data-cursor]')));
    document.documentElement.addEventListener('pointerleave', () => body.classList.add('cursor-hidden'));
    document.documentElement.addEventListener('pointerenter', () => body.classList.remove('cursor-hidden'));
  }
  function frameLoop() {
    // parallax amplitude depends on where we are
    const ampT = reduced ? 0 : ({ tower: 0.4, plan: 1, room: 0.8 }[S.mode] || 0);
    par.amp = lerp(par.amp, ampT, 0.05);
    par.cx = lerp(par.cx, par.nx, 0.06);
    par.cy = lerp(par.cy, par.ny, 0.06);
    const a = par.amp;
    cam.style.transform = `perspective(1600px) rotateX(${(-par.cy * 2.2 * a).toFixed(3)}deg) rotateY(${(par.cx * 3 * a).toFixed(3)}deg) translate3d(${(-par.cx * 12 * a).toFixed(2)}px,${(-par.cy * 8 * a).toFixed(2)}px,0) scale(${(1 + 0.03 * a).toFixed(4)})`;
    if (hoverBand && S.mode === 'tower') positionCard(hoverBand);
    cur.x = lerp(cur.x, cur.tx, 0.28); cur.y = lerp(cur.y, cur.ty, 0.28);
    if (finePointer) cursorEl.style.transform = `translate3d(${cur.x.toFixed(1)}px,${cur.y.toFixed(1)}px,0)`;
    requestAnimationFrame(frameLoop);
  }

  /* ------------------------------------------------------------ loader */
  async function loadVideos() {
    const jobs = [['tower', C.videos.tower, vT], ...C.rooms.map((r) => [r.id, r.video, roomVid[r.id]])];
    const got = {}, tot = {};
    let shown = 0;
    const fill = $('#ld-fill'), pct = $('#ld-pct');
    const paint = () => {
      const g = Object.values(got).reduce((a, b) => a + b, 0);
      const t = jobs.reduce((a, j) => a + (tot[j[0]] || 1.5e6), 0);
      const target = clamp(g / t, 0, 1);
      shown = lerp(shown, target, 0.25);
      fill.style.transform = `scaleX(${shown})`;
      pct.textContent = Math.round(shown * 100);
    };
    const timer = setInterval(paint, 40);

    await Promise.all(jobs.map(async ([key, url, el]) => {
      let src = url;
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status);
        tot[key] = +res.headers.get('content-length') || 0;
        const reader = res.body.getReader(), chunks = [];
        got[key] = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); got[key] += value.length;
          if (!tot[key]) tot[key] = got[key] * 1.2;
        }
        tot[key] = got[key];
        src = URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
      } catch (err) {
        got[key] = tot[key] = 1; // file:// or blocked fetch → stream directly instead
      }
      await new Promise((res) => {
        const done = () => res();
        el.addEventListener('loadeddata', done, { once: true });
        el.addEventListener('error', done, { once: true });
        setTimeout(done, 9000);
        el.src = src;
        el.load();
      });
    }));
    got.__ = 1e12; // force 100%
    for (let i = 0; i < 12; i++) { shown = lerp(shown, 1, 0.5); fill.style.transform = `scaleX(${shown})`; pct.textContent = Math.round(shown * 100); await wait(30); }
    clearInterval(timer);
    pct.textContent = 100; fill.style.transform = 'scaleX(1)';
  }

  /* ------------------------------------------------------------ modal */
  const dialog = $('#tour-dialog'), form = $('#tour-form');
  let submitLabel = 'Book my viewing';
  function openTour(kind, interest) {
    const sel = $('#m-interest');
    sel.innerHTML = '';
    const opts = [
      [`${unitName(S.floor)} — Level ${S.floor}`, `${unitName(S.floor)} level ${S.floor}`],
      ...(C.residences || []).filter((r) => r.name !== unitName(S.floor)).map((r) => [r.name, r.name]),
      ['Not sure yet', 'Undecided'],
    ];
    opts.forEach(([l, v]) => sel.add(new Option(l, v)));
    if (interest) { const i = [...sel.options].findIndex((o) => o.value === interest); if (i >= 0) sel.selectedIndex = i; }
    const plan = kind === 'plan';
    $('#m-eyebrow').textContent = plan ? 'Floor plan' : 'Viewing';
    $('#m-title').textContent = plan ? 'Get the floor plan' : 'Book a private viewing';
    $('#m-sub').textContent = plan
      ? 'Tell us where to send it and we\u2019ll email the full plan, finishes and pricing.'
      : 'Leave your details and someone from the sales team will reach out within one business day.';
    submitLabel = plan ? 'Send me the floor plan' : 'Book my viewing';
    $('#m-submit').textContent = submitLabel;
    $('#m-ok').hidden = true; $('#m-err').hidden = true;
    body.classList.add('cursor-hidden');
    dialog.showModal();
  }
  dialog.addEventListener('close', () => body.classList.remove('cursor-hidden'));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  $('#m-close').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const err = $('#m-err');
    if (!data.name.trim() || !/^\S+@\S+\.\S+$/.test(data.email)) {
      err.textContent = 'Please add your name and a valid email address.'; err.hidden = false; return;
    }
    err.hidden = true;
    const btn = $('#m-submit'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      if (C.lead.endpoint) {
        const res = await fetch(C.lead.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ...data, source: 'aurelle-tower' }) });
        if (!res.ok) throw new Error('bad response');
      } else if (C.lead.email) {
        const sub = encodeURIComponent('Viewing request — ' + data.interest);
        const bod = encodeURIComponent(`Name: ${data.name}\nEmail: ${data.email}\nPhone: ${data.phone}\nInterest: ${data.interest}\n\n${data.message}`);
        window.location.href = `mailto:${C.lead.email}?subject=${sub}&body=${bod}`;
      }
      $('#m-ok').hidden = false; form.reset();
    } catch (_) {
      err.textContent = 'Something went wrong sending that. Please try again.'; err.hidden = false;
    } finally { btn.disabled = false; btn.textContent = submitLabel; }
  });

  /* ------------------------------------------------------------ wiring */
  async function goHome() {
    if (S.busy) return;
    if (S.mode === 'room') { await backToPlan(); await wait(60); }
    if (S.mode === 'plan') await backToTower();
  }
  function wire() {
    $('#p-back').addEventListener('click', backToTower);
    $('#r-back').addEventListener('click', backToPlan);
    $('#p-req').addEventListener('click', () => openTour('plan'));
    $('#cta-tour').addEventListener('click', () => openTour('tour'));
    const toTop = () => (window.scrollY > 2 ? new Promise((res) => { scrollTo({ top: 0, behavior: 'smooth' }); const t = setInterval(() => { if (window.scrollY < 2) { clearInterval(t); res(); } }, 40); setTimeout(() => { clearInterval(t); res(); }, 1800); }) : Promise.resolve());
    $('#brand').addEventListener('click', async (e) => { e.preventDefault(); await toTop(); goHome(); });
    document.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', async () => {
      await toTop();
      await goHome();
      if (b.dataset.nav === 'penthouse' && S.mode === 'tower') enterFloor(C.tower.penthouseFloor);
    }));
    // anchors to the detail sections
    document.querySelectorAll('[data-scroll]').forEach((a) => a.addEventListener('click', async (e) => {
      const t = document.querySelector(a.getAttribute('href'));
      if (!t) return;
      e.preventDefault();
      if (S.mode === 'room') await backToPlan();
      t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    $('#scroll-cue').addEventListener('click', () => $('#location').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    document.querySelectorAll('[data-open-tour]').forEach((b) => b.addEventListener('click', () => openTour('tour')));
    const nav = $('#nav');
    const onScroll = () => nav.classList.toggle('is-solid', window.scrollY > journeyLen() + exp.clientHeight * 0.45);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    buildSections();
    $('#stage').addEventListener('click', (e) => { if (S.mode === 'tower' && !e.target.closest('.band')) hideCard(); });
    addEventListener('scroll', onJourneyScroll, { passive: true });
    // while a clip is playing / you are inside a room, the page itself stays put
    const freeze = (e) => { if (isLocked(S.mode) && !e.target.closest('.panel, dialog')) e.preventDefault(); };
    addEventListener('wheel', freeze, { passive: false });
    addEventListener('touchmove', freeze, { passive: false });
    addEventListener('keydown', (e) => { if (isLocked(S.mode) && [' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && !dialog.open) e.preventDefault(); });
    addEventListener('resize', layout);
    addEventListener('keydown', (e) => {
      if (dialog.open) return;
      if (e.key === 'Escape' || e.key === 'Backspace') { if (S.mode === 'room') backToPlan(); else if (S.mode === 'plan') backToTower(); }
      if (S.mode === 'tower' && hoverBand && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const cur = hoverBand ? +hoverBand.dataset.floor : C.tower.featuredFloor + (e.key === 'ArrowUp' ? -1 : 1);
        const next = clamp(cur + (hoverBand ? (e.key === 'ArrowUp' ? 1 : -1) : 0), C.tower.topFloor - C.tower.rows + 1, C.tower.topFloor);
        const b = bandEl(next); if (b) hotBand(b);
      }
      if (S.mode === 'tower' && e.key === 'Enter' && hoverBand && document.activeElement === document.body) {
        const f = +hoverBand.dataset.floor; if (isAvail(f)) enterFloor(f);
      }
      const n = +e.key;
      if (n >= 1 && n <= C.rooms.length) { const id = C.rooms[n - 1].id; if (S.mode === 'plan') diveToRoom(id); else if (S.mode === 'room') switchRoom(id); }
    });
  }

  /* ------------------------------------------------------------ detail sections */
  function buildSections() {
    // homes grid (from config.residences)
    const grid = $('#res-grid');
    const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
    (C.residences || []).forEach((r) => {
      const cls = r.status === 'Available' ? '' : r.status === 'Limited' ? 'is-limited' : 'is-enq';
      const el = document.createElement('article');
      el.className = 'pcard reveal';
      el.innerHTML = `<div class="pcard__img"><img src="${r.image}" alt="" loading="lazy" decoding="async"><span class="pstatus ${cls}">${r.status}</span></div>` +
        `<div class="pcard__body"><h3>${r.name}</h3><ul class="pcard__spec"><li>${r.beds}</li><li>${r.baths}</li><li>${r.size}</li><li>${r.floors}</li></ul>` +
        `<div class="pcard__foot"><div><small>Guide price from</small><b>${r.from}</b></div><button class="pcard__go" type="button" aria-label="Enquire about ${r.name}" data-cursor>${arrow}</button></div></div>`;
      el.addEventListener('click', () => openTour('tour', r.name));
      grid.appendChild(el);
    });

    // amenities: hover / focus / tap a panel to open it
    const panels = [...document.querySelectorAll('.amn')];
    const openPanel = (p) => panels.forEach((x) => { const on = x === p; x.classList.toggle('is-active', on); x.setAttribute('aria-expanded', on); });
    panels.forEach((p) => {
      p.addEventListener('mouseenter', () => finePointer && openPanel(p));
      p.addEventListener('focus', () => openPanel(p));
      p.addEventListener('click', () => openPanel(p));
    });
    if (panels[0]) openPanel(panels[0]);

    // reveal-on-scroll (staggered inside grids) + count-up numbers
    const stagger = ['.pgrid > article', '.times > li', '.ledger > li', '.astats > li', '.bento > figure'];
    stagger.forEach((sel) => document.querySelectorAll(sel).forEach((el, i) => el.style.setProperty('--d', (i % 8) * 0.07 + 's')));
    const countUp = (el) => {
      const to = +el.dataset.count, suf = el.dataset.suffix || '', t0 = performance.now(), ms = 1600;
      const step = (now) => {
        const k = clamp((now - t0) / ms, 0, 1);
        el.textContent = Math.round(to * easeOut(k)).toLocaleString('en-US') + suf;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add('in');
        const n = en.target.querySelector('[data-count]');
        if (n && !reduced) countUp(n);
        io.unobserve(en.target);
      });
    }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
    document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

    // cursor hover + brand name + year
    document.querySelectorAll('main .sec a, main .sec button, .foot a').forEach((el) => (el.dataset.cursor = ''));
    const nm = C.brand.name, title = nm.charAt(0) + nm.slice(1).toLowerCase();
    document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = title));
    document.querySelectorAll('[data-brand-lower]').forEach((el) => (el.textContent = nm.toLowerCase()));
    document.querySelectorAll('[data-brand-mark]').forEach((el) => (el.innerHTML = LOGO));
    const top = $('#to-top'); if (top) top.addEventListener('click', (e) => { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); });
    const yr = $('#yr'); if (yr) yr.textContent = new Date().getFullYear();
  }

  /* ------------------------------------------------------------ boot */
  function applyBrand() {
    const B = C.brand;
    document.title = `${B.name} — Waterfront Residences`;
    ['#ld-mark', '#brand-mark'].forEach((s) => ($(s).innerHTML = LOGO));
    ['#ld-name', '#brand-name'].forEach((s) => ($(s).textContent = B.name.toLowerCase()));
    $('#hc-eyebrow').textContent = B.eyebrow;
    $('#hc-title').innerHTML = `${B.headline[0]}<br><em>${B.headline[1]}</em>`;
    $('#hc-blurb').textContent = B.blurb;
    $('#hint-text').textContent = finePointer ? 'Move over the tower to pick a level' : 'Tap a level to preview it';
  }

  async function boot() {
    applyBrand();
    buildBands();
    buildPlan();
    layout();
    fillPanel();
    applyTowerProgress(0);
    wire();
    requestAnimationFrame(frameLoop);

    await loadVideos();
    S.D = vT.duration || 5;
    vT.currentTime = 0;
    await wait(250);
    $('#loader').classList.add('is-done');
    body.classList.add('intro');
    setMode('tower');
    setTimeout(() => body.classList.remove('intro'), 4200);
    onJourneyScroll();
    window.__aurelle = { S, enterFloor, backToTower, diveToRoom, backToPlan, switchRoom, bandEl };
  }
  boot();
})();
