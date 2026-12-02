'use strict';
// Runs INSIDE a container with no network and a read-only copy of the package.
// Usage: node harness.cjs list <dir>
//        node harness.cjs run  <dir> <inputs.json>
// Every exported function runs in its own worker thread with a timeout, so a hang, a crash or
// process.exit() in package code cannot take the harness down. Syntax stays old enough for Node 16.

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var wt = require('worker_threads');

var MARK = '@@NECRO@@';
var LIST_TIMEOUT_MS = 15000;
var MAX_EXPORTS = 200;

function errName(e) {
  if (e && typeof e === 'object' && typeof e.name === 'string') return e.name;
  return 'value:' + enc(e, 0, []);
}
function errMsg(e) {
  try {
    var m = e && typeof e === 'object' ? e.message : undefined;
    return typeof m === 'string' ? m.slice(0, 200) : undefined;
  } catch (x) {
    return undefined;
  }
}

// Results travel over a pipe and are compared as text. A very long text keeps its start, its length and a hash, so two
// equal results are still equal and two different ones still differ, while the output stays small.
var MAX_RESULT_CHARS = 400;
function shorten(text) {
  if (typeof text !== 'string' || text.length <= MAX_RESULT_CHARS) return text;
  var h = crypto.createHash('sha1').update(text).digest('hex');
  return text.slice(0, 200) + '...#len=' + text.length + '#sha1=' + h;
}
function encString(s) {
  if (s.length <= 500) return JSON.stringify(s);
  var h = crypto.createHash('sha1').update(s).digest('hex');
  return JSON.stringify(s.slice(0, 500)) + '#len=' + s.length + '#sha1=' + h;
}

// Canonical text for any value. Two values that behave the same give the same text.
function enc(v, depth, seen) {
  var t = typeof v;
  if (v === null) return 'null';
  if (t === 'undefined') return 'undefined';
  if (t === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (t === 'boolean') return String(v);
  if (t === 'bigint') return String(v) + 'n';
  if (t === 'symbol') return 'Symbol(' + String(v.description || '') + ')';
  if (t === 'function') return '[Function]';
  if (t === 'string') return encString(v);
  if (depth > 6) return '[Deep]';
  if (seen.indexOf(v) !== -1) return '[Circular]';
  var next = seen.concat([v]);
  var d = depth + 1;
  try {
    if (Array.isArray(v)) {
      var items = v.slice(0, 200).map(function (x) { return enc(x, d, next); });
      return '[' + items.join(',') + (v.length > 200 ? ',...(' + v.length + ')' : '') + ']';
    }
    if (v instanceof Date) return 'Date(' + (isNaN(v.getTime()) ? 'invalid' : v.toISOString()) + ')';
    if (v instanceof RegExp) return String(v);
    if (v instanceof Error) return 'Error:' + v.name;
    if (v instanceof Map) {
      var m = [];
      v.forEach(function (val, key) { if (m.length < 200) m.push(enc(key, d, next) + '=>' + enc(val, d, next)); });
      return 'Map{' + m.join(',') + '}';
    }
    if (v instanceof Set) {
      var st = [];
      v.forEach(function (val) { if (st.length < 200) st.push(enc(val, d, next)); });
      return 'Set{' + st.join(',') + '}';
    }
    if (ArrayBuffer.isView(v)) {
      return v.constructor.name + '(' + Array.prototype.slice.call(v, 0, 200).join(',') + ')';
    }
    var proto = Object.getPrototypeOf(v);
    var cname = proto && proto.constructor && proto.constructor.name;
    var prefix = cname && cname !== 'Object' ? cname : '';
    var keys = Object.keys(v).sort().slice(0, 200);
    var parts = keys.map(function (k) {
      var val;
      try { val = enc(v[k], d, next); } catch (e) { val = '[Throws]'; }
      return JSON.stringify(k) + ':' + val;
    });
    return prefix + '{' + parts.join(',') + '}';
  } catch (e) {
    return '[Unreadable]';
  }
}

// Inputs arrive as JSON. {"$":"undef"} style tags carry values JSON cannot hold.
function decode(t) {
  if (t === null || typeof t !== 'object') return t;
  if (Array.isArray(t)) return t.map(decode);
  var keys = Object.keys(t);
  if (keys.length === 1 && keys[0] === '$') {
    switch (t.$) {
      case 'undef': return undefined;
      case 'nan': return NaN;
      case '-0': return -0;
      case 'inf': return Infinity;
      case '-inf': return -Infinity;
    }
  }
  var out = {};
  keys.forEach(function (k) { out[k] = decode(t[k]); });
  return out;
}

function pickCondition(v) {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    for (var i = 0; i < v.length; i++) { var r = pickCondition(v[i]); if (r) return r; }
    return null;
  }
  if (v && typeof v === 'object') {
    var order = ['require', 'node', 'default', 'import'];
    for (var j = 0; j < order.length; j++) {
      if (v[order[j]] !== undefined) { var r2 = pickCondition(v[order[j]]); if (r2) return r2; }
    }
  }
  return null;
}

function resolveEntry(dir) {
  var pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch (e) { /* no package.json */ }
  var target = null;
  if (typeof pkg.main === 'string') {
    target = pkg.main;
  } else if (pkg.exports) {
    var ex = pkg.exports;
    var root = ex && typeof ex === 'object' && !Array.isArray(ex) && ex['.'] !== undefined ? ex['.'] : ex;
    target = pickCondition(root);
  }
  return path.resolve(dir, target || 'index.js');
}

function describe(name, v) {
  var t = typeof v;
  if (t === 'function') {
    var src = '';
    try { src = Function.prototype.toString.call(v); } catch (e) { /* ignore */ }
    var arity = typeof v.length === 'number' ? v.length : 0;
    return { name: name, kind: /^class[\s{]/.test(src) ? 'class' : 'function', arity: arity };
  }
  if (v !== null && t === 'object') return { name: name, kind: 'object', arity: 0 };
  return { name: name, kind: 'value', arity: 0 };
}

function listExports(mod) {
  var out = [];
  var t = typeof mod;
  if (t === 'function') out.push(describe('(module)', mod));
  if (mod !== null && (t === 'object' || t === 'function')) {
    var keys = Object.keys(mod).slice(0, MAX_EXPORTS);
    for (var i = 0; i < keys.length; i++) {
      var v;
      try { v = mod[keys[i]]; } catch (e) { continue; }
      out.push(describe(keys[i], v));
    }
  } else if (t !== 'function') {
    out.push(describe('(module)', mod));
  }
  return out;
}

async function callOnce(fn, self, tagged) {
  var args = tagged.map(decode);
  try {
    var r = fn.apply(self, args);
    if (r && typeof r.then === 'function') {
      try { return { e: shorten('P:' + enc(await r, 0, [])) }; }
      catch (err) { return { e: 'PTHROW:' + errName(err), msg: errMsg(err) }; }
    }
    return { e: shorten(enc(r, 0, [])) };
  } catch (err) {
    return { e: 'THROW:' + errName(err), msg: errMsg(err) };
  }
}

async function workerMain() {
  var d = wt.workerData;
  var post = function (m) { wt.parentPort.postMessage(m); };
  try {
    var mod = require(resolveEntry(d.dir));
    if (d.task === 'list') {
      post({ ok: true, exports: listExports(mod) });
      return;
    }
    var fn;
    var self;
    if (d.name === '(module)') { fn = mod; self = undefined; } else { fn = mod[d.name]; self = mod; }
    if (typeof fn !== 'function') { post({ ok: false, failed: 'not-a-function' }); return; }
    var calls = [];
    var nondeterministic = false;
    for (var i = 0; i < d.inputs.length && !nondeterministic; i++) {
      var a = await callOnce(fn, self, d.inputs[i]);
      var b = await callOnce(fn, self, d.inputs[i]);
      if (a.e !== b.e || a.msg !== b.msg) nondeterministic = true;
      calls.push(a);
    }
    post({ ok: true, calls: nondeterministic ? [] : calls, nondeterministic: nondeterministic });
  } catch (err) {
    post({ ok: false, failed: 'load-error', error: errName(err), msg: errMsg(err) });
  }
}

function runWorker(data, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false;
    var timer;
    var w = new wt.Worker(__filename, {
      workerData: data,
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
    });
    w.stdout.on('data', function () {});
    w.stderr.on('data', function () {});
    function finish(r) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      w.terminate().catch(function () {});
      resolve(r);
    }
    timer = setTimeout(function () { finish({ ok: false, failed: 'timeout' }); }, timeoutMs);
    w.on('message', finish);
    w.on('error', function (e) { finish({ ok: false, failed: 'crashed', msg: errMsg(e) }); });
    // A message can arrive just before exit, so give it a tick to win.
    w.on('exit', function () { setImmediate(function () { finish({ ok: false, failed: 'worker-exited' }); }); });
  });
}

async function main() {
  var mode = process.argv[2];
  var dir = path.resolve(process.argv[3] || '.');
  var out;
  if (mode === 'list') {
    var r = await runWorker({ task: 'list', dir: dir }, LIST_TIMEOUT_MS);
    out = r.ok
      ? { loaded: true, exports: r.exports }
      : { loaded: false, error: r.failed + (r.error ? ' ' + r.error : '') + (r.msg ? ': ' + r.msg : '') };
  } else if (mode === 'run') {
    var spec = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
    var results = {};
    var names = Object.keys(spec.fns);
    for (var i = 0; i < names.length; i++) {
      var res = await runWorker({ task: 'fn', dir: dir, name: names[i], inputs: spec.fns[names[i]] }, spec.timeoutMs || 5000);
      results[names[i]] = res.ok
        ? { calls: res.calls, nondeterministic: res.nondeterministic }
        : { failed: res.failed + (res.error ? ' ' + res.error : '') };
    }
    out = { results: results };
  } else {
    out = { error: 'unknown mode' };
  }
  // On a pipe, stdout.write is asynchronous. Exiting before it has finished would cut a long result at 64 KB.
  process.stdout.write(MARK + JSON.stringify(out) + '\n', function () { process.exit(0); });
}

if (wt.isMainThread) {
  main().catch(function (e) {
    process.stdout.write(MARK + JSON.stringify({ error: String(e && e.message) }) + '\n', function () { process.exit(1); });
  });
} else {
  workerMain();
}
