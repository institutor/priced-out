/* Limen: the pen that draws the people, the hand-off from the loader,
   the scroll engine, and the price line. No libraries. */
(() => {
  "use strict";

  const root = document.documentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  /* ------------------------------------------------------------------
     The pen. Every line wobbles a little, and every drawing is made
     three times with a different wobble, so it boils like hand animation.
     ------------------------------------------------------------------ */

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  }

  // A smooth curve through points (Catmull-Rom turned into cubic curves).
  function curve(pts) {
    const f = (n) => n.toFixed(1);
    let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(i - 1, 0)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(i + 2, pts.length - 1)];
      d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)}`;
      d += ` ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)}`;
      d += ` ${f(p2[0])},${f(p2[1])}`;
    }
    return d;
  }

  function makePen(seed) {
    const r = rng(seed);
    const j = (a) => (r() - 0.5) * 2 * a;
    const pen = {
      line(x1, y1, x2, y2, wobble, step = 46) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        const n = Math.max(2, Math.round(len / step) + 1);
        const wob = wobble ?? Math.min(2.2, len * 0.06);
        const pts = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const edge = i === 0 || i === n ? 0.5 : 1;
          pts.push([x1 + (x2 - x1) * t + j(wob * edge), y1 + (y2 - y1) * t + j(wob * edge)]);
        }
        return curve(pts);
      },
      // A closed shape drawn the way a hand does it: not quite round, and past its own start.
      loop(cx, cy, rx, ry) {
        const n = 8;
        const start = r() * Math.PI * 2;
        const pts = [];
        for (let i = 0; i <= n + 1; i++) {
          const a = start + (i / n) * Math.PI * 2;
          const k = 1 + j(0.07);
          pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
        }
        return curve(pts);
      },
      box(x, y, w, h) {
        return [
          pen.line(x - 1.5, y, x + w + 2, y),
          pen.line(x + w, y - 1.5, x + w, y + h + 2),
          pen.line(x + w + 1.5, y + h, x - 2, y + h),
          pen.line(x, y + h + 1.5, x, y - 2),
        ];
      },
      // Diagonal shading inside a rectangle.
      hatch(x, y, w, h, gap = 9) {
        const out = [];
        for (let t = gap; t < w + h; t += gap) {
          out.push({
            d: pen.line(x + Math.max(0, t - h), y + Math.min(t, h), x + Math.min(t, w), y + Math.max(0, t - w)),
            h: true,
          });
        }
        return out;
      },
      mark(strokes) {
        return strokes.flat(Infinity).map((d) => ({ d, h: true }));
      },
    };
    return pen;
  }

  // One person, feet at (x, y). About 30 units tall when s is 1.
  function person(pen, x, y, s = 1, pose = "stand") {
    const out = pose === "out";
    const lean = out ? 2.4 * s : 0;
    const hip = [x, y - 12 * s];
    const neck = [x + lean, y - 23 * s];
    const sh = [x + lean * 0.8, y - 21 * s];
    const head = [neck[0] + (out ? 2 * s : 0), neck[1] - 5.2 * s + (out ? 1.6 * s : 0)];

    let lf = [x - 3.4 * s, y];
    let rf = [x + 3.4 * s, y];
    let la = [x - 5.6 * s, y - 13 * s];
    let ra = [x + 5.6 * s, y - 13 * s];
    if (pose === "up") { la = [x - 6.4 * s, y - 28 * s]; ra = [x + 6.4 * s, y - 28 * s]; }
    if (out) { la = [x - 1.5 * s, y - 10.5 * s]; ra = [x + 4.6 * s, y - 11 * s]; }
    if (pose === "walk1") { lf = [x - 5.6 * s, y]; rf = [x + 5.6 * s, y]; la = [x + 5 * s, y - 14 * s]; ra = [x - 5 * s, y - 14 * s]; }
    if (pose === "walk2") { lf = [x - 1.2 * s, y]; rf = [x + 1.6 * s, y]; la = [x - 2 * s, y - 12.5 * s]; ra = [x + 2 * s, y - 12.5 * s]; }

    return [
      pen.loop(head[0], head[1], 4.6 * s, 4.9 * s),
      pen.line(neck[0], neck[1], hip[0], hip[1]),
      pen.line(hip[0], hip[1], lf[0], lf[1]),
      pen.line(hip[0], hip[1], rf[0], rf[1]),
      pen.line(sh[0], sh[1], la[0], la[1]),
      pen.line(sh[0], sh[1], ra[0], ra[1]),
    ];
  }

  function envelope(pen, x, y, w, h) {
    return [
      pen.box(x, y, w, h),
      pen.line(x, y, x + w / 2, y + h * 0.56),
      pen.line(x + w, y, x + w / 2, y + h * 0.56),
    ];
  }

  const drawings = {
    // A few people in a row, standing on whatever is below them.
    row(pen, o) {
      const lay = rng(o.seed + 5);
      const out = [];
      for (let i = 0; i < o.n; i++) {
        const x = 14 + i * 28 + (lay() - 0.5) * 8;
        const s = 1.05 + lay() * 0.32;
        out.push(person(pen, x, 44, s, lay() > 0.72 ? "up" : "stand"));
      }
      return out;
    },
    walker(pen, o, f) {
      return person(pen, 15, 44, 1.2, f % 2 === 0 ? "walk1" : "walk2");
    },
    // A big plan with a little use at the bottom of it.
    light(pen) {
      return [
        pen.line(8, 226, 312, 226),
        pen.box(34, 28, 176, 198),
        pen.hatch(38, 198, 168, 26, 8),
        person(pen, 262, 226, 2.3, "stand"),
      ];
    },
    // A small plan with far more use than it holds.
    heavy(pen) {
      return [
        pen.line(8, 226, 312, 226),
        pen.box(128, 124, 118, 102),
        pen.hatch(132, 128, 110, 96, 9),
        pen.box(140, 72, 74, 52),
        pen.hatch(144, 76, 66, 46, 9),
        pen.box(188, 30, 58, 42),
        pen.hatch(192, 34, 50, 36, 9),
        person(pen, 66, 226, 2.3, "up"),
      ];
    },
    reader(pen) {
      return [
        person(pen, 24, 68, 1.6, "stand"),
        pen.loop(54, 36, 11, 11),
        pen.line(46, 44, 34, 48),
        pen.box(78, 26, 28, 42),
        pen.mark([pen.line(84, 36, 100, 36), pen.line(84, 45, 100, 45), pen.line(84, 54, 95, 54)]),
      ];
    },
    click(pen) {
      const p = [[0, 0], [0, 30], [8, 23], [13, 35], [18, 33], [13, 21], [23, 21], [0, 0]].map(([x, y]) => [x + 34, y + 30]);
      const arrow = p.slice(1).map((q, i) => pen.line(p[i][0], p[i][1], q[0], q[1]));
      return [
        arrow,
        pen.mark([pen.line(27, 24, 20, 17), pen.line(34, 21, 34, 11), pen.line(41, 24, 48, 17)]),
        pen.box(74, 14, 36, 12),
        pen.box(74, 32, 36, 12),
        pen.box(74, 50, 36, 12),
      ];
    },
    door(pen) {
      return [
        person(pen, 24, 68, 1.5, "walk1"),
        pen.line(52, 68, 52, 14),
        pen.line(52, 14, 82, 14),
        pen.line(82, 14, 82, 68),
        pen.line(82, 14, 97, 20),
        pen.line(97, 20, 97, 71),
        pen.line(97, 71, 82, 68),
        pen.mark([pen.loop(92, 45, 1.8, 1.8)]),
        person(pen, 112, 68, 1.35, "stand"),
      ];
    },
    letter(pen) {
      return [
        envelope(pen, 16, 26, 62, 42),
        pen.loop(47, 50, 6, 6),
        pen.mark([pen.line(88, 44, 95, 52), pen.line(95, 52, 110, 30)]),
      ];
    },
    "letter-big"(pen) {
      return [
        envelope(pen, 30, 36, 300, 184),
        pen.loop(180, 139, 22, 22),
        pen.mark([pen.loop(180, 139, 13, 13), pen.line(172, 139, 178, 146), pen.line(178, 146, 190, 131)]),
        pen.box(262, 52, 48, 34),
      ];
    },
    undo(pen) {
      const pts = [];
      for (let a = 40; a <= 320; a += 28) {
        const t = (a * Math.PI) / 180;
        pts.push([60 + Math.cos(t) * 42, 62 - Math.sin(t) * 42]);
      }
      const [tx, ty] = pts[0];
      return [curve(pts), pen.line(tx, ty, tx - 16, ty - 3), pen.line(tx, ty, tx + 2, ty + 17)];
    },
    edge(pen) {
      return [pen.line(-10, 8, 1210, 8, 3), pen.line(-10, 10, 1210, 6, 3)];
    },
    // A slanted edge for a box stretched to the whole screen: 100 units wide and 100 tall.
    "edge-slant"(pen) {
      return [pen.line(59, -2, 41, 102, 0.28, 8), pen.line(59.4, -2, 40.7, 102, 0.28, 8)];
    },
    ring(pen) {
      return [pen.loop(100, 50, 93, 41), pen.loop(100, 51, 96, 44)];
    },
  };

  function make(tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }

  function frame(fn, seed, f, o) {
    const g = make("g", { class: `fr fr${f}` });
    const strokes = [fn(makePen(seed * 131 + f * 977), o, f)].flat(Infinity);
    strokes.forEach((s, i) => {
      const p = make("path", { d: typeof s === "string" ? s : s.d, pathLength: 1 });
      if (s.h) p.setAttribute("class", "h");
      p.style.setProperty("--i", i);
      g.appendChild(p);
    });
    return g;
  }

  function render(svg) {
    const name = svg.dataset.draw;
    const fn = drawings[name];
    if (!fn) return;
    const seed = +svg.dataset.seed || 1;
    const o = { n: +svg.dataset.n || 1, seed };
    const frames = name === "walker" ? 4 : 3;
    if (frames === 4) svg.classList.add("four");
    if (name === "row") svg.setAttribute("viewBox", `0 0 ${o.n * 28} 46`);
    svg.textContent = "";
    for (let f = 0; f < frames; f++) svg.appendChild(frame(fn, seed, f, o));
  }

  /* ------------------------------------------------------------------
     The crowd in the first pinned scene. Twelve people, six of each kind,
     standing mixed. The stylesheet walks each one to their own group as
     the scene opens; here they are only drawn and given their places.
     ------------------------------------------------------------------ */

  function buildCast() {
    const order = [0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0]; // 0 pays for too much, 1 has outgrown the plan
    const lay = rng(77);
    const seen = [0, 0];
    const people = order.map((side, m) => ({
      side, m, k: seen[side]++, wait: (lay() * 0.36).toFixed(3), j: Math.round((lay() - 0.5) * 30), s: 1.04 + lay() * 0.18,
    }));
    for (const host of $$(".cast")) {
      people.forEach((p, i) => {
        const svg = make("svg", { class: "hd who", viewBox: "0 0 30 46" });
        svg.style.cssText = `--m:${p.m};--k:${p.k};--side:${p.side};--w:${p.wait};--j:${p.j}`;
        for (let f = 0; f < 3; f++) svg.appendChild(frame((pen) => person(pen, 15, 44, p.s, p.side ? "up" : "stand"), 900 + i, f));
        host.appendChild(svg);
      });
      for (const side of [0, 1]) {
        const loop = make("svg", { class: "hd loop", viewBox: "0 0 200 100", preserveAspectRatio: "none" });
        loop.style.setProperty("--side", side);
        for (let f = 0; f < 3; f++) loop.appendChild(frame(drawings.ring, 950 + side, f, {}));
        host.appendChild(loop);
      }
    }
  }

  /* ------------------------------------------------------------------
     The ruler above the closing sentence: a number every five dollars,
     a tick for every dollar, and a marker on the price in use.
     ------------------------------------------------------------------ */

  let rulerEl = null;
  let rulerMark = null;

  function buildRuler() {
    const run = $(".ruler-run");
    if (!run) return;
    for (let v = 5; v <= P_MAX; v += 5) {
      const n = document.createElement("span");
      n.style.setProperty("--v", v);
      n.textContent = `$${v}`;
      run.appendChild(n);
    }
    const ticks = make("svg", { class: "hd ticks", viewBox: `0 0 ${(P_MAX - P_MIN) * 10} 26`, preserveAspectRatio: "none" });
    for (let f = 0; f < 3; f++) {
      ticks.appendChild(frame((pen) => {
        const out = [pen.line(0, 4, (P_MAX - P_MIN) * 10, 4, 1.6)];
        for (let v = P_MIN; v <= P_MAX; v++) {
          const x = (v - P_MIN) * 10;
          out.push(pen.line(x, 4, x, v % 5 === 0 ? 23 : 13, 0.07));
        }
        return out;
      }, 400, f));
    }
    run.appendChild(ticks);
    rulerMark = document.createElement("b");
    rulerMark.className = "ruler-mark";
    run.appendChild(rulerMark);
    rulerEl = $("#ruler");
  }

  function showOnRuler(p) {
    if (!rulerEl) return;
    rulerEl.style.setProperty("--at", p);
    rulerMark.textContent = `$${p}`;
  }

  /* ------------------------------------------------------------------
     The price line. Sample data: the most each invented person said
     they would pay each month.
     ------------------------------------------------------------------ */

  const DATA = {
    cancelled: [8, 10, 12, 12, 14, 15, 15, 16, 18, 18, 19, 20, 20, 22, 22, 24, 25, 25, 28, 30, 32, 35, 40, 48],
    trial: [0, 0, 4, 5, 5, 6, 8, 8, 9, 10, 10, 10, 12, 12, 12, 14, 15, 15, 16, 18, 20, 20, 24, 30],
  };
  DATA.both = [...DATA.cancelled, ...DATA.trial];

  const P_MIN = 4;
  const P_MAX = 60;
  const P_START = 29;
  const yOf = (dollars) => (360 - (clamp(dollars, 0, 60) / 60) * 320) / 400;

  const price = { now: P_START, group: "cancelled", figs: [], raf: 0 };
  const ui = {
    plate: $("#plate"),
    crowd: $("#crowd"),
    pline: $("#pline"),
    ptag: $("#ptag"),
    range: $("#price"),
    title: $("#lineTitle"),
    sub: $("#lineSub"),
  };

  function buildCrowd() {
    const values = DATA[price.group];
    const n = values.length;
    const s = n > 30 ? 0.62 : 0.84;
    const lay = rng(77 + n);
    const slots = values.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const k = Math.floor(lay() * (i + 1));
      [slots[i], slots[k]] = [slots[k], slots[i]];
    }
    ui.crowd.textContent = "";
    price.figs = values.map((w, i) => {
      const x = 22 + (slots[i] + 0.5) * (356 / n) + (lay() - 0.5) * 4;
      const y = yOf(w) * 400;
      const cheer = lay() > 0.8 ? "up" : "stand";
      const g = make("g", { class: "fig" });
      const pin = make("g", { class: "p-in" });
      const pout = make("g", { class: "p-out" });
      for (let f = 0; f < 3; f++) {
        pin.appendChild(frame((pen) => person(pen, x, y, s, cheer), 300 + i, f));
        pout.appendChild(frame((pen) => person(pen, x, y, s, "out"), 700 + i, f));
      }
      g.append(pin, pout);
      ui.crowd.appendChild(g);
      return { g, w };
    });
  }

  function setPrice(value) {
    const p = Math.round(clamp(value, P_MIN, P_MAX));
    price.now = p;
    let stay = 0;
    for (const fig of price.figs) {
      const left = fig.w < p;
      fig.g.classList.toggle("out", left);
      if (!left) stay++;
    }
    const out = price.figs.length - stay;
    ui.pline.style.setProperty("--y", yOf(p).toFixed(4));
    ui.ptag.textContent = `$${p}`;
    showOnRuler(p);
    ui.range.value = p;
    ui.range.setAttribute("aria-valuetext", `$${p} a month, ${out} left out`);
    // The two numbers in the title tick over like a counter: from below when they rise, from above when they fall.
    if (!ui.nums) {
      ui.title.innerHTML = '$<span class="num"></span> leaves <span class="num"></span> out';
      ui.nums = $$(".num", ui.title);
      ui.was = [null, null];
    }
    [p, out].forEach((now, i) => {
      if (ui.was[i] === now) return;
      const num = ui.nums[i];
      num.textContent = now;
      if (ui.was[i] !== null && !still && typeof num.animate === "function") {
        const from = now > ui.was[i] ? "0.32em" : "-0.32em";
        num.animate(
          [{ transform: "translate3d(0, " + from + ", 0)", opacity: 0.25 }, { transform: "none", opacity: 1 }],
          { duration: 240, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        );
      }
      ui.was[i] = now;
    });
    if (stay === 0) ui.sub.textContent = "Nobody stays at this price.";
    else if (stay === 1) ui.sub.textContent = `1 stays, and would pay $${p} a month.`;
    else ui.sub.textContent = `${stay} stay. Together they would pay $${stay * p} a month.`;
  }

  function bestPrice() {
    let best = P_MIN;
    let most = -1;
    for (let p = P_MIN; p <= P_MAX; p++) {
      const earned = DATA[price.group].filter((w) => w >= p).length * p;
      if (earned > most) { most = earned; best = p; }
    }
    return best;
  }

  function glideTo(target) {
    cancelAnimationFrame(price.raf);
    if (still) { setPrice(target); return; }
    const from = price.now;
    const t0 = performance.now();
    const step = (now) => {
      const t = clamp((now - t0) / 650);
      const e = 1 - Math.pow(1 - t, 3);
      setPrice(from + (target - from) * e);
      if (t < 1) price.raf = requestAnimationFrame(step);
    };
    price.raf = requestAnimationFrame(step);
  }

  function wirePrice() {
    if (!ui.plate) return;
    buildCrowd();
    setPrice(P_START);

    const fromPointer = (e) => {
      const box = ui.plate.getBoundingClientRect();
      const frac = (e.clientY - box.top) / box.height;
      cancelAnimationFrame(price.raf);
      setPrice(((360 - frac * 400) / 320) * 60);
    };
    let dragging = false;
    ui.plate.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" && !e.target.closest(".pline")) return;
      dragging = true;
      ui.plate.setPointerCapture(e.pointerId);
      fromPointer(e);
    });
    ui.plate.addEventListener("pointermove", (e) => { if (dragging) fromPointer(e); });
    const drop = () => { dragging = false; };
    ui.plate.addEventListener("pointerup", drop);
    ui.plate.addEventListener("pointercancel", drop);

    ui.range.addEventListener("input", () => { cancelAnimationFrame(price.raf); setPrice(+ui.range.value); });

    $$(".tabbtn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".tabbtn").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        price.group = btn.dataset.group;
        buildCrowd();
        setPrice(price.now);
      });
    });

    $("#best").addEventListener("click", () => glideTo(bestPrice()));
    $("#reset").addEventListener("click", () => glideTo(P_START));

    // Typing a price moves the ruler to it straight away; the crowd changes only when the sentence is sent.
    $("#askPrice").addEventListener("input", (e) => {
      const typed = parseInt(e.target.value.replace(/[^0-9]/g, ""), 10);
      showOnRuler(Number.isNaN(typed) ? price.now : Math.round(clamp(typed, P_MIN, P_MAX)));
    });
    $("#askForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const typed = parseInt($("#askPrice").value.replace(/[^0-9]/g, ""), 10);
      const target = Number.isNaN(typed) ? P_START : typed;
      // The answer appears under the sentence. The page stays where it is; the crowd further up takes the price too.
      setPrice(target);
      $("#askNote").textContent = `With the sample crowd, ${ui.title.textContent}. ${ui.sub.textContent} Nothing is sent anywhere.`;
    });
  }

  /* ------------------------------------------------------------------
     Scroll. Three kinds of movement, all eased toward where the scroll
     says they should be:
       lift   moves up faster than the page while the hero is in view
       shift  drifts and turns as its own middle crosses the screen
       open   a pinned scene whose next field opens from the inside out
       gather pieces that fly in from different sides and lock together
     ------------------------------------------------------------------ */

  const lifts = $$("[data-lift]").map((el) => ({ el, k: +el.dataset.lift, cur: 0 }));
  const shifts = $$("[data-shift]").map((el) => ({
    el, x: +el.dataset.x || 0, y: +el.dataset.y || 0, r: +el.dataset.r || 0, s: +el.dataset.s || 0, vw: +el.dataset.vw || 0, mid: 0, cur: null,
  }));
  const opens = $$("[data-open]").map((el) => ({ el, top: 0, h: 1 }));
  const gathers = $$("[data-gather]").map((el) => ({ el, span: +el.dataset.gather || 1, top: 0 }));
  const hero = $(".hero");
  const stages = $$(".bar .stage");
  const board = $(".board");
  const tiles = $$(".board .tile");

  let vh = innerHeight;
  let drift = 1;
  let heroH = 0;
  let wide = "";
  let running = false;

  function measure() {
    vh = innerHeight;
    drift = clamp((innerWidth - 300) / 1000, 0.08, 1);
    heroH = hero ? hero.offsetHeight : 0;
    const sy = scrollY;
    for (const s of shifts) {
      s.el.style.transform = "";
      const b = s.el.getBoundingClientRect();
      s.mid = b.top + sy + b.height / 2;
      s.cur = null;
    }
    for (const o of opens) {
      const b = o.el.getBoundingClientRect();
      o.top = b.top + sy;
      o.h = b.height;
    }
    for (const g of gathers) g.top = g.el.getBoundingClientRect().top + sy;
    // How far each stage of the bar sits from the first one: that is how far it has to slide out.
    for (const st of stages) {
      st.style.setProperty("--fx", `${-st.offsetLeft}px`);
      st.style.setProperty("--fy", `${-st.offsetTop}px`);
    }
    // Each tile's way back to the middle of the board: it starts part of the way there and spreads outward.
    if (board) {
      for (const tile of tiles) {
        const cx = tile.offsetLeft + tile.offsetWidth / 2;
        const cy = tile.offsetTop + tile.offsetHeight / 2;
        tile.style.setProperty("--fx", ((board.offsetWidth / 2 - cx) * 0.6).toFixed(1));
        tile.style.setProperty("--fy", ((board.offsetHeight / 2 - cy) * 0.6).toFixed(1));
      }
    }
    kick();
  }

  function tick() {
    const sy = scrollY;
    let moving = false;

    root.classList.toggle("past-hero", sy > heroH);

    if (!still) {
      // The folders widen to the full screen in the first stretch of scrolling.
      if (hero) {
        const w = clamp(sy / (heroH * 0.16));
        const now = (w * w * (3 - 2 * w)).toFixed(3);
        if (now !== wide) { wide = now; hero.style.setProperty("--h", now); }
      }
      for (const l of lifts) {
        const want = Math.min(sy, heroH) * l.k;
        l.cur += (want - l.cur) * 0.14;
        if (Math.abs(want - l.cur) > 0.2) moving = true; else l.cur = want;
        l.el.style.transform = `translate3d(0,${(-l.cur).toFixed(1)}px,0)`;
      }
      for (const s of shifts) {
        const want = clamp((s.mid - (sy + vh / 2)) / vh, -1.1, 1.1);
        if (s.cur === null) s.cur = want;
        s.cur += (want - s.cur) * 0.1;
        if (Math.abs(want - s.cur) > 0.002) moving = true; else s.cur = want;
        s.el.style.transform =
          `translate3d(${((s.x * drift + s.vw * innerWidth / 100) * s.cur).toFixed(1)}px,${(s.y * s.cur).toFixed(1)}px,0) rotate(${(s.r * s.cur).toFixed(2)}deg) scale(${(1 - s.s * s.cur).toFixed(3)})`;
      }
      for (const g of gathers) {
        // Well below the screen the parts rest in their own places; they bunch up just before they come into view.
        const lead = sy + vh - g.top;
        const t = lead < -240 ? 1 : clamp(lead / (vh * g.span));
        g.el.style.setProperty("--t", (1 - Math.pow(1 - t, 3)).toFixed(4));
      }
    }

    let pinned = false;
    for (const o of opens) {
      const p = clamp((sy - o.top) / Math.max(1, o.h - vh));
      const eased = p * p * (3 - 2 * p);
      o.el.style.setProperty("--p", eased.toFixed(4));
      if (p > 0.01 && p < 0.99) pinned = true;
    }
    root.classList.toggle("pinned", pinned);

    if (moving) requestAnimationFrame(tick); else running = false;
  }

  function kick() {
    if (running) return;
    running = true;
    requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------
     Start.
     ------------------------------------------------------------------ */

  $$("svg[data-draw]").forEach(render);
  buildCast();
  buildRuler();
  wirePrice();

  // ---------- Big text, in pieces ----------
  // A headline marked data-move is cut into words, or into letters where its move needs them, so the stylesheet
  // can move each piece. Inputs, buttons and drawings inside a headline are left as they are.
  const crooked = [[-0.26, -5], [-0.1, 4], [-0.3, 4], [-0.16, -6], [-0.22, -4]];
  for (const el of $$("[data-move]")) {
    const letters = el.dataset.move === "meet";
    const say = el.textContent.replace(/\s+/g, " ").trim();
    let words = 0;
    let chars = 0;
    const cut = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 1) { if (!child.matches("input, button, svg, br, .blank")) cut(child); continue; }
        if (child.nodeType !== 3 || !child.nodeValue.trim()) continue;
        const run = document.createDocumentFragment();
        for (const part of child.nodeValue.split(/(\s+)/)) {
          if (!part) continue;
          if (!part.trim()) { run.append(" "); continue; }
          const w = document.createElement("span");
          w.className = "w";
          w.style.setProperty("--i", words);
          w.style.setProperty("--sd", words % 2 ? 1 : -1);
          if (el.dataset.move === "tumble") {
            const [dy, turn] = crooked[words % crooked.length];
            w.style.setProperty("--jy", `${dy}em`);
            w.style.setProperty("--jr", `${turn}deg`);
          }
          words += 1;
          if (letters) {
            for (const ch of part) {
              const cEl = document.createElement("span");
              cEl.className = "c";
              cEl.style.setProperty("--i", chars);
              cEl.style.setProperty("--sd", chars % 2 ? 1 : -1);
              cEl.textContent = ch;
              chars += 1;
              w.append(cEl);
            }
          } else w.textContent = part;
          run.append(w);
        }
        child.replaceWith(run);
      }
    };
    cut(el);
    el.style.setProperty("--n", letters ? chars : words);
    // Letter by letter would be spelled out by a screen reader, so the sentence is given whole instead.
    if (letters) {
      const hide = document.createElement("span");
      hide.setAttribute("aria-hidden", "true");
      hide.append(...el.childNodes);
      el.append(hide);
      el.setAttribute("aria-label", say);
    }
  }

  root.classList.add("fx");

  // ---------- The hand-off from the loader ----------
  // The loader's last field opens into five stripes that drop onto the folders.
  // The stylesheet does the moving; this tells it where the folders are. It only takes part when
  // it arrives while the loader is still counting. Later than that, or with motion turned down, the loader lifts by itself.
  const loader = $(".loader");
  let handing = false;
  if (loader && !still) {
    const clock = typeof loader.getAnimations === "function" ? $(".pane-2", loader).getAnimations()[0] : null;
    const late = clock && typeof clock.currentTime === "number" ? clock.currentTime : performance.now();
    const bands = $$(".bands i", loader);
    const sheets = $$(".stack .sheet");
    if (late < 600 && bands.length && bands.length === sheets.length) {
      handing = true;
      root.style.setProperty("--late", `${Math.round(late)}ms`);
      root.classList.add("turn");
      const aim = () => {
        const box = loader.getBoundingClientRect();
        bands.forEach((band, i) => {
          const to = sheets[i].getBoundingClientRect();
          band.style.setProperty("--x", `${(to.left + to.width / 2 - box.width / 2).toFixed(2)}px`);
          band.style.setProperty("--y", `${(to.top - box.top).toFixed(2)}px`);
          band.style.setProperty("--s", (to.width / box.width).toFixed(5));
        });
      };
      aim();
      // Once more just before the stripes set off, in case a restored scroll position moved things.
      setTimeout(aim, Math.max(0, 1040 - late));
      bands[bands.length - 1].addEventListener("animationend", (e) => { if (e.animationName === "band-fall") ready(); });
      setTimeout(() => ready(), 3400);
    }
  }

  // Drawings boil only while they are on screen.
  if (!still && "IntersectionObserver" in window) {
    const boil = new IntersectionObserver((entries) => {
      for (const e of entries) e.target.classList.toggle("live", e.isIntersecting);
    });
    $$(".hd").forEach((el) => boil.observe(el));
  }

  // Each part of a section arrives once, when it comes into view.
  const arrive = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          arrive.unobserve(e.target);
        }
      }, { threshold: 0.2, rootMargin: "0px 0px -6% 0px" })
    : null;

  let started = false;
  function ready() {
    if (started) return;
    started = true;
    root.classList.add("ready");
    $$(".rv").forEach((el) => (arrive ? arrive.observe(el) : el.classList.add("in")));
  }

  // With the hand-off the page starts when the last stripe has landed. Without it, it starts as the loader lifts.
  const LIFT_AT = 740;
  if (still || !loader) ready();
  else if (!handing) setTimeout(ready, Math.max(0, LIFT_AT - performance.now()));

  addEventListener("scroll", kick, { passive: true });
  let resizeTimer = 0;
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(measure, 120); });
  addEventListener("load", measure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  measure();
})();
