/* =====================================================================
   _page.js — boot the real index.html and the real script tags, headless.
   ---------------------------------------------------------------------
   The point is that nothing here is a stand-in for ui.js. The page's own
   HTML is parsed, the script list is READ OUT OF index.html rather than
   duplicated (a copied list goes stale the first time someone adds a
   file, and then the harness tests a page that no longer exists), and
   every script is evaluated in one shared vm context exactly as a browser
   would evaluate consecutive <script> tags — so a `const` in data.js is
   visible to engine.js, and ui.js's boot code at the bottom really runs.

   That last part matters: ui.js ends with

       $$('.btn.tool')[0].classList.add('active'); goto('menu'); initMFM();

   so merely loading it exercises the boot path. A harness that stripped
   those lines to make loading easier would be testing a file the browser
   never runs.

   fetch() is served from the working tree, which is what serve.py does.
   ===================================================================== */

'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makeDom } = require('./_dom.js');

const ROOT = path.resolve(__dirname, '..');

/** The <script src> list, in order, straight out of index.html. */
function scriptList(html) {
  const out = [];
  const re = /<script\s+src=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/**
 * Boot the page.
 *   opts.skip     script paths to leave out (e.g. ['js/render.js'])
 *   opts.files    a { '/path': contents } map fetch() should answer from,
 *                 falling through to the working tree when absent
 */
function loadPage(opts = {}) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const host = makeDom(html);

  const sandbox = {
    console, Math, JSON, Object, Array, String, Number, Boolean, Error, TypeError,
    RangeError, Date, RegExp, Map, Set, WeakMap, WeakSet, Promise, Symbol, Proxy,
    Reflect, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    Float32Array, Uint8Array, Int32Array, ArrayBuffer, structuredClone,
    document: host.document, window: host.window, localStorage: host.localStorage,
    navigator: { userAgent: 'node', clipboard: { writeText: async () => {} } },
    location: host.window.location,
    devicePixelRatio: 1,
    alert: host.window.alert, confirm: host.window.confirm, prompt: host.window.prompt,
    setTimeout: host.setTimeout, clearTimeout: host.clearTimeout,
    setInterval: host.setInterval, clearInterval: host.clearInterval,
    requestAnimationFrame: host.window.requestAnimationFrame,
    cancelAnimationFrame: host.window.cancelAnimationFrame,
    getComputedStyle: host.window.getComputedStyle,
    matchMedia: host.window.matchMedia,
    performance: { now: () => Date.now() },
    Event: host.Ev, CustomEvent: host.Ev
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  /* fetch, off the working tree. Returns the same shape compendium.js and
     newrecruit.js expect, including a falsy `ok` for a missing file, because
     several call sites branch on that rather than throwing. */
  const extra = opts.files || {};
  sandbox.fetch = async (url) => {
    const clean = String(url).split('?')[0].replace(/^https?:\/\/[^/]+/, '');
    if (Object.prototype.hasOwnProperty.call(extra, clean))
      return respond(extra[clean]);
    const f = path.join(ROOT, clean.replace(/^\//, ''));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory())
      return { ok: false, status: 404, statusText: 'Not Found',
               async json() { throw new Error('404 ' + clean); },
               async text() { return ''; } };
    return respond(fs.readFileSync(f, 'utf8'));
  };
  function respond(body) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return { ok: true, status: 200,
             async json() { return JSON.parse(text); },
             async text() { return text; } };
  }

  const ctx = vm.createContext(sandbox);
  const skip = new Set(opts.skip || []);
  const loaded = [];
  for (const src of scriptList(html)) {
    if (skip.has(src)) continue;
    const file = path.join(ROOT, src);
    if (!fs.existsSync(file)) throw new Error(`index.html references a missing script: ${src}`);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: src });
    loaded.push(src);
  }

  /** Read a global out of the page (ui.js's functions are top-level consts). */
  const get = name => vm.runInContext(name, ctx);
  /** Run a snippet in the page, with top-level await. */
  const run = code => vm.runInContext(`(async () => { ${code} })()`, ctx);

  return { ctx, get, run, host, document: host.document,
           window: host.window, localStorage: host.localStorage,
           notices: host.notices, loaded,
           $: s => host.document.querySelector(s),
           $$: s => host.document.querySelectorAll(s) };
}

module.exports = { loadPage, scriptList };
