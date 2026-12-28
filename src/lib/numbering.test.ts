// Next free numbers come from the API. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNumberTaken, nextNumbers, seqOf } from "@/lib/numbering";
import { stub } from "@/test/api-client.stub";

test("nextNumbers asks the API with the prefix and count", async () => {
  stub.calls = [];
  stub.fetch = () => ({ numbers: ["UNLBORRINV261207", "UNLBORRINV261208"] });
  const got = await nextNumbers("UNLBORRINV2612", 2);
  assert.deepEqual(got, ["UNLBORRINV261207", "UNLBORRINV261208"]);
  assert.equal(stub.calls[0], "/api/invoices/next-number?prefix=UNLBORRINV2612&count=2");
});

test("seqOf gives the part after the prefix", () => {
  assert.equal(seqOf("UNLBORRINV2612", "UNLBORRINV261207"), "07");
  assert.equal(seqOf("UNLBORRINV2612", "SOMETHINGELSE"), "");
});

test("isNumberTaken spots the API's 'already used' refusal", () => {
  assert.equal(isNumberTaken({ message: "Invoice number UNL01 is already used" }), true);
  assert.equal(isNumberTaken({ data: { error: "duplicate key value" } }), true);
  assert.equal(isNumberTaken(new Error("Network down")), false);
  assert.equal(isNumberTaken(null), false);
});
