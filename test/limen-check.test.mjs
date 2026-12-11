// The rules behind the Limen free check (site/limen/check/logic.js).
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseCsv,
  guessColumns,
  readRows,
  plansOf,
  fitOf,
  suggest,
  pickLeftAlone,
  forecastOf,
  sealOf,
  fingerprint,
  scoreOf,
  rowsToCsv,
  sampleCompany,
  sampleNextMonth,
} from "../site/limen/check/logic.js";

const rules = { low: 0.4, high: 1, leftAlone: 0.2, accept: 0.35 };

const plans = [
  { name: "Starter", price: 19, included: 1000 },
  { name: "Team", price: 49, included: 5000 },
  { name: "Scale", price: 149, included: 25000 },
];

function customer(id, plan, used) {
  const sold = plans.find((p) => p.name === plan);
  return { id, plan, price: sold.price, included: sold.included, used };
}

test("parseCsv reads quotes, commas inside quotes and both line endings", () => {
  const table = parseCsv('customer,plan\r\n"Acme, Inc.",Team\n"Say ""hi""",Starter\n\n');
  assert.deepEqual(table, [["customer", "plan"], ["Acme, Inc.", "Team"], ['Say "hi"', "Starter"]]);
});

test("parseCsv reads a file split by semicolons", () => {
  assert.deepEqual(parseCsv("a;b;c\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
});

test("guessColumns places differently named headers", () => {
  const map = guessColumns(["Account name", "Subscription tier", "MRR ($)", "Usage limit", "Units used"]);
  assert.deepEqual(map, { customer: 0, plan: 1, price: 2, included: 3, used: 4 });
});

test("guessColumns leaves a field it cannot place at -1", () => {
  const map = guessColumns(["customer", "plan", "price"]);
  assert.equal(map.included, -1);
  assert.equal(map.used, -1);
});

test("readRows skips rows with a missing number and repeated customers", () => {
  const table = parseCsv("customer,plan,price,included,used\nA,Team,$49,\"5,000\",1200\nB,Team,49,5000,\nA,Team,49,5000,900\n");
  const read = readRows(table, guessColumns(table[0]));
  assert.deepEqual(read.rows, [{ id: "A", plan: "Team", price: 49, included: 5000, used: 1200 }]);
  assert.equal(read.skipped, 1);
  assert.equal(read.repeated, 1);
});

test("plansOf lists the plans smallest first", () => {
  const found = plansOf([customer("c", "Scale", 1), customer("a", "Starter", 1), customer("b", "Team", 1)]);
  assert.deepEqual(found.map((p) => p.name), ["Starter", "Team", "Scale"]);
  assert.equal(found[1].price, 49);
});

test("fitOf sorts a customer by how much of the plan they use", () => {
  assert.equal(fitOf(customer("a", "Team", 1000), rules), "light");
  assert.equal(fitOf(customer("b", "Team", 2000), rules), "fits");
  assert.equal(fitOf(customer("c", "Team", 5000), rules), "fits");
  assert.equal(fitOf(customer("d", "Team", 5001), rules), "heavy");
});

test("suggest offers the cheapest plan that still leaves room, and the next plan up", () => {
  const rows = [
    customer("light", "Scale", 600),
    customer("light-tight", "Scale", 900),
    customer("heavy", "Starter", 4000),
    customer("fine", "Team", 3000),
  ];
  const offers = suggest(rows, plans, rules);
  assert.deepEqual(
    offers.map((o) => [o.row.id, o.kind, o.to && o.to.name]),
    [["light", "light", "Starter"], ["light-tight", "light", "Team"], ["heavy", "heavy", "Team"]],
  );
});

test("suggest has no offer below the lowest plan or above the largest", () => {
  const offers = suggest([customer("low", "Starter", 50), customer("high", "Scale", 60000)], plans, rules);
  assert.deepEqual(offers.map((o) => o.to), [null, null]);
});

test("pickLeftAlone holds back the asked share and gives the same answer each time", () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push(customer("L" + i, "Scale", 500));
  for (let i = 0; i < 10; i++) rows.push(customer("H" + i, "Starter", 3000));
  const offers = suggest(rows, plans, rules);
  const left = pickLeftAlone(offers, 0.2);
  assert.equal(left.size, 6);
  assert.deepEqual([...pickLeftAlone(offers, 0.2)], [...left]);
  assert.equal(pickLeftAlone(offers, 0).size, 0);
});

test("forecastOf counts only the customers who get an offer", () => {
  const offers = suggest([customer("a", "Scale", 500), customer("b", "Scale", 500), customer("c", "Starter", 3000)], plans, rules);
  const forecast = forecastOf(offers, new Set(["b"]), 0.5);
  assert.deepEqual(forecast, { offered: 2, accept: 1, revenue: -50 });
});

test("a sealed forecast changes its fingerprint when one figure changes", async () => {
  const offers = suggest([customer("a", "Scale", 500), customer("c", "Starter", 3000)], plans, rules);
  const left = new Set();
  const sealed = sealOf(offers, left, rules, forecastOf(offers, left, rules.accept), "2026-12-11");
  const print = await fingerprint(JSON.stringify(sealed));
  assert.match(print, /^[0-9a-f]{64}$/);
  assert.equal(await fingerprint(JSON.stringify(JSON.parse(JSON.stringify(sealed)))), print);
  sealed.forecast.accept += 1;
  assert.notEqual(await fingerprint(JSON.stringify(sealed)), print);
});

test("scoreOf reads accepted, kept, moved and cancelled off the next month", () => {
  const rows = [
    customer("took", "Scale", 500),
    customer("stayed", "Scale", 500),
    customer("left", "Scale", 500),
    customer("elsewhere", "Scale", 500),
    customer("alone-left", "Scale", 500),
    customer("alone-here", "Scale", 500),
  ];
  const offers = suggest(rows, plans, rules);
  const left = new Set(["alone-left", "alone-here"]);
  const sealed = sealOf(offers, left, rules, forecastOf(offers, left, 0.5), "2026-12-11");
  const next = [customer("took", "Starter", 500), customer("stayed", "Scale", 500), customer("elsewhere", "Team", 500), customer("alone-here", "Scale", 500)];
  const score = scoreOf(sealed, next);
  assert.deepEqual(score.offered, { n: 4, accepted: 1, kept: 1, other: 1, gone: 1 });
  assert.deepEqual(score.alone, { n: 2, gone: 1 });
  assert.equal(score.revenue, 19 - 149);
  assert.deepEqual(score.forecast, { offered: 4, accept: 2, revenue: -260 });
});

test("the sample company survives a trip through CSV and shows every kind of customer", () => {
  const rows = sampleCompany();
  assert.equal(rows.length, 120);
  const table = parseCsv(rowsToCsv(rows));
  assert.deepEqual(readRows(table, guessColumns(table[0])).rows, rows);
  const offers = suggest(rows, plansOf(rows), rules);
  assert.ok(offers.some((o) => o.kind === "light" && o.to));
  assert.ok(offers.some((o) => o.kind === "heavy" && o.to));
  assert.ok(offers.some((o) => o.kind === "light" && !o.to));
  assert.ok(offers.some((o) => o.kind === "heavy" && !o.to));
});

test("the sample's next month is the same every time and can be scored", () => {
  const rows = sampleCompany();
  const offers = suggest(rows, plansOf(rows), rules);
  const left = pickLeftAlone(offers, rules.leftAlone);
  const sealed = sealOf(offers, left, rules, forecastOf(offers, left, rules.accept), "2026-12-11");
  const next = sampleNextMonth(rows, sealed, rules);
  assert.deepEqual(sampleNextMonth(rows, sealed, rules), next);
  const score = scoreOf(sealed, next);
  assert.equal(score.offered.n, sealed.forecast.offered);
  assert.equal(score.offered.accepted + score.offered.kept + score.offered.other + score.offered.gone, score.offered.n);
  assert.ok(score.offered.accepted > 0);
});
