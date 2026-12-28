// Invoice maths and numbering. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocateInvoiceNumbers,
  buildInvoicePrefix,
  buildProformaPrefix,
  calcTotals,
  currencySymbol,
  periodFromDate,
  toDateInput,
  toNum,
} from "@/lib/invoice-utils";

const lines = [{ qty: 2, rate: 500 }, { qty: "1", rate: "1000.00" }]; // sub total A = 2,000

test("toNum reads API strings and falls back on rubbish", () => {
  assert.equal(toNum("10.00"), 10);
  assert.equal(toNum(""), 0);
  assert.equal(toNum(null, 5), 5);
  assert.equal(toNum("abc", 1), 1);
  assert.equal(toNum(Number.NaN, 2), 2);
});

test("percentage markup: VAT on the service charge only", () => {
  const t = calcTotals({ lineItems: lines, markupPercent: 10, applyVatOnSubtotal: false });
  assert.equal(t.subTotalA, 2000);
  assert.equal(t.serviceCharge, 200);
  assert.equal(t.subTotalB, 2200);
  assert.equal(t.vat, 15); // 7.5% of 200 (company default rate)
  assert.equal(t.total, 2215);
});

test("a set markup amount wins over the percentage", () => {
  const t = calcTotals({ lineItems: lines, markupPercent: 10, markupAmount: "300" });
  assert.equal(t.serviceCharge, 300);
  assert.equal(t.vat, 22.5);
  assert.equal(t.total, 2322.5);
});

test("no markup: VAT on sub total A only when ticked", () => {
  assert.equal(calcTotals({ lineItems: lines, markupPercent: 0 }).total, 2000);
  const t = calcTotals({ lineItems: lines, markupPercent: 0, applyVatOnSubtotal: true });
  assert.equal(t.vat, 150);
  assert.equal(t.total, 2150);
});

test("a saved invoice keeps its own VAT rate", () => {
  const t = calcTotals({ lineItems: lines, markupPercent: 10, vatRate: "0.05" });
  assert.equal(t.vat, 10);
  assert.equal(calcTotals({ lineItems: lines, markupPercent: 10, vatRate: "" }).vat, 15);
});

test("invoice and pro forma prefixes follow the client's number style", () => {
  assert.equal(buildInvoicePrefix("BORR", "2026-12-26"), "UNLBORRINV2612");
  assert.equal(buildInvoicePrefix("ESSO", "2026-01-05", { invoiceProfile: { numberStyle: "NO_INV" } }), "UNLESSO2601");
  assert.equal(buildProformaPrefix("SNEPCO", "2026-12-01"), "UNLSNEPCOPF2612");
});

test("allocateInvoiceNumbers skips used numbers, including comma lists", () => {
  const used = ["UNLBORRINV261201", "UNLBORRINV261203,UNLBORRINV261204", "UNLOTHERINV261299", null, "UNLBORRINV2612X"];
  assert.deepEqual(allocateInvoiceNumbers("UNLBORRINV2612", used, 2), ["UNLBORRINV261205", "UNLBORRINV261206"]);
  assert.deepEqual(allocateInvoiceNumbers("UNLNEWINV2612", []), ["UNLNEWINV261201"]);
});

test("dates and periods do not shift with the time zone", () => {
  assert.equal(toDateInput("2026-03-14T00:00:00.000Z"), "2026-03-14");
  assert.equal(toDateInput(null, "x"), "x");
  assert.equal(periodFromDate("2026-07-01"), "JULY 2026");
  assert.equal(periodFromDate("bad"), "");
});

test("currency symbols", () => {
  assert.equal(currencySymbol("usd"), "$");
  assert.equal(currencySymbol("NGN"), "₦");
  assert.equal(currencySymbol(undefined), "₦");
});
