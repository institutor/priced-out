// The rules of the Limen free check. These are plain functions with no page and no network,
// so the same file runs in the browser and under the tests.

export const FIELDS = ["customer", "plan", "price", "included", "used"];

export const LABELS = {
  customer: "Customer",
  plan: "Plan",
  price: "Price each month",
  included: "Included in the plan",
  used: "Used last month",
};

// A lighter plan must still leave this much room above what the customer uses.
export const ROOM = 1.25;

function count(text, mark) {
  return text.split(mark).length - 1;
}

// Reads CSV text into rows of cells. Handles quotes, both line endings, and files split by ; or tabs.
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, "");
  const first = src.split(/\r?\n/, 1)[0];
  let sep = ",";
  for (const other of [";", "\t"]) {
    if (count(first, other) > count(first, sep)) sep = other;
  }
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += ch;
    }
  }
  endRow();
  return rows;
}

const HINTS = {
  included: [/includ/, /allow/, /limit/, /quota/, /\bcap\b/, /entitle/],
  used: [/\bused\b/, /usage/, /consum/, /actual/],
  price: [/price/, /mrr/, /amount/, /\bfee\b/, /paid/, /bill/],
  customer: [/customer/, /account/, /client/, /company/, /email/, /user/, /name/, /\bid\b/],
  plan: [/plan/, /tier/, /product/, /subscription/, /package/],
};

function tidy(header) {
  return String(header).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Guesses which column holds which field. A field it cannot place is left at -1.
export function guessColumns(headers) {
  const names = headers.map(tidy);
  const map = {};
  const taken = new Set();
  for (const field of FIELDS) map[field] = -1;
  for (const field of FIELDS) {
    const at = names.indexOf(field);
    if (at !== -1 && !taken.has(at)) {
      map[field] = at;
      taken.add(at);
    }
  }
  for (const field of Object.keys(HINTS)) {
    if (map[field] !== -1) continue;
    for (const hint of HINTS[field]) {
      const at = names.findIndex((name, j) => !taken.has(j) && hint.test(name));
      if (at !== -1) {
        map[field] = at;
        taken.add(at);
        break;
      }
    }
  }
  return map;
}

export function toNumber(value) {
  const text = String(value ?? "").replace(/[$€£,\s]/g, "");
  if (text === "") return NaN;
  return Number(text);
}

// Turns the table into customers. A row with a missing number is skipped, and so is a repeated customer.
export function readRows(table, map) {
  const rows = [];
  const seen = new Set();
  let skipped = 0;
  let repeated = 0;
  for (const line of table.slice(1)) {
    const id = String(line[map.customer] ?? "").trim();
    const plan = String(line[map.plan] ?? "").trim();
    const price = toNumber(line[map.price]);
    const included = toNumber(line[map.included]);
    const used = toNumber(line[map.used]);
    if (!id || !plan || !(price >= 0) || !(included > 0) || !(used >= 0)) {
      skipped++;
      continue;
    }
    if (seen.has(id)) {
      repeated++;
      continue;
    }
    seen.add(id);
    rows.push({ id, plan, price, included, used });
  }
  return { rows, skipped, repeated };
}

function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

// The plans a company sells, read off its customers, smallest first.
export function plansOf(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.plan)) groups.set(row.plan, []);
    groups.get(row.plan).push(row);
  }
  const plans = [];
  for (const [name, list] of groups) {
    plans.push({
      name,
      price: median(list.map((r) => r.price)),
      included: median(list.map((r) => r.included)),
      count: list.length,
    });
  }
  plans.sort((a, b) => a.included - b.included || a.price - b.price);
  return plans;
}

// "light" pays for more than they use, "heavy" has outgrown the plan, "fits" is neither.
export function fitOf(row, rules) {
  const ratio = row.used / row.included;
  if (ratio < rules.low) return "light";
  if (ratio > rules.high) return "heavy";
  return "fits";
}

// For every customer a plan doesn't fit, the plan that would. "to" is null when no such plan is sold.
export function suggest(rows, plans, rules) {
  const out = [];
  for (const row of rows) {
    const kind = fitOf(row, rules);
    if (kind === "fits") continue;
    let choices;
    if (kind === "light") {
      choices = plans.filter((p) => p.name !== row.plan && p.price < row.price && p.included >= row.used * ROOM);
      choices.sort((a, b) => a.price - b.price);
    } else {
      choices = plans.filter((p) => p.name !== row.plan && p.included > row.included && p.included >= row.used);
      choices.sort((a, b) => a.included - b.included);
    }
    out.push({ row, kind, to: choices[0] ?? null });
  }
  return out;
}

export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Picks the customers who get no offer, so there is a group to compare against.
// The pick depends only on the customer's name, so the same file gives the same group.
export function pickLeftAlone(offers, share, salt = "limen") {
  const left = new Set();
  for (const kind of ["light", "heavy"]) {
    const list = offers.filter((o) => o.kind === kind && o.to);
    list.sort((a, b) => hash(a.row.id + salt) - hash(b.row.id + salt) || (a.row.id < b.row.id ? -1 : 1));
    let n = Math.round(list.length * share);
    if (share > 0 && n === 0 && list.length >= 4) n = 1;
    for (const offer of list.slice(0, n)) left.add(offer.row.id);
  }
  return left;
}

// The forecast written down before any offer goes out.
export function forecastOf(offers, left, accept) {
  const sent = offers.filter((o) => o.to && !left.has(o.row.id));
  const change = sent.reduce((sum, o) => sum + (o.to.price - o.row.price), 0);
  return {
    offered: sent.length,
    accept: Math.round(sent.length * accept),
    revenue: Math.round(change * accept),
  };
}

// Everything that gets sealed: the rules, the forecast, and who is in which group.
export function sealOf(offers, left, rules, forecast, date) {
  return {
    what: "Limen free check, sealed forecast (prototype)",
    sealedOn: date,
    rules: { low: rules.low, high: rules.high, leftAlone: rules.leftAlone, accept: rules.accept },
    forecast: { offered: forecast.offered, accept: forecast.accept, revenue: forecast.revenue },
    offers: offers
      .filter((o) => o.to)
      .map((o) => ({
        customer: o.row.id,
        kind: o.kind === "light" ? "lighter" : "bigger",
        from: o.row.plan,
        fromPrice: o.row.price,
        to: o.to.name,
        toPrice: o.to.price,
        group: left.has(o.row.id) ? "left alone" : "offered",
      })),
  };
}

// A SHA-256 fingerprint. If one character of the sealed text changes, the fingerprint changes.
export async function fingerprint(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Scores a sealed forecast against the next month's customers.
export function scoreOf(sealed, nextRows) {
  const now = new Map(nextRows.map((r) => [r.id, r]));
  const offered = { n: 0, accepted: 0, kept: 0, other: 0, gone: 0 };
  const alone = { n: 0, gone: 0 };
  let revenue = 0;
  for (const offer of sealed.offers) {
    const row = now.get(offer.customer);
    if (offer.group === "offered") {
      offered.n++;
      if (!row) {
        offered.gone++;
      } else if (row.plan === offer.to) {
        offered.accepted++;
        revenue += row.price - offer.fromPrice;
      } else if (row.plan === offer.from) {
        offered.kept++;
      } else {
        offered.other++;
      }
    } else {
      alone.n++;
      if (!row) alone.gone++;
    }
  }
  return { offered, alone, revenue: Math.round(revenue), forecast: sealed.forecast };
}

function cell(value) {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

export function toCsv(header, lines) {
  return [header, ...lines].map((line) => line.map(cell).join(",")).join("\n") + "\n";
}

export function rowsToCsv(rows) {
  return toCsv(FIELDS, rows.map((r) => [r.id, r.plan, r.price, r.included, r.used]));
}

// ---- The sample company. Every customer in it is invented. ----

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SAMPLE_PLANS = [
  { name: "Starter", price: 19, included: 1000 },
  { name: "Team", price: 49, included: 5000 },
  { name: "Scale", price: 149, included: 25000 },
];

export function sampleCompany() {
  const next = rng(20261211);
  const sizes = [60, 42, 18];
  // For each plan: the share who use too little, then the share up to which the plan fits.
  const mix = [[0.12, 0.78], [0.28, 0.84], [0.34, 0.88]];
  const rows = [];
  let n = 0;
  SAMPLE_PLANS.forEach((plan, k) => {
    for (let i = 0; i < sizes[k]; i++) {
      n++;
      const roll = next();
      let ratio;
      if (roll < mix[k][0]) ratio = 0.02 + next() ** 2 * 0.33;
      else if (roll < mix[k][1]) ratio = 0.42 + next() * 0.56;
      else ratio = 1.05 + next() * 1.3;
      rows.push({
        id: "A-" + String(n).padStart(3, "0"),
        plan: plan.name,
        price: plan.price,
        included: plan.included,
        used: Math.round(plan.included * ratio),
      });
    }
  });
  return rows;
}

// An invented next month for the sample company, so the scoring has something to score.
// The odds below are made up. They are not evidence about real customers.
export function sampleNextMonth(rows, sealed, rules) {
  const offers = new Map(sealed.offers.map((o) => [o.customer, o]));
  const plans = new Map(SAMPLE_PLANS.map((p) => [p.name, p]));
  const out = [];
  for (const row of rows) {
    const next = rng(hash("next month " + row.id));
    const roll = next();
    const drift = 0.9 + next() * 0.2;
    const offer = offers.get(row.id);
    let plan = row.plan;
    if (offer && offer.group === "offered" && offer.kind === "lighter") {
      if (roll < 0.45) plan = offer.to;
      else if (roll < 0.57) continue;
    } else if (offer && offer.group === "offered") {
      if (roll < 0.3) plan = offer.to;
      else if (roll < 0.33) continue;
    } else if (fitOf(row, rules) === "light") {
      if (roll < 0.3) continue;
    } else if (roll < 0.04) {
      continue;
    }
    const sold = plans.get(plan) ?? row;
    out.push({ id: row.id, plan, price: sold.price, included: sold.included, used: Math.round(row.used * drift) });
  }
  return out;
}
