/* =====================================================================
   _dom.js — just enough DOM to run js/ui.js headlessly.
   ---------------------------------------------------------------------
   WHY NOT jsdom. This repo has zero dependencies, no node_modules and no
   build step, and that is a feature the README sells. jsdom would be the
   first dependency and it would be pulled in to exercise a surface that
   is, measured against ui.js, tiny: innerHTML, textContent, value,
   createElement, dataset, classList, appendChild, checked, options,
   addEventListener, querySelector(All), remove and before. Everything
   ui.js touches is implemented here in a few hundred lines, and when it
   is wrong it is wrong in a way you can read.

   THE SELECTOR SURFACE is bounded and was measured rather than guessed:
   `#id`, `.class` (including compound `.btn.tool`), bare tags,
   `[attr]`, and exactly one descendant selector (`#modal-foot .btn.primary`).
   Anything outside that throws rather than silently matching nothing --
   a selector engine that quietly returns [] turns a harness into a
   machine for producing false passes.

   WHAT THIS IS NOT. It is not a renderer and not a layout engine: there
   are no boxes, no styles that affect anything, and no event bubbling
   beyond a direct dispatch. Tests that need those are asking the wrong
   question of the wrong tool.
   ===================================================================== */

'use strict';

/* --------------------------------------------------------------- parsing */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                      'link', 'meta', 'param', 'source', 'track', 'wbr']);
/* Content of these is text, not markup. Without this a `<` inside a script or
   an inline style starts parsing tags and the tree quietly goes wrong. */
const RAW = new Set(['script', 'style']);

function decode(s) {
  return String(s).replace(/&(lt|gt|amp|quot|#39|nbsp|times|rarr|middot|check);/g, (m, e) => ({
    lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'", nbsp: ' ',
    times: '×', rarr: '→', middot: '·', check: '✓'
  }[e]));
}

/** Parse a fragment into child nodes of `parent`. */
function parseInto(parent, html) {
  const src = String(html == null ? '' : html);
  let i = 0, stack = [parent];
  const top = () => stack[stack.length - 1];

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { addText(top(), src.slice(i)); break; }
    if (lt > i) addText(top(), src.slice(i, lt));

    // comment
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith('<!', lt)) {              // doctype
      const end = src.indexOf('>', lt);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    // closing tag
    if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      const name = src.slice(lt + 2, end).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tagName === name) { stack.length = k; break; }
      }
      i = end + 1;
      continue;
    }
    // opening tag
    const end = findTagEnd(src, lt);
    if (end < 0) { addText(top(), src.slice(lt)); break; }
    const raw = src.slice(lt + 1, end);
    const selfClose = raw.endsWith('/');
    const body = selfClose ? raw.slice(0, -1) : raw;
    const m = /^([a-zA-Z][-a-zA-Z0-9]*)/.exec(body);
    if (!m) { addText(top(), src.slice(lt, end + 1)); i = end + 1; continue; }
    const name = m[1].toLowerCase();
    const el = new Element(name);
    for (const [k, v] of parseAttrs(body.slice(m[1].length))) el.setAttribute(k, v);
    top().appendChild(el);
    i = end + 1;

    if (RAW.has(name)) {
      const close = src.toLowerCase().indexOf('</' + name, i);
      const stop = close < 0 ? src.length : close;
      if (stop > i) addText(el, src.slice(i, stop));
      i = close < 0 ? src.length : src.indexOf('>', close) + 1;
      continue;
    }
    if (!selfClose && !VOID.has(name)) stack.push(el);
  }
}

/** The `>` that ends a tag, skipping any inside a quoted attribute value. */
function findTagEnd(src, from) {
  let q = null;
  for (let i = from + 1; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '>') return i;
  }
  return -1;
}

function parseAttrs(s) {
  const out = [];
  const re = /([-a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(s))) {
    const v = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] !== undefined ? m[5] : '';
    out.push([m[1].toLowerCase(), decode(v)]);
  }
  return out;
}

function addText(parent, text) {
  if (!text) return;
  parent.childNodes.push(new TextNode(decode(text), parent));
}

/* ----------------------------------------------------------------- nodes */
class TextNode {
  constructor(text, parent) { this.nodeType = 3; this.data = text; this.parentNode = parent || null; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

let AUTO = 0;

class Element {
  constructor(tagName) {
    this.nodeType = 1;
    this.tagName = String(tagName).toLowerCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.style = {};
    this._listeners = new Map();
    this._uid = ++AUTO;
    /* An <option> carries its own value; a <select> reports the value of the
       selected one. Both are plain fields here and reconciled on read. */
    this._value = undefined;
    this.checked = false;
    this.selected = false;
    this.disabled = false;
    // canvas: ui.js constructs a Renderer over #board on entering a battle
    if (this.tagName === 'canvas') {
      this.width = 800; this.height = 600;
      this.getContext = () => CANVAS_CTX;
      this.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    }
  }

  /* ---- attributes ---- */
  setAttribute(k, v) {
    const key = String(k).toLowerCase();
    this.attributes.set(key, String(v));
    /* Reflect the boolean content attributes onto their properties, which is
       what a browser does and what code reads. Without this an
       `<option ... selected>` built through innerHTML parses fine, looks right
       in the markup, and reports `.selected === false` -- so `select.value`
       answers with the first option and a correctly rendered picker appears
       broken. The harness would then be reporting a bug in ui.js that only
       exists in the harness, which is the worst thing a shim can do. */
    if (key === 'selected') this.selected = true;
    else if (key === 'checked') this.checked = true;
    else if (key === 'disabled') this.disabled = true;
    else if (key === 'value' && this._value === undefined && this.tagName !== 'select')
      this._value = String(v);
  }
  getAttribute(k) { const v = this.attributes.get(String(k).toLowerCase()); return v === undefined ? null : v; }
  removeAttribute(k) { this.attributes.delete(String(k).toLowerCase()); }
  hasAttribute(k) { return this.attributes.has(String(k).toLowerCase()); }

  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }

  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }

  get classList() {
    const el = this;
    const list = () => (el.className || '').split(/\s+/).filter(Boolean);
    return {
      add: (...c) => { const s = new Set(list()); c.forEach(x => s.add(x)); el.className = [...s].join(' '); },
      remove: (...c) => { const s = new Set(list()); c.forEach(x => s.delete(x)); el.className = [...s].join(' '); },
      toggle: (c, on) => { const s = new Set(list());
                           (on === undefined ? !s.has(c) : on) ? s.add(c) : s.delete(c);
                           el.className = [...s].join(' '); },
      contains: c => list().includes(c),
      get length() { return list().length; }
    };
  }

  /** `data-strat` <-> dataset.strat, live over the attribute map. */
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get: (_, k) => el.getAttribute('data-' + String(k).replace(/[A-Z]/g, m => '-' + m.toLowerCase())),
      set: (_, k, v) => { el.setAttribute('data-' + String(k).replace(/[A-Z]/g, m => '-' + m.toLowerCase()), v); return true; },
      has: (_, k) => el.hasAttribute('data-' + String(k).replace(/[A-Z]/g, m => '-' + m.toLowerCase())),
      ownKeys: () => [...el.attributes.keys()].filter(k => k.startsWith('data-')).map(k => k.slice(5)),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true })
    });
  }

  /* ---- tree ---- */
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstChild() { return this.childNodes[0] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }

  appendChild(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i >= 0) this.childNodes.splice(i, 1);
    node.parentNode = null;
    return node;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  /** append/prepend take any number of nodes OR strings, unlike appendChild. */
  append(...nodes) {
    for (const n of nodes) this.appendChild(typeof n === 'string' ? new TextNode(n) : n);
  }
  prepend(...nodes) {
    for (const n of nodes.slice().reverse()) {
      const node = typeof n === 'string' ? new TextNode(n) : n;
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.childNodes.unshift(node);
    }
  }
  replaceChildren(...nodes) { this.childNodes.length = 0; this.append(...nodes); }
  /** el.before(x) — insert x as a sibling immediately before el. */
  before(node) {
    if (!this.parentNode) return;
    if (node.parentNode) node.parentNode.removeChild(node);
    const i = this.parentNode.childNodes.indexOf(this);
    node.parentNode = this.parentNode;
    this.parentNode.childNodes.splice(i, 0, node);
  }
  after(node) {
    if (!this.parentNode) return;
    if (node.parentNode) node.parentNode.removeChild(node);
    const i = this.parentNode.childNodes.indexOf(this);
    node.parentNode = this.parentNode;
    this.parentNode.childNodes.splice(i + 1, 0, node);
  }
  insertAdjacentHTML(pos, html) {
    const frag = new Element('div');
    parseInto(frag, html);
    const kids = frag.childNodes.slice();
    if (pos === 'beforeend') kids.forEach(k => this.appendChild(k));
    else if (pos === 'afterbegin') kids.reverse().forEach(k => {
      k.parentNode = this; this.childNodes.unshift(k);
    });
    else if (pos === 'beforebegin') kids.forEach(k => this.before(k));
    else if (pos === 'afterend') kids.reverse().forEach(k => this.after(k));
    else throw new Error('insertAdjacentHTML: unsupported position ' + pos);
  }

  /* ---- content ---- */
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) {
    this.childNodes.length = 0;
    parseInto(this, html);
  }
  get outerHTML() { return serialize(this); }
  get textContent() {
    return this.childNodes.map(n => n.nodeType === 3 ? n.data : n.textContent).join('');
  }
  set textContent(v) {
    this.childNodes.length = 0;
    if (v !== '' && v != null) addText(this, String(v));
  }

  /* ---- form fields ---- */
  get value() {
    if (this.tagName === 'select') {
      const sel = this.options.find(o => o.selected) || this.options[0];
      return sel ? sel.value : '';
    }
    if (this._value !== undefined) return this._value;
    return this.getAttribute('value') || '';
  }
  set value(v) {
    if (this.tagName === 'select') {
      const want = String(v);
      let hit = false;
      for (const o of this.options) { o.selected = o.value === want; if (o.selected) hit = true; }
      /* A select whose value is set to something it does not offer reports ''
         in a browser. Silently keeping the old value here would hide exactly
         the class of bug this harness exists to find. */
      if (!hit) this.options.forEach(o => { o.selected = false; });
      return;
    }
    this._value = String(v);
  }
  get options() {
    if (this.tagName !== 'select') return [];
    const out = [];
    (function walk(n) { for (const c of n.children) { if (c.tagName === 'option') out.push(c); else walk(c); } })(this);
    return out;
  }
  get selectedIndex() { return this.options.findIndex(o => o.selected); }
  set selectedIndex(i) { this.options.forEach((o, k) => { o.selected = k === i; }); }

  /* ---- events ---- */
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const a = this._listeners.get(type) || [];
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  }
  dispatchEvent(ev) {
    ev.target = ev.target || this;
    ev.currentTarget = this;
    const inline = this['on' + ev.type];
    if (typeof inline === 'function') inline.call(this, ev);
    for (const fn of (this._listeners.get(ev.type) || []).slice()) fn.call(this, ev);
    return true;
  }
  click() { this.dispatchEvent(new Ev('click')); }
  focus() {} blur() {} scrollIntoView() {}

  /* ---- queries ---- */
  querySelector(sel) { return firstMatch(this, sel); }
  querySelectorAll(sel) { return allMatches(this, sel); }
  closest(sel) {
    for (let n = this; n; n = n.parentElement) if (matchesCompound(n, sel)) return n;
    return null;
  }
  matches(sel) { return matchesCompound(this, sel); }
}

class Ev {
  constructor(type, init) { this.type = type; Object.assign(this, init || {});
                            this.defaultPrevented = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() {}
}

function serialize(n) {
  if (n.nodeType === 3) return n.data;
  const attrs = [...n.attributes.entries()].map(([k, v]) => ` ${k}="${v}"`).join('');
  if (VOID.has(n.tagName)) return `<${n.tagName}${attrs}>`;
  return `<${n.tagName}${attrs}>${n.childNodes.map(serialize).join('')}</${n.tagName}>`;
}

/* -------------------------------------------------------------- selectors
   Supported, because that is all ui.js uses (measured, not assumed):
       #id            .cls        .a.b        tag        [attr]
       tag.cls        #id .desc   a, b
   Anything else throws. A selector engine that returns [] for syntax it does
   not understand produces tests that pass for the wrong reason. */
function matchesCompound(el, sel) {
  if (el.nodeType !== 1) return false;
  const parts = sel.match(/^[a-zA-Z][-a-zA-Z0-9]*|#[-\w]+|\.[-\w]+|\[[-\w]+(?:=["']?[^\]"']*["']?)?\]/g);
  if (!parts || parts.join('') !== sel)
    throw new Error(`_dom.js: unsupported selector "${sel}" — extend the matcher rather than guessing`);
  for (const p of parts) {
    if (p[0] === '#') { if (el.id !== p.slice(1)) return false; }
    else if (p[0] === '.') { if (!el.classList.contains(p.slice(1))) return false; }
    else if (p[0] === '[') {
      const m = /^\[([-\w]+)(?:=["']?([^\]"']*)["']?)?\]$/.exec(p);
      if (!el.hasAttribute(m[1])) return false;
      if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
    } else if (el.tagName !== p.toLowerCase()) return false;
  }
  return true;
}

function descend(root) {
  const out = [];
  (function walk(n) { for (const c of n.children) { out.push(c); walk(c); } })(root);
  return out;
}

function allMatches(root, sel) {
  const out = [];
  for (const group of String(sel).split(',')) {
    const steps = group.trim().split(/\s+/).filter(Boolean);
    if (!steps.length) continue;
    let scope = [root];
    for (const step of steps) scope = scope.flatMap(s => descend(s).filter(e => matchesCompound(e, step)));
    for (const e of scope) if (!out.includes(e)) out.push(e);
  }
  return out;
}
const firstMatch = (root, sel) => allMatches(root, sel)[0] || null;

/* ---------------------------------------------------------------- canvas */
/* Every 2D context call is a no-op that returns something harmless. render.js
   is loaded because index.html loads it and ui.js constructs a Renderer, but
   nothing here asserts on pixels. */
const CANVAS_CTX = new Proxy({}, {
  get: (_, k) => {
    if (k === 'canvas') return { width: 800, height: 600 };
    if (k === 'measureText') return () => ({ width: 10 });
    if (k === 'createLinearGradient' || k === 'createRadialGradient')
      return () => ({ addColorStop() {} });
    if (k === 'getImageData') return () => ({ data: new Uint8Array(4) });
    return () => {};
  },
  set: () => true
});

/* ------------------------------------------------------------- the host */
function makeDom(html) {
  const documentElement = new Element('html');
  parseInto(documentElement, html);

  const body = firstMatch(documentElement, 'body') || documentElement;
  const document = {
    documentElement, body,
    createElement: t => new Element(t),
    createTextNode: t => new TextNode(String(t)),
    querySelector: s => firstMatch(documentElement, s),
    querySelectorAll: s => allMatches(documentElement, s),
    getElementById: id => firstMatch(documentElement, '#' + id),
    addEventListener() {}, removeEventListener() {},
    execCommand: () => true,
    createRange: () => ({ selectNodeContents() {}, }),
    getSelection: () => ({ removeAllRanges() {}, addRange() {} })
  };

  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: k => store.delete(String(k)),
    clear: () => store.clear(),
    get length() { return store.size; },
    key: i => [...store.keys()][i] ?? null
  };

  /* Timers run INLINE. ui.js uses setTimeout only to clear a notice after four
     seconds; deferring it in a test just leaks a pending timer and keeps node
     alive. `notices` collects what would have been shown, which is the part a
     test actually wants to assert on. */
  const notices = [];
  const window = {
    document, localStorage, devicePixelRatio: 1,
    location: { protocol: 'http:', href: 'http://127.0.0.1:8731/', search: '' },
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: fn => { return 0; },
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addListener() {}, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    alert: m => notices.push(String(m)),
    confirm: () => true,
    prompt: () => null,
    scrollTo() {}
  };
  window.window = window;

  return { window, document, localStorage, notices, Element, Ev,
           setTimeout: fn => { return 0; },          // never fires: see above
           clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
}

module.exports = { makeDom, Element, TextNode, Ev, parseInto, allMatches, firstMatch };
