/* COMP 213 Lab Manual — interaction
   Sidebar drawer, Arabic toggle, collapsible sections and steps, code panels,
   Run/Copy/Edit, output tabs, figure lightbox, reading progress. */

(function () {
  "use strict";

  var root = document.documentElement;
  var LS = {
    get: function (k, d) {
      try {
        var v = window.localStorage.getItem(k);
        return v === null ? d : v;
      } catch (e) { return d; }
    },
    set: function (k, v) {
      try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ }
    }
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function secs(ms) {
    if (!ms || ms < 0) return "";
    return ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(1) + " s";
  }

  /* ------------------------------------------------------------ arabic */

  var langBtn = document.getElementById("langBtn");
  var arOn = LS.get("c213.ar", "on") !== "off";

  function applyAr(on) {
    root.setAttribute("data-ar", on ? "on" : "off");
    if (langBtn) langBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  applyAr(arOn);

  if (langBtn) {
    langBtn.addEventListener("click", function () {
      arOn = !arOn;
      applyAr(arOn);
      LS.set("c213.ar", arOn ? "on" : "off");
    });
  }

  /* ------------------------------------------------------------ drawer */

  var menuBtn = document.getElementById("menuBtn");
  var scrim = document.getElementById("scrim");
  var sidebar = document.getElementById("sidebar");

  function setNav(open) {
    document.body.classList.toggle("nav-open", open);
    if (menuBtn) menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    if (scrim) scrim.hidden = !open;
  }

  if (menuBtn) {
    menuBtn.addEventListener("click", function () {
      setNav(!document.body.classList.contains("nav-open"));
    });
  }
  if (scrim) scrim.addEventListener("click", function () { setNav(false); });
  if (sidebar) {
    sidebar.addEventListener("click", function (e) {
      if (e.target.closest("a")) setNav(false);
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      setNav(false);
      closeLightbox();
    }
  });

  /* ------------------------------------------------------------ steps */

  Array.prototype.forEach.call(document.querySelectorAll("[data-steps]"), function (wrap) {
    var steps = Array.prototype.slice.call(wrap.querySelectorAll("details.step-d"));
    var count = wrap.querySelector("[data-count]");
    var next = wrap.querySelector('[data-act="next-step"]');
    var all = wrap.querySelector('[data-act="all-steps"]');

    function refresh() {
      var open = steps.filter(function (d) { return d.open; }).length;
      if (count) count.textContent = open + " / " + steps.length;
      if (next) next.disabled = steps.length > 0 && open === steps.length;
      if (all) {
        var anyClosed = open < steps.length;
        var en = all.querySelector(".en");
        var ar = all.querySelector(".ar");
        if (en) en.textContent = anyClosed ? "Show all" : "Hide all";
        if (ar) ar.textContent = anyClosed ? "أظهر الكل" : "أخفِ الكل";
      }
    }

    wrap.addEventListener("toggle", refresh, true);

    if (next) {
      next.addEventListener("click", function () {
        var closed = steps.filter(function (d) { return !d.open; });
        if (!closed.length) {
          steps.forEach(function (d) { d.open = false; });
          refresh();
          return;
        }
        closed[0].open = true;
        closed[0].scrollIntoView({ block: "nearest", behavior: "smooth" });
        refresh();
      });
    }
    if (all) {
      all.addEventListener("click", function () {
        var anyClosed = steps.some(function (d) { return !d.open; });
        steps.forEach(function (d) { d.open = anyClosed; });
        refresh();
      });
    }
    refresh();
  });

  /* ------------------------------------------------------------ code */

  var starterFiles = (function () {
    var el = document.getElementById("starter-files");
    if (!el) return {};
    try { return JSON.parse(el.textContent || "{}"); } catch (e) { return {}; }
  })();

  function codeOf(cb) {
    var ed = cb.querySelector(".cb-edit");
    if (ed && !ed.hidden) return ed.value;
    var code = cb.querySelector(".cb-code code");
    return code ? code.textContent : "";
  }

  function readStdin(cb) {
    var box = cb.querySelector(".cb-stdin textarea");
    if (!box || !box.value) return [];
    var lines = box.value.split("\n");
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines;
  }

  function say(el, en, ar, kind) {
    if (!el) return;
    el.className = "cb-status" + (kind ? " is-" + kind : "");
    el.hidden = false;
    el.innerHTML = '<span class="dot"></span><span class="en">' + escapeHtml(en) + "</span>" +
      (ar ? '<span class="ar" lang="ar" dir="rtl">' + escapeHtml(ar) + "</span>" : "");
  }

  function setBadge(badge, kind, detail) {
    if (!badge) return;
    var map = {
      manual: ["printed in the manual", "مطبوع في الدليل", "manual"],
      running: ["your run · running", "تشغيلك · جارٍ", "yours"],
      yours: ["your run", "تشغيلك", "yours"],
      error: ["your run · error", "تشغيلك · خطأ", "err"],
      stopped: ["your run · stopped", "تشغيلك · أُوقف", "err"]
    };
    var m = map[kind] || map.yours;
    var tail = detail && kind !== "manual" && kind !== "running" ? " · " + detail : "";
    badge.className = "out-badge " + m[2];
    badge.innerHTML = '<span class="en">' + escapeHtml(m[0] + tail) + "</span>" +
      '<span class="ar" lang="ar" dir="rtl">' + escapeHtml(m[1] + tail) + "</span>";
  }

  function ensureRunPanel(cb) {
    var out = cb.querySelector("[data-out]");
    if (out) {
      var pre = out.querySelector('[data-panel="run"]');
      var runTab = out.querySelector('[data-tab="run"]');
      if (runTab) runTab.disabled = false;
      return { out: out, pre: pre, badge: out.querySelector("[data-badge]"), runTab: runTab };
    }
    var div = document.createElement("div");
    div.className = "out";
    div.setAttribute("data-out", "");
    div.innerHTML =
      '<div class="out-head"><div class="tabs" role="tablist">' +
      '<button class="tab is-on" data-tab="run" role="tab" aria-selected="true">' +
      '<span class="en">Your run</span><span class="ar" lang="ar" dir="rtl">تشغيلك</span></button>' +
      '</div><span class="out-badge" data-badge></span></div>' +
      '<pre class="out-body run" data-panel="run"></pre>';
    cb.appendChild(div);
    return {
      out: div,
      pre: div.querySelector('[data-panel="run"]'),
      badge: div.querySelector("[data-badge]"),
      runTab: div.querySelector('[data-tab="run"]')
    };
  }

  function badgeFor(out) {
    if (!out) return;
    var st = out.getAttribute("data-state") || "manual";
    setBadge(out.querySelector("[data-badge]"), st, out.getAttribute("data-took") || "");
  }

  function switchTab(out, name) {
    if (!out) return;
    Array.prototype.forEach.call(out.querySelectorAll(".tab"), function (t) {
      var on = t.getAttribute("data-tab") === name;
      t.classList.toggle("is-on", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    Array.prototype.forEach.call(out.querySelectorAll("[data-panel]"), function (p) {
      p.hidden = p.getAttribute("data-panel") !== name;
    });
    badgeFor(out);
  }

  var TB_ERR = /^[A-Za-z_][\w.]*(Error|Exception|Warning|Interrupt|Exit)\b/;

  function formatOutput(text) {
    var raw = String(text).replace(/\s+$/, "");
    var traceback = /Traceback \(most recent call last\):/.test(raw);
    var lines = raw.split("\n");
    return lines.map(function (line) {
      var safe = escapeHtml(line);
      if (!traceback) return safe;      /* a caught error printed by the program is just text */
      if (/^\s*File ".*", line \d+/.test(line)) return '<span class="tb-file">' + safe + "</span>";
      if (TB_ERR.test(line.trim())) return '<span class="tb-err">' + safe + "</span>";
      if (/^(Traceback \(most recent call last\):)/.test(line.trim())) return '<span class="dim">' + safe + "</span>";
      return safe;
    }).join("\n");
  }

  function doRun(cb, btn) {
    var code = codeOf(cb);
    var fname = cb.getAttribute("data-fname") || "main.py";
    var status = cb.querySelector(".cb-status");
    var panel = ensureRunPanel(cb);
    var first = !(window.PyRunner && window.PyRunner.ready());

    btn.disabled = true;
    panel.pre.textContent = "";
    panel.pre.hidden = false;
    panel.pre.classList.remove("is-err");
    if (panel.out) {
      panel.out.setAttribute("data-state", "running");
      switchTab(panel.out, "run");
    }
    say(status,
      first ? "Starting Python. The first run downloads about 10 MB, then it is instant." : "Running…",
      first ? "جارٍ تشغيل بايثون. التشغيل الأول ينزّل نحو 10 ميغابايت، وبعده يصبح فوريًا." : "جارٍ التشغيل…",
      "busy");

    if (!window.PyRunner) {
      say(status, "The Python runner did not load.", "لم يُحمَّل مشغّل بايثون.", "err");
      btn.disabled = false;
      return;
    }

    window.PyRunner.run(code, {
      fname: fname,
      stdin: readStdin(cb),
      files: starterFiles,
      onOut: function (chunk) {
        panel.pre.textContent += chunk;
        panel.pre.scrollTop = panel.pre.scrollHeight;
      }
    }).then(function (res) {
      var text = res.output || "";
      if (res.message) text = (text ? text.replace(/\s*$/, "\n") : "") + res.message;
      if (!text) text = "(no output)";
      var failed = !res.ok || /Traceback \(most recent call last\):/.test(text);
      panel.pre.innerHTML = formatOutput(text);
      panel.pre.classList.toggle("is-err", failed);
      showHint(panel, cb, text);
      var took = secs(res.ms);
      var outState = res.stopped ? "stopped" : (failed ? "error" : "yours");
      if (panel.out) {
        panel.out.setAttribute("data-state", outState);
        panel.out.setAttribute("data-took", took);
        badgeFor(panel.out);
      }
      if (res.stopped) {
        say(status, "Stopped: the program ran too long, probably a loop that never ends.",
          "أُوقف: استغرق البرنامج وقتًا طويلًا، والمرجّح حلقة لا تنتهي.", "err");
      } else if (!failed) {
        if (status) status.hidden = true;
        setBadge(panel.badge, "yours", took);
      } else {
        say(status, "Your run stopped with an error. Read the last line of the traceback first.",
          "توقف تشغيلك بخطأ. اقرأ السطر الأخير من التتبّع أولًا.", "err");
      }
    }, function (err) {
      var msg = String((err && err.message) || err);
      panel.pre.innerHTML = formatOutput(msg);
      panel.pre.classList.add("is-err");
      say(status, "Could not run Python: " + msg, "لم يتم تشغيل بايثون: " + msg, "err");
      if (panel.out) {
        panel.out.setAttribute("data-state", "error");
        badgeFor(panel.out);
      }
    }).then(function () {
      btn.disabled = false;
    });
  }

  function balanced(text) {
    var pairs = { "[": "]", "{": "}", "(": ")" };
    var stack = [];
    var quote = null;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quote) {
        if (ch === "\\") { i++; continue; }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (pairs[ch]) stack.push(pairs[ch]);
      else if (ch === "]" || ch === "}" || ch === ")") {
        if (stack.pop() !== ch) return false;
      }
    }
    return stack.length === 0 && !quote;
  }

  /* Take the value of an assignment out of a sentence: stop after the closing
     bracket of a literal, or at the first full stop outside one. Arabic text
     runs straight on after the value, so whitespace is not a reliable stop. */
  function cutValue(text) {
    var pairs = { "[": "]", "{": "}", "(": ")" };
    var ch0 = text[0];
    if (pairs[ch0]) {
      var close = pairs[ch0];
      var depth = 0;
      var quote = null;
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (quote) {
          if (ch === "\\") { i++; continue; }
          if (ch === quote) quote = null;
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === ch0) depth++;
        else if (ch === close) {
          depth--;
          if (depth === 0) return text.slice(0, i + 1);
        }
      }
      return "";
    }
    if (ch0 === '"' || ch0 === "'") {
      for (var j = 1; j < text.length; j++) {
        if (text[j] === "\\") { j++; continue; }
        if (text[j] === ch0) return text.slice(0, j + 1);
      }
      return "";
    }
    var m = /^[^.;\n]+/.exec(text);
    return m ? m[0].trim() : "";
  }

  /* The manual asks the student to write some lines themselves; when a panel
     needs one of those names, offer the line from the step text. */
  function starterLine(cb, name) {
    var sec = cb.closest(".sec");
    if (!sec || !name) return "";
    var clone = sec.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll(".cb, .out"), function (n) { n.remove(); });
    var txt = (clone.textContent || "").replace(/\s+/g, " ");
    var safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var re = new RegExp("(?:^|[^\\w.])" + safe + "\\s*=\\s*([\\s\\S]{1,220})");
    var m = re.exec(txt);
    if (!m) return "";
    var value = cutValue(m[1]);
    if (!value || value.length > 180 || !balanced(value)) return "";
    return name + " = " + value;
  }

  function showHint(panel, cb, text) {
    if (!panel || !panel.out) return;
    var old = panel.out.querySelector(".out-hint");
    if (old) old.remove();
    var m = /NameError: name '([^']+)' is not defined/.exec(text || "");
    if (!m) return;
    var name = m[1];
    var line = starterLine(cb, name);
    var hint = document.createElement("p");
    hint.className = "out-hint";
    var en, ar;
    if (line) {
      en = "The steps ask you to write <code dir=\"ltr\">" + escapeHtml(line) + "</code> first. ";
      ar = "الخطوات تطلب منك كتابة <code dir=\"ltr\">" + escapeHtml(line) + "</code> أولًا. ";
    } else {
      en = "This panel uses <code>" + escapeHtml(name) + "</code>, which the steps ask you to write yourself. ";
      ar = "هذه اللوحة تستخدم <code>" + escapeHtml(name) + "</code> وهو اسم تكتبه أنت في الخطوات. ";
    }
    hint.innerHTML = '<span class="en">' + en +
      "Run the panel that creates it, or add it and run again.</span>" +
      '<span class="ar" lang="ar" dir="rtl">' + ar +
      "شغّل اللوحة التي تنشئه، أو أضفه ثم أعد التشغيل.</span>";
    if (line) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cbtn small seed";
      btn.setAttribute("data-act", "seed");
      btn.setAttribute("data-line", line);
      btn.innerHTML = '<span class="en">Add it and run</span>' +
        '<span class="ar" lang="ar" dir="rtl">أضفه وشغّل</span>';
      hint.appendChild(btn);
    }
    panel.out.appendChild(hint);
  }

  function seedAndRun(cb, line) {
    var pre = cb.querySelector(".cb-code");
    var ed = cb.querySelector(".cb-edit");
    var base = codeOf(cb);
    if (ed) {
      ed.value = line + "\n" + base;
      ed.hidden = false;
      pre.hidden = true;
      autosize(ed);
      var editBtn = cb.querySelector('[data-act="edit"]');
      if (editBtn) editBtn.innerHTML = '<span class="en">Reset</span><span class="ar" lang="ar" dir="rtl">استرجاع</span>';
    }
    doRun(cb, cb.querySelector('[data-act="run"]'));
  }

  function flash(btn, en, ar) {
    if (btn.getAttribute("data-flash")) return;
    var old = btn.innerHTML;
    btn.setAttribute("data-flash", "1");
    btn.innerHTML = '<span class="en">' + escapeHtml(en) + "</span>" +
      (ar ? '<span class="ar" lang="ar" dir="rtl">' + escapeHtml(ar) + "</span>" : "");
    setTimeout(function () {
      btn.innerHTML = old;
      btn.removeAttribute("data-flash");
    }, 1200);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text, done); });
    } else {
      legacyCopy(text, done);
    }
  }

  function legacyCopy(text, done) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function toggleEdit(cb, btn) {
    var pre = cb.querySelector(".cb-code");
    var ed = cb.querySelector(".cb-edit");
    if (!ed) return;
    if (ed.hidden) {
      ed.value = pre.querySelector("code").textContent;
      ed.hidden = false;
      pre.hidden = true;
      autosize(ed);
      btn.innerHTML = '<span class="en">Reset</span><span class="ar" lang="ar" dir="rtl">استرجاع</span>';
    } else {
      ed.hidden = true;
      pre.hidden = false;
      btn.innerHTML = '<span class="en">Edit</span><span class="ar" lang="ar" dir="rtl">تعديل</span>';
    }
  }

  function autosize(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight + 2, 620) + "px";
  }

  document.addEventListener("click", function (e) {
    var tab = e.target.closest(".tab");
    if (tab && !tab.disabled) {
      var out = tab.closest("[data-out]");
      switchTab(out, tab.getAttribute("data-tab"));
      return;
    }

    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var act = btn.getAttribute("data-act");
    var cb = btn.closest(".cb");
    if (!cb) return;

    if (act === "run") {
      if (!btn.disabled) doRun(cb, btn);
    } else if (act === "copy") {
      copyText(codeOf(cb), function () { flash(btn, "Copied", "نُسخ"); });
    } else if (act === "edit") {
      toggleEdit(cb, btn);
    } else if (act === "seed") {
      seedAndRun(cb, btn.getAttribute("data-line") || "");
    }
  });

  document.addEventListener("input", function (e) {
    if (e.target.classList && e.target.classList.contains("cb-edit")) autosize(e.target);
  });

  /* stdin boxes exist only where the program reads input */
  Array.prototype.forEach.call(document.querySelectorAll(".cb"), function (cb) {
    var box = cb.querySelector(".cb-stdin");
    if (box) box.hidden = false;
  });

  /* ------------------------------------------------------------ figures */

  function markMissing(img) {
    var fig = img.closest(".fig");
    if (!fig) return;
    fig.classList.add("is-missing");
    var note = fig.querySelector(".fig-missing");
    if (note) note.hidden = false;
  }

  Array.prototype.forEach.call(document.querySelectorAll(".fig img"), function (img) {
    img.addEventListener("error", function () { markMissing(img); });
  });

  var lightbox = null;

  function openLightbox(src, alt) {
    closeLightbox();
    lightbox = document.createElement("div");
    lightbox.className = "lightbox";
    lightbox.setAttribute("role", "dialog");
    lightbox.setAttribute("aria-modal", "true");
    lightbox.innerHTML = '<img src="' + src + '" alt="' + escapeHtml(alt || "") + '">' +
      '<button class="lightbox-close" type="button" aria-label="Close">×</button>';
    document.body.appendChild(lightbox);
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox || e.target.classList.contains("lightbox-close")) closeLightbox();
    });
  }

  function closeLightbox() {
    if (lightbox && lightbox.parentNode) lightbox.parentNode.removeChild(lightbox);
    lightbox = null;
  }

  document.addEventListener("click", function (e) {
    var z = e.target.closest(".fig-zoom");
    if (!z) return;
    var fig = z.closest(".fig");
    if (!fig || fig.classList.contains("is-missing")) return;
    var cap = fig.querySelector("figcaption");
    openLightbox(fig.getAttribute("data-src"), cap ? cap.textContent.trim() : "");
  });

  /* ------------------------------------------------------------ progress + visited */

  var bar = document.getElementById("readbar");
  if (bar) {
    var ticking = false;
    var update = function () {
      ticking = false;
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h > 0 ? Math.min(1, Math.max(0, window.pageYOffset / h)) : 0;
      bar.style.width = (p * 100).toFixed(1) + "%";
    };
    window.addEventListener("scroll", function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  var slug = document.body.getAttribute("data-page");
  var visited = LS.get("c213.visited", "").split(",").filter(Boolean);
  if (slug && slug !== "home" && visited.indexOf(slug) < 0) {
    visited.push(slug);
    LS.set("c213.visited", visited.join(","));
  }
  Array.prototype.forEach.call(document.querySelectorAll(".nav-item[data-slug]"), function (a) {
    if (visited.indexOf(a.getAttribute("data-slug")) >= 0) a.setAttribute("data-visited", "1");
  });

  /* ------------------------------------------------------------ deep links */

  function openTarget() {
    var id = decodeURIComponent((location.hash || "").slice(1));
    if (!id) return;
    var el = document.getElementById(id);
    if (!el) return;
    var node = el;
    while (node) {
      if (node.tagName === "DETAILS") node.open = true;
      node = node.parentElement ? node.parentElement.closest("details") : null;
    }
    if (el.tagName === "DETAILS") el.open = true;
    el.scrollIntoView({ block: "start" });
  }

  openTarget();
  window.addEventListener("hashchange", openTarget);
})();
