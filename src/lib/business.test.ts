// Settings fall back to defaults; uploads follow the server's file rule. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_DEFAULTS, clientProfile, companyNow, vatFraction } from "@/lib/business";
import { isAllowedFile, splitAllowed } from "@/lib/allowed-files";

test("a client's saved layout overrides only the values it sets", () => {
  const p = clientProfile({ invoiceProfile: { numberStyle: "NO_INV", rigFieldLabel: null, unknownKey: 1 } });
  assert.equal(p.numberStyle, "NO_INV");
  assert.equal(p.rigFieldLabel, CLIENT_DEFAULTS.rigFieldLabel);
  assert.equal("unknownKey" in p, false);
  assert.deepEqual(clientProfile(null), CLIENT_DEFAULTS);
});

test("VAT: the invoice's own rate, else the company rate", () => {
  assert.equal(vatFraction(companyNow(), 0.05), 0.05);
  assert.equal(vatFraction(companyNow(), null), companyNow().vatRatePercent / 100);
  assert.equal(vatFraction(companyNow(), "not a number"), companyNow().vatRatePercent / 100);
});

test("only PDFs, pictures and Word-type files upload", () => {
  assert.equal(isAllowedFile({ name: "WCC.PDF" }), true);
  assert.equal(isAllowedFile({ name: "virus.exe" }), false);
  assert.equal(isAllowedFile({ name: "noextension" }), false);
  assert.deepEqual(splitAllowed([{ name: "a.png" }, { name: "b.zip" }]), { ok: [{ name: "a.png" }], rejected: ["b.zip"] });
});
