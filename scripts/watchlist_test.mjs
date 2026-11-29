import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../web/index.html", import.meta.url), "utf8");
const js = await readFile(new URL("../web/app.js", import.meta.url), "utf8");

function client() {
  const dom = new JSDOM(html, { url: "https://dealradar.test", runScripts: "outside-only" });
  const { window } = dom;
  window.localStorage.setItem("dr_watch", "invalid JSON");
  const calls = [];
  window.fetch = (url, options) => new Promise((resolve, reject) => calls.push({url, options, resolve, reject}));
  window.eval(js + "\nwindow.ui = {toggleWatch, renderWatch, setPostal, money};");
  return {window, calls, close: () => dom.window.close()};
}

test("failed watch mutation preserves a different confirmed mutation", async (t) => {
  const {window, calls, close} = client();
  t.after(close);
  const a = window.ui.toggleWatch("a", "Apples");
  const b = window.ui.toggleWatch("b", "Bread");
  await window.ui.toggleWatch("a", "Apples");
  assert.equal(calls.length, 2);
  calls[1].resolve({ok: true});
  await b;
  calls[0].reject(new Error("Network unavailable"));
  await a;
  assert.deepEqual(JSON.parse(window.localStorage.getItem("dr_watch")), [{item_id: "b", name: "Bread"}]);
  assert.equal(window.ui.money(null), "—");
  assert.match(window.ui.money(0), /0[.,]00/);
});

test("a late watchlist response cannot replace prices for the current postal code", async (t) => {
  const {window, calls, close} = client();
  t.after(close);
  const add = window.ui.toggleWatch("a", "Apples");
  calls[0].resolve({ok: true});
  await add;
  window.ui.setPostal("N9A6K9");
  const first = window.ui.renderWatch();
  window.ui.setPostal("M5V3A8");
  const second = window.ui.renderWatch();
  const response = (store) => ({ok: true, json: async () => ({items: [{
    item_id: "a", best_offer: {product_name: "Apples", store, sale_price: "1.00"},
    summary: {change_percent: null},
  }]})});
  calls[2].resolve(response("Current store"));
  await second;
  calls[1].resolve(response("Stale store"));
  await first;
  const rendered = window.document.querySelector("#watchList").textContent;
  assert.match(rendered, /Current store/);
  assert.match(rendered, /no prior check recorded/);
  assert.doesNotMatch(rendered, /Stale store/);
});
