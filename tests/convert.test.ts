import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alertTriggered,
  convert,
  formatChange,
  formatNumber,
  formatPKR,
  goldPrices,
  percentChange,
  unitRate,
} from "../lib/convert.ts";

const rates = { PKR: 1, USD: 280, EUR: 300, BTC: 14_000_000, DOGE: 14 };

describe("convert", () => {
  it("converts USD to PKR", () => {
    assert.equal(convert(100, "USD", "PKR", rates), 28_000);
  });
  it("converts PKR to USD", () => {
    assert.equal(convert(28_000, "PKR", "USD", rates), 100);
  });
  it("converts cross pairs via PKR (EUR to USD)", () => {
    assert.ok(Math.abs(convert(10, "EUR", "USD", rates)! - 3000 / 280) < 1e-9);
  });
  it("converts crypto to fiat and back", () => {
    assert.equal(convert(0.5, "BTC", "PKR", rates), 7_000_000);
    assert.equal(convert(7_000_000, "PKR", "BTC", rates), 0.5);
  });
  it("same asset returns the amount", () => {
    assert.equal(convert(42, "USD", "USD", rates), 42);
  });
  it("rejects invalid input", () => {
    assert.equal(convert(-5, "USD", "PKR", rates), null);
    assert.equal(convert(NaN, "USD", "PKR", rates), null);
    assert.equal(convert(10, "USD", "XXX", rates), null);
    assert.equal(convert(10, "USD", "PKR", {}), null);
  });
  it("unitRate gives 1 X = Y", () => {
    assert.equal(unitRate("USD", "PKR", rates), 280);
    assert.ok(Math.abs(unitRate("PKR", "USD", rates)! - 1 / 280) < 1e-12);
  });
});

describe("goldPrices", () => {
  it("converts ounce to gram, 10g and tola in PKR", () => {
    const g = goldPrices(3600, 280)!;
    assert.equal(g.pkrPerOunce, 1_008_000);
    // 1,008,000 / 31.1034768 ≈ 32,408.2 per gram
    assert.ok(Math.abs(g.pkrPerGram - 32408.2) < 1);
    assert.ok(Math.abs(g.pkrPer10g - g.pkrPerGram * 10) < 1e-9);
    // tola = 11.6638 g
    assert.ok(Math.abs(g.pkrPerTola - g.pkrPerGram * 11.6638) < 1e-9);
    assert.ok(g.pkrPerTola > g.pkrPer10g);
  });
  it("rejects invalid prices", () => {
    assert.equal(goldPrices(0, 280), null);
    assert.equal(goldPrices(3600, 0), null);
    assert.equal(goldPrices(NaN, 280), null);
  });
});

describe("formatting", () => {
  it("formats large PKR values with commas and 2 decimals", () => {
    assert.equal(formatPKR(13643808), "Rs 13,643,808.00");
    assert.equal(formatNumber(276.94), "276.94");
  });
  it("keeps precision for small crypto values", () => {
    assert.equal(formatNumber(0.00001234), "0.00001234");
    assert.equal(formatNumber(13.49), "13.49");
  });
  it("handles null/NaN", () => {
    assert.equal(formatNumber(null), "—");
    assert.equal(formatPKR(undefined), "—");
    assert.equal(formatNumber(NaN), "—");
  });
  it("formats percent change with sign", () => {
    assert.equal(formatChange(1.234), "+1.23%");
    assert.equal(formatChange(-2.5), "-2.50%");
    assert.equal(formatChange(null), "—");
  });
});

describe("alertTriggered", () => {
  it("above triggers at or past target", () => {
    assert.equal(alertTriggered({ condition: "above", target: 285 }, 284.99), false);
    assert.equal(alertTriggered({ condition: "above", target: 285 }, 285), true);
    assert.equal(alertTriggered({ condition: "above", target: 285 }, 290), true);
  });
  it("below triggers at or past target", () => {
    assert.equal(alertTriggered({ condition: "below", target: 270 }, 270.01), false);
    assert.equal(alertTriggered({ condition: "below", target: 270 }, 270), true);
    assert.equal(alertTriggered({ condition: "below", target: 270 }, 260), true);
  });
  it("missing price never triggers", () => {
    assert.equal(alertTriggered({ condition: "above", target: 1 }, null), false);
    assert.equal(alertTriggered({ condition: "above", target: 1 }, undefined), false);
    assert.equal(alertTriggered({ condition: "above", target: 1 }, NaN), false);
  });
});

describe("percentChange", () => {
  it("computes change", () => {
    assert.equal(percentChange(100, 110), 10);
    assert.equal(percentChange(200, 190), -5);
    assert.equal(percentChange(0, 10), null);
  });
});
