/* Runs Python in the browser with Pyodide (real CPython on WebAssembly).
   Two paths:
     worker  - preferred: a Pyodide instance inside a Web Worker, so a runaway
               program can be killed with worker.terminate().
     main    - fallback when a Worker cannot be created (some file:// setups):
               Pyodide on the page itself, with a line-counter trace that raises
               once the program has run too long.
   Nothing here needs a server, a build step or an API key. */

(function () {
  "use strict";

  var VERSION = "0.29.5";
  var CDN = "https://cdn.jsdelivr.net/pyodide/v" + VERSION + "/full/";
  var DEFAULT_TIMEOUT = 12000;

  var PRELUDE = [
    "import builtins, sys, traceback",
    "class _Reader:",
    "    def __init__(self, lines):",
    "        self.lines = list(lines)",
    "        self.i = 0",
    "    def __call__(self, prompt=''):",
    "        if prompt:",
    "            sys.stdout.write(str(prompt))",
    "            sys.stdout.flush()",
    "        if self.i >= len(self.lines):",
    "            raise EOFError('This program reads input with input(). Type the values it should receive in the Input box, one per line, then run again.')",
    "        v = self.lines[self.i]",
    "        self.i += 1",
    "        sys.stdout.write(v + '\\n')",
    "        sys.stdout.flush()",
    "        return v",
    "builtins.input = _Reader(__stdin__)",
    "import os as _os, json as _json",
    "for _name, _text in _json.loads(__files_json__ or '{}').items():",
    "    if not _os.path.exists(_name):",
    "        _d = _os.path.dirname(_name)",
    "        if _d and not _os.path.isdir(_d):",
    "            _os.makedirs(_d, exist_ok=True)",
    "        with open(_name, 'w', encoding='utf-8') as _fh:",
    "            _fh.write(_text)",
    "if not hasattr(builtins, '__lab_ns__'):",
    "    builtins.__lab_ns__ = {'__name__': '__main__'}",
    "_g = builtins.__lab_ns__",
    "try:",
    "    exec(compile(__src__, __fname__, 'exec'), _g)",
    "except SystemExit:",
    "    pass",
    "except BaseException:",
    "    traceback.print_exc()"
  ].join("\n");

  var TRACE_ON = [
    "import sys as _sys",
    "__budget__ = [1500000]",
    "def __tracer__(frame, event, arg):",
    "    __budget__[0] -= 1",
    "    if __budget__[0] <= 0:",
    "        _sys.settrace(None)",
    "        raise RuntimeError('Stopped: the program ran for too long. Check for a loop that never ends.')",
    "    return __tracer__",
    "_sys.settrace(__tracer__)"
  ].join("\n");
  var TRACE_OFF = "import sys as _s2\n_s2.settrace(None)";
  var STOP_MARK = "Stopped: the program ran for too long";

  var state = {
    mode: null,        // 'worker' | 'main'
    worker: null,
    workerReady: false,
    mainPy: null,
    queue: Promise.resolve()
  };

  /* ------------------------------------------------------------- worker */

  function workerSource() {
    return [
      "var CDN = " + JSON.stringify(CDN) + ";",
      "var PRELUDE = " + JSON.stringify(PRELUDE) + ";",
      "var ready = null;",
      "function get(){ if (!ready) { ready = loadPyodide({indexURL: CDN}); } return ready; }",
      "self.onmessage = function (e) {",
      "  var d = e.data || {};",
      "  if (d.type === 'init') {",
      "    get().then(function(){ self.postMessage({type: 'ready'}); })",
      "         .catch(function(err){ self.postMessage({type: 'fatal', message: String((err && err.message) || err)}); });",
      "    return;",
      "  }",
      "  if (d.type === 'run') {",
      "    get().then(function (py) {",
      "      py.setStdout({batched: function (s) { self.postMessage({type: 'out', data: s + '\\n'}); }});",
      "      py.setStderr({batched: function (s) { self.postMessage({type: 'out', data: s + '\\n'}); }});",
      "      py.globals.set('__src__', d.code);",
      "      py.globals.set('__fname__', d.fname || 'main.py');",
      "      py.globals.set('__stdin__', d.stdin || []);",
      "      py.globals.set('__files_json__', d.filesJson || '{}');",
      "      return py.runPythonAsync(PRELUDE);",
      "    }).then(function () { self.postMessage({type: 'done'}); })",
      "      .catch(function (err) { self.postMessage({type: 'fatal', message: String((err && err.message) || err)}); });",
      "  }",
      "};",
      "importScripts(CDN + 'pyodide.js');"
    ].join("\n");
  }

  function createWorker() {
    var url = URL.createObjectURL(new Blob([workerSource()], { type: "text/javascript" }));
    return new Worker(url);
  }

  function dropWorker() {
    if (state.worker) {
      try { state.worker.terminate(); } catch (e) { /* gone already */ }
    }
    state.worker = null;
    state.workerReady = false;
  }

  function ensureWorker() {
    if (state.workerReady && state.worker) return Promise.resolve(state.worker);
    if (!state.worker) {
      try {
        state.worker = createWorker();
      } catch (e) {
        state.mode = "main";
        return Promise.resolve(null);
      }
    }
    var w = state.worker;
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        finish();
        reject(new Error("timeout"));
      }, 180000);

      function finish() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        w.removeEventListener("message", onMsg);
        w.removeEventListener("error", onErr);
      }
      function onMsg(ev) {
        var d = ev.data || {};
        if (d.type === "ready") {
          finish();
          state.workerReady = true;
          resolve(w);
        } else if (d.type === "fatal") {
          finish();
          reject(new Error(d.message || "Pyodide failed to load"));
        }
      }
      function onErr(ev) {
        finish();
        reject(new Error(ev.message || "Worker could not start"));
      }
      w.addEventListener("message", onMsg);
      w.addEventListener("error", onErr);
      w.postMessage({ type: "init" });
    });
  }

  function runInWorker(w, code, fname, stdin, onOut, timeoutMs, files) {
    return new Promise(function (resolve) {
      var out = [];
      var done = false;
      var started = Date.now();

      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        cleanup();
        dropWorker();
        resolve({
          output: out.join(""),
          ok: false,
          stopped: true,
          ms: Date.now() - started,
          message: "Stopped after " + Math.round(timeoutMs / 1000) + " s: the program ran too long (a loop that never ends?)."
        });
      }, timeoutMs);

      function cleanup() {
        clearTimeout(timer);
        w.removeEventListener("message", onMsg);
        w.removeEventListener("error", onErr);
      }
      function onMsg(ev) {
        var d = ev.data || {};
        if (d.type === "out") {
          out.push(d.data);
          if (onOut) onOut(d.data);
        } else if (d.type === "done") {
          if (done) return;
          done = true;
          cleanup();
          resolve({ output: out.join(""), ok: true, ms: Date.now() - started });
        } else if (d.type === "fatal") {
          if (done) return;
          done = true;
          cleanup();
          dropWorker();
          resolve({
            output: out.join(""),
            ok: false,
            ms: Date.now() - started,
            message: d.message || "Python stopped with an error"
          });
        }
      }
      function onErr(ev) {
        if (done) return;
        done = true;
        cleanup();
        dropWorker();
        resolve({
          output: out.join(""),
          ok: false,
          ms: Date.now() - started,
          message: ev.message || "The Python worker crashed"
        });
      }
      w.addEventListener("message", onMsg);
      w.addEventListener("error", onErr);
      w.postMessage({ type: "run", code: code, fname: fname, stdin: stdin,
                      filesJson: JSON.stringify(files || {}) });
    });
  }

  /* ------------------------------------------------------------- main thread */

  function loadMainThread() {
    if (state.mainPy) return Promise.resolve(state.mainPy);
    if (state.mainPromise) return state.mainPromise;
    state.mainPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = CDN + "pyodide.js";
      s.onload = function () {
        if (typeof loadPyodide !== "function") {
          reject(new Error("Pyodide did not load"));
          return;
        }
        loadPyodide({ indexURL: CDN }).then(function (py) {
          state.mainPy = py;
          resolve(py);
        }, reject);
      };
      s.onerror = function () {
        reject(new Error("Could not download Pyodide. This page needs an internet connection the first time it runs Python."));
      };
      document.head.appendChild(s);
    });
    return state.mainPromise;
  }

  function runMainThread(code, fname, stdin, onOut, timeoutMs, files) {
    return loadMainThread().then(function (py) {
      return new Promise(function (resolve) {
        var out = [];
        var started = Date.now();
        py.setStdout({ batched: function (s) { out.push(s + "\n"); if (onOut) onOut(s + "\n"); } });
        py.setStderr({ batched: function (s) { out.push(s + "\n"); if (onOut) onOut(s + "\n"); } });
        py.globals.set("__src__", code);
        py.globals.set("__fname__", fname);
        py.globals.set("__stdin__", stdin);
        py.globals.set("__files_json__", JSON.stringify(files || {}));
        var src = TRACE_ON + "\n" + PRELUDE + "\n" + TRACE_OFF;
        py.runPythonAsync(src).then(function () {
          var text = out.join("");
          var stopped = text.indexOf(STOP_MARK) >= 0;
          resolve({
            output: text,
            ok: !stopped,
            stopped: stopped,
            ms: Date.now() - started,
            message: stopped ? "Stopped: the program ran too long (a loop that never ends?)." : ""
          });
        }, function (err) {
          var msg = String((err && err.message) || err);
          var stopped = msg.indexOf(STOP_MARK) >= 0;
          resolve({
            output: out.join(""),
            ok: false,
            stopped: stopped,
            ms: Date.now() - started,
            message: stopped ? "Stopped: the program ran too long (a loop that never ends?)." : msg
          });
        });
      });
    });
  }

  /* ------------------------------------------------------------- api */

  function doRun(code, opts) {
    var fname = opts.fname || "main.py";
    var stdin = opts.stdin || [];
    var files = opts.files || {};
    var timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT;
    var onOut = opts.onOut;

    if (state.mode === "main") {
      return runMainThread(code, fname, stdin, onOut, timeoutMs, files);
    }
    return ensureWorker().then(function (w) {
      if (!w) return runMainThread(code, fname, stdin, onOut, timeoutMs, files);
      return runInWorker(w, code, fname, stdin, onOut, timeoutMs, files);
    }, function () {
      state.mode = "main";
      dropWorker();
      return runMainThread(code, fname, stdin, onOut, timeoutMs, files);
    });
  }

  window.PyRunner = {
    version: VERSION,
    run: function (code, opts) {
      opts = opts || {};
      var next = state.queue.then(function () { return doRun(code, opts); });
      state.queue = next.catch(function () {});
      return next;
    },
    ready: function () {
      return !!(state.workerReady || state.mainPy);
    },
    mode: function () {
      return state.mode || (state.worker ? "worker" : "starting");
    }
  };
})();
