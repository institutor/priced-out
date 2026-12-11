// The page of the Limen free check. Everything happens in this tab: a chosen file is read here and sent nowhere.
// Text from a visitor's file is only ever placed with textContent, never as HTML.
import {
  FIELDS,
  LABELS,
  parseCsv,
  guessColumns,
  readRows,
  plansOf,
  fitOf,
  suggest,
  hash,
  pickLeftAlone,
  forecastOf,
  sealOf,
  fingerprint,
  scoreOf,
  toCsv,
  rowsToCsv,
  sampleCompany,
  sampleNextMonth,
} from "./logic.js";

const $ = (id) => document.getElementById(id);

const state = {
  source: "", // "sample" or "file"
  name: "",
  table: null,
  map: null,
  rows: [],
  skipped: 0,
  repeated: 0,
  plans: [],
  rules: { low: 0.4, high: 1, leftAlone: 0.2, accept: 0.35 },
  offers: [],
  left: new Set(),
  forecast: null,
  sealed: null,
  print: "",
};

const MAX_FILE = 20 * 1024 * 1024;

// ---- Small helpers ----

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "text") node.textContent = value;
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  node.append(...kids);
  return node;
}

const whole = (n) => Math.round(n).toLocaleString("en-US");
const dollars = (n) => "$" + whole(Math.abs(n));
const change = (n) => (Math.round(n) > 0 ? "+" : Math.round(n) < 0 ? "−" : "") + dollars(n);
const percent = (x) => Math.round(x * 100) + "%";
const customers = (n) => n + (n === 1 ? " customer" : " customers");

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function today() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function say(text) {
  $("msg").textContent = text;
}

function sayScore(text) {
  $("scoreMsg").textContent = text;
}

// ---- 1. Bring the records ----

function useSample() {
  state.source = "sample";
  state.name = "Sample company";
  state.rows = sampleCompany();
  state.skipped = 0;
  state.repeated = 0;
  $("map").hidden = true;
  say("");
  start();
}

async function useFile(file) {
  if (!file) return;
  if (file.size > MAX_FILE) {
    say("That file is larger than 20 MB. This prototype reads smaller files.");
    return;
  }
  const table = parseCsv(await file.text());
  if (table.length < 2) {
    hideResults();
    say("That file has no rows under its first line. The check needs a line of column names, then one row per customer.");
    return;
  }
  state.source = "file";
  state.name = file.name;
  state.table = table;
  state.map = guessColumns(table[0]);
  buildMap();
  applyMap();
}

function buildMap() {
  const grid = $("mapGrid");
  grid.replaceChildren();
  for (const field of FIELDS) {
    const select = el("select", { "data-field": field });
    select.append(el("option", { value: "-1", text: "Choose a column" }));
    state.table[0].forEach((header, i) => {
      select.append(el("option", { value: String(i), text: header || "Column " + (i + 1) }));
    });
    select.value = String(state.map[field]);
    select.addEventListener("change", () => {
      state.map[field] = Number(select.value);
      applyMap();
    });
    grid.append(el("label", {}, el("span", { text: LABELS[field] }), select));
  }
  $("map").hidden = false;
}

function applyMap() {
  const missing = FIELDS.filter((field) => state.map[field] === -1);
  if (missing.length) {
    hideResults();
    say("Choose the column for: " + missing.map((f) => LABELS[f].toLowerCase()).join(", ") + ".");
    return;
  }
  const read = readRows(state.table, state.map);
  if (!read.rows.length) {
    hideResults();
    say("No customer could be read. Price, included and used have to be numbers, and included has to be more than zero.");
    return;
  }
  state.rows = read.rows;
  state.skipped = read.skipped;
  state.repeated = read.repeated;
  say("");
  start();
}

function hideResults() {
  for (const id of ["check", "batch"]) $(id).hidden = true;
}

function start() {
  state.plans = plansOf(state.rows);
  for (const id of ["check", "batch"]) $(id).hidden = false;
  render();
  $("check").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---- 2. The check ----

// Where a customer stands on a plan's strip, as a percentage across it. Using twice the plan or more stands at the far end.
function place(ratio) {
  return (1 + Math.min(ratio, 2) * 49).toFixed(2);
}

function render() {
  unseal();
  state.offers = suggest(state.rows, state.plans, state.rules);
  state.left = pickLeftAlone(state.offers, state.rules.leftAlone);
  state.forecast = forecastOf(state.offers, state.left, state.rules.accept);
  $("lowOut").textContent = percent(state.rules.low);
  $("highOut").textContent = percent(state.rules.high);
  $("leftOut").textContent = percent(state.rules.leftAlone);
  $("acceptOut").textContent = percent(state.rules.accept);
  renderCheck();
  renderBatch();
}

function renderCheck() {
  const { rows, rules, offers } = state;
  const light = offers.filter((o) => o.kind === "light");
  const heavy = offers.filter((o) => o.kind === "heavy");

  let source;
  if (state.source === "sample") {
    source = "Sample company. All " + rows.length + " customers are invented.";
  } else {
    source = state.name + ": " + customers(rows.length) + " read in this tab.";
    if (state.skipped) source += " " + state.skipped + (state.skipped === 1 ? " row was" : " rows were") + " skipped for a missing number.";
    if (state.repeated) source += " " + state.repeated + (state.repeated === 1 ? " repeated customer was" : " repeated customers were") + " skipped.";
  }
  $("source").textContent = source;

  const misfit = light.length + heavy.length;
  $("checkTitle").textContent = misfit
    ? misfit + " of " + rows.length + " are on a plan that doesn’t fit"
    : "Every plan fits the customers on it";
  const paid = light.reduce((sum, o) => sum + o.row.price, 0);
  $("checkSub").textContent = misfit
    ? light.length + (light.length === 1 ? " pays" : " pay") + " for more than they use, " + dollars(paid) + " a month between them. " +
      heavy.length + (heavy.length === 1 ? " has" : " have") + " outgrown their plan."
    : "By these two limits, nobody pays for too much and nobody has outgrown their plan. Move the sliders to look closer.";

  const holder = $("plans");
  holder.replaceChildren();
  for (const plan of state.plans) {
    const mine = rows.filter((r) => r.plan === plan.name);
    const counts = { light: 0, fits: 0, heavy: 0 };
    const strip = el("div", { class: "strip" });
    strip.append(
      el("div", { class: "zone zone-light", style: "width:" + place(rules.low) + "%" }),
      el("div", { class: "zone zone-heavy", style: "left:" + place(rules.high) + "%" }),
      el("div", { class: "limit" }),
    );
    for (const row of mine) {
      const kind = fitOf(row, rules);
      counts[kind]++;
      const y = 14 + (hash(row.id) % 73);
      strip.append(el("i", { class: "dot dot-" + kind, style: "left:" + place(row.used / row.included) + "%;top:" + y + "%" }));
    }
    const summary = counts.light + " pay for too much, " + counts.fits + " fit, " + counts.heavy + " have outgrown it";
    strip.setAttribute("role", "img");
    strip.setAttribute("aria-label", plan.name + ": " + summary + ".");
    holder.append(
      el("div", { class: "plan" },
        el("h3", { text: plan.name }),
        el("p", { class: "plan-meta", text: dollars(plan.price) + " a month, " + whole(plan.included) + " included, " + customers(mine.length) }),
        strip,
        el("div", { class: "axis", "aria-hidden": "true" }, el("span", { text: "Uses nothing" }), el("span", { text: "The plan’s limit" }), el("span", { text: "Twice the plan" })),
        el("p", { class: "plan-count", text: summary.charAt(0).toUpperCase() + summary.slice(1) + "." }),
      ),
    );
  }

  // Customers with no plan to move to. These point at a gap in the plans themselves.
  const gaps = $("gaps");
  gaps.replaceChildren();
  for (const plan of state.plans) {
    const low = light.filter((o) => !o.to && o.row.plan === plan.name).length;
    const high = heavy.filter((o) => !o.to && o.row.plan === plan.name).length;
    if (low) {
      gaps.append(el("li", { text: customers(low) + " on " + plan.name + (low === 1 ? " uses" : " use") + " too little of it, and no lighter plan you sell would fit. That is a gap in the plans." }));
    }
    if (high) {
      gaps.append(el("li", { text: customers(high) + " on " + plan.name + (high === 1 ? " has" : " have") + " outgrown it, and no larger plan you sell covers what they use." }));
    }
  }
}

// ---- 3. This month's offers ----

function renderBatch() {
  const { offers, left, forecast } = state;
  const withPlan = offers.filter((o) => o.to);
  $("batchBody").hidden = withPlan.length === 0;
  if (!withPlan.length) {
    $("batchSub").textContent = "No customer has a better-fitting plan to move to, so there is nothing to offer this month.";
    return;
  }
  $("batchSub").textContent =
    customers(withPlan.length) + (withPlan.length === 1 ? " has" : " have") + " a plan that fits better. " +
    forecast.offered + (forecast.offered === 1 ? " gets" : " get") + " an offer. " +
    left.size + (left.size === 1 ? " is" : " are") + " left alone, so there is a group to compare against.";

  const body = $("offers");
  body.replaceChildren();
  const sorted = [...withPlan].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "light" ? -1 : 1) || (a.row.id < b.row.id ? -1 : 1));
  for (const o of sorted) {
    const alone = left.has(o.row.id);
    body.append(
      el("tr", {},
        el("td", { text: o.row.id }),
        el("td", { text: percent(o.row.used / o.row.included) + " of plan" }),
        el("td", { text: o.row.plan + ", " + dollars(o.row.price) }),
        el("td", { text: (o.kind === "light" ? "Lighter: " : "Bigger: ") + o.to.name + ", " + dollars(o.to.price) }),
        el("td", { text: change(o.to.price - o.row.price) }),
        el("td", { class: alone ? "alone" : "", text: alone ? "Left alone" : "Gets the offer" }),
      ),
    );
  }

  $("forecast").textContent = forecast.offered
    ? forecast.accept + " of " + forecast.offered + " accept, and monthly bills change by " + change(forecast.revenue) + "."
    : "Nobody gets an offer, because everyone is left alone.";
  $("sealBtn").hidden = forecast.offered === 0;
}

function unseal() {
  state.sealed = null;
  state.print = "";
  $("sealed").hidden = true;
  $("sealBtn").hidden = false;
  $("result").hidden = true;
  $("useNext").hidden = true;
  $("nextLabel").hidden = true;
  $("scoreSub").textContent = "Seal a forecast above first, or load one you sealed earlier. Then bring next month’s file and Limen checks its own forecast against it.";
  sayScore("");
}

async function printOf(text) {
  try {
    return await fingerprint(text);
  } catch {
    // Browsers only offer SHA-256 on a secure page. Opened straight from a folder, a short stand-in is used.
    return "unsigned-" + hash(text).toString(16);
  }
}

async function seal() {
  const sealed = sealOf(state.offers, state.left, state.rules, state.forecast, today());
  state.print = await printOf(JSON.stringify(sealed));
  state.sealed = sealed;
  showSealed("Sealed on " + longDate(sealed.sealedOn) + ". " + sealed.forecast.offered + (sealed.forecast.offered === 1 ? " offer" : " offers") + " approved.");
  $("sealed").scrollIntoView({ behavior: "smooth", block: "center" });
}

function showSealed(line) {
  $("sealedLine").textContent = line;
  $("sealedPrint").textContent = "Fingerprint: " + state.print + ". Change one figure in the forecast and this no longer matches.";
  $("sealed").hidden = false;
  $("sealBtn").hidden = true;
  $("useNext").hidden = state.source !== "sample";
  $("nextLabel").hidden = false;
  $("scoreSub").textContent = "Bring next month’s file. Limen checks the forecast it sealed on " + longDate(state.sealed.sealedOn) + " against the real bills.";
}

function getBatch() {
  const lines = state.sealed.offers.map((o) => [o.customer, o.from, o.fromPrice, o.kind, o.to, o.toPrice, o.group]);
  download("limen-batch-" + state.sealed.sealedOn + ".csv", toCsv(["customer", "plan now", "price now", "offer", "offered plan", "offered price", "group"], lines), "text/csv");
}

function getSeal() {
  const file = { sealed: state.sealed, fingerprint: state.print };
  download("limen-sealed-forecast-" + state.sealed.sealedOn + ".json", JSON.stringify(file, null, 2) + "\n", "application/json");
}

// ---- 4. A month later ----

async function loadSeal(file) {
  if (!file) return;
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    parsed = null;
  }
  const sealed = parsed && parsed.sealed;
  if (!sealed || !Array.isArray(sealed.offers) || !sealed.forecast || typeof sealed.sealedOn !== "string") {
    sayScore("That is not a sealed forecast from this page.");
    return;
  }
  const print = await printOf(JSON.stringify(sealed));
  if (print !== parsed.fingerprint) {
    sayScore("This forecast was changed after it was sealed: its fingerprint no longer matches. It will not be scored.");
    return;
  }
  for (const id of ["check", "batch"]) $(id).hidden = true;
  $("score").hidden = false;
  state.source = "file";
  state.sealed = sealed;
  state.print = print;
  $("result").hidden = true;
  showSealed("Loaded the forecast sealed on " + longDate(sealed.sealedOn) + ". Its fingerprint matches.");
  sayScore("Loaded the forecast sealed on " + longDate(sealed.sealedOn) + ". Its fingerprint matches. Now choose next month’s file.");
}

async function useNextFile(file) {
  if (!file || !state.sealed) return;
  if (file.size > MAX_FILE) {
    sayScore("That file is larger than 20 MB. This prototype reads smaller files.");
    return;
  }
  const table = parseCsv(await file.text());
  const map = table.length ? guessColumns(table[0]) : null;
  if (!map || FIELDS.some((f) => map[f] === -1)) {
    sayScore("Next month’s file needs the same five columns, named: customer, plan, price, included, used.");
    return;
  }
  const read = readRows(table, map);
  showScore(scoreOf(state.sealed, read.rows), file.name + ": " + customers(read.rows.length) + " read in this tab.", false);
}

function useNextSample() {
  const next = sampleNextMonth(state.rows, state.sealed, state.sealed.rules);
  showScore(scoreOf(state.sealed, next), "", true);
}

function showScore(score, note, invented) {
  const { offered, alone, forecast } = score;
  if (!offered.n) {
    sayScore("That forecast holds no offers, so there is nothing to score.");
    return;
  }
  sayScore(note);
  $("saidAccept").textContent = forecast.accept;
  $("didAccept").textContent = offered.accepted;
  $("saidMoney").textContent = change(forecast.revenue);
  $("didMoney").textContent = change(score.revenue);

  const paying = offered.n - offered.gone;
  let stay = "Still paying a month later: " + paying + " of " + offered.n + " who got an offer (" + percent(paying / offered.n) + ")";
  if (alone.n) {
    const calm = alone.n - alone.gone;
    stay += ", and " + calm + " of " + alone.n + " who were left alone (" + percent(calm / alone.n) + ").";
  } else {
    stay += ". Nobody was left alone, so there is no group to compare against.";
  }
  $("stayLine").textContent = stay;
  $("detailLine").textContent =
    "Of the " + offered.n + " offered: " + offered.accepted + " accepted, " + offered.kept + " kept their plan, " +
    offered.other + " moved to a different plan and " + offered.gone + " cancelled.";
  $("cautionLine").textContent =
    "Groups this small can differ by chance, and one month is a first reading." +
    (invented ? " This next month is invented so there is something to score. It is not evidence that offers work." : "");
  $("result").hidden = false;
  $("result").scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---- Wiring ----

function knob(id, key, scale) {
  $(id).addEventListener("input", () => {
    state.rules = { ...state.rules, [key]: Number($(id).value) / scale };
    if (state.rows.length) render();
  });
}

$("useSample").addEventListener("click", useSample);
$("getSample").addEventListener("click", () => download("limen-sample-company.csv", rowsToCsv(sampleCompany()), "text/csv"));
$("file").addEventListener("change", (event) => {
  useFile(event.target.files[0]);
  event.target.value = "";
});
knob("low", "low", 100);
knob("high", "high", 100);
knob("left", "leftAlone", 100);
knob("accept", "accept", 100);
$("sealBtn").addEventListener("click", seal);
$("getBatch").addEventListener("click", getBatch);
$("getSeal").addEventListener("click", getSeal);
$("useNext").addEventListener("click", useNextSample);
$("nextFile").addEventListener("change", (event) => {
  useNextFile(event.target.files[0]);
  event.target.value = "";
});
$("sealFile").addEventListener("change", (event) => {
  loadSeal(event.target.files[0]);
  event.target.value = "";
});
