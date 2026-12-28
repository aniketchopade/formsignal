/*!
 * FormSignal 0.6.0 - embeddable bot signal collector. No dependencies.
 *
 * Load it with a script tag that has these attributes:
 *   src="https://your-cdn/formsignal.js" data-endpoint="https://your-api/signals" async
 *
 * Add data-forms="form.login" to also put the result in a field of matching
 * POST forms. Without it, forms are left alone.
 *
 * Never records or sends which keys were pressed or what was typed. It checks
 * whether a field is empty, but does not keep the value. No cookies or storage.
 *
 * Add data-device to also report device details and a device fingerprint. It is
 * off by default. It identifies devices, so check what notice or consent you need.
 *
 * The score is a risk signal, not a probability: a high score only means that
 * nothing suspicious was seen. It is computed in the visitor's browser and can
 * be forged, so use it as one input to a decision made elsewhere.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = { FormSignal: factory(root) }; // imported: call FormSignal.init() yourself
    return;
  }
  if (root.FormSignal) return; // embedded twice
  var api = root.FormSignal = factory(root);
  var script = root.document && root.document.currentScript;
  var data = (script && script.dataset) || {};
  if (data.manual !== undefined) return;
  var config = root.FormSignalConfig || {}; // for tag managers that strip data-*
  api.init({
    endpoint: data.endpoint || config.endpoint,
    site: data.site || config.site,
    forms: data.forms || config.forms,
    field: data.field || config.field,
    device: data.device !== undefined || config.device,
    terminal: data.terminal || config.terminal,
    onResult: config.onResult
  });
})(typeof window !== 'undefined' ? window : this, function (win) {
  'use strict';

  var VERSION = '0.6.0';
  var MAX_SCORE = 0.95; // no flags is not proof of a human
  var MAX_SAMPLES = 200; // cap on every list, so long visits stay cheap
  var doc = win && win.document;
  var options = {};
  var started = false;
  var s; // state for the current page view

  /* ---------- helpers ---------- */

  function now() { return win.performance.now(); }

  function push(list, value) {
    list.push(value);
    if (list.length > MAX_SAMPLES) list.shift();
  }

  function median(list) {
    if (!list.length) return null;
    var a = list.slice().sort(function (x, y) { return x - y; });
    var m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  // Standard deviation divided by mean: 0 means perfectly regular.
  function variation(list) {
    if (list.length < 2) return null;
    var mean = list.reduce(function (a, b) { return a + b; }, 0) / list.length;
    if (!mean) return 0;
    var v = list.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / list.length;
    return Math.sqrt(v) / mean;
  }

  // Share of values within 5 ms of the median: timers are that exact, people are
  // not. Unlike variation(), a few long pauses
  // do not hide an otherwise fixed delay.
  function evenness(list) {
    if (!list.length) return null;
    var mid = median(list);
    return list.filter(function (v) { return Math.abs(v - mid) <= 5; }).length / list.length;
  }

  function round(n, places) {
    if (n === null) return null;
    var p = Math.pow(10, places === undefined ? 3 : places);
    return Math.round(n * p) / p;
  }

  function newId() {
    var bytes = new Uint8Array(16);
    win.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  function freshState() {
    return {
      id: newId(),
      startedAt: now(),
      firstInputAt: null,
      moves: 0, clicks: 0, touches: 0, keys: 0, scrolls: 0, pastes: 0,
      untrusted: 0,
      // current pointer path, reset on every press
      path: null, lastPos: null, pressPos: null, down: null,
      movesSincePress: 0,
      pathStraight: [], pathsStraight: 0, pathCurved: 0,
      jumps: 0, centred: 0, centreChecked: 0, pressTimes: [],
      keyDown: {}, lastKeyAt: null, lastKeyField: null, lastKeydownAt: -1e9, keyHolds: [], keyGaps: [],
      charsWithoutKeys: 0,
      fields: new WeakMap(), // field -> { user, script, focused }
      prefilled: new WeakSet() // fields that already had content at the start
    };
  }

  function touched() {
    if (s.firstInputAt === null) s.firstInputAt = now();
  }

  // Synthetic events are counted and otherwise ignored.
  function trusted(e) {
    if (e.isTrusted) return true;
    s.untrusted++;
    return false;
  }

  /* ---------- form fields ---------- */

  var TEXT_FIELDS = 'textarea,input:not([type]),input[type=text],input[type=email],input[type=password],' +
    'input[type=tel],input[type=url],input[type=search],input[type=number]';

  function targetOf(e) { return e.composedPath()[0] || e.target; }

  // For barcode scanners and on-screen keypads, which look like scripts.
  function ignored(el) { return !!(el && el.closest && el.closest('[data-formsignal-ignore]')); }

  function mark(e, how) {
    var el = targetOf(e);
    if (!el || !el.matches || !el.matches(TEXT_FIELDS)) return;
    var seen = s.fields.get(el) || { user: false, script: false, focused: false };
    seen[how] = true;
    s.fields.set(el, seen);
  }

  // Only a trusted input or change event shows that a person filled a field.
  // A click or key press there shows no more than that they were in it.
  function markChange(e) { mark(e, e.isTrusted ? 'user' : 'script'); }

  // Content that was there before the visit began: server-rendered values and
  // values the browser restores after Back or reload.
  function notePrefilled() {
    doc.querySelectorAll(TEXT_FIELDS).forEach(function (el) {
      if (el.value && !s.fields.has(el)) s.prefilled.add(el);
    });
  }

  function matchesAny(el, selectors) {
    return selectors.some(function (sel) {
      try { return el.matches(sel); } catch (err) { return false; } // unknown pseudo-class
    });
  }

  // Counts how each filled, visible field got its content.
  function fieldCounts(scope) {
    var n = { filled: 0, user: 0, autofilled: 0, prefilled: 0, credentials: 0, focused: 0, scripted: 0, silent: 0 };
    var hasPassword = !!scope.querySelector('input[type=password]');
    scope.querySelectorAll(TEXT_FIELDS).forEach(function (el) {
      if (!el.value || el.disabled || el.readOnly || !el.getClientRects().length || ignored(el)) return;
      n.filled++;
      var seen = s.fields.get(el);
      if (matchesAny(el, [':autofill', ':-webkit-autofill'])) n.autofilled++;
      else if (seen && seen.user) n.user++;
      else if (s.prefilled.has(el) || el.closest('[data-formsignal-prefilled]')) n.prefilled++;
      // Password managers set the value and dispatch synthetic events, which is
      // also what a script does. Allow it for one login: a name and a password.
      else if (seen && seen.script && hasPassword && n.credentials < 2) n.credentials++;
      else if (seen && seen.focused) n.focused++; // e.g. a date picker, or click-then-inject
      else if (seen && seen.script) n.scripted++;
      else n.silent++;
    });
    return n;
  }

  /* ---------- graphics ---------- */

  var gpu; // undefined until read, null when WebGL is not available

  function readGpu() {
    var gl = doc.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    var info = gl.getExtension('WEBGL_debug_renderer_info');
    var found = {
      vendor: gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
      renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE)
    };
    var lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext(); // browsers allow only a few at once
    return found;
  }

  function loadGpu() {
    if (gpu === undefined) gpu = attempt(readGpu);
    return gpu;
  }

  /* ---------- pointer ---------- */

  function onMove(e) {
    if (!e.isTrusted || e.pointerType !== 'mouse') return;
    var p = { x: e.clientX, y: e.clientY };
    var last = s.lastPos;
    if (last && last.x === p.x && last.y === p.y) return;
    s.moves++;
    s.movesSincePress++;
    if (!s.path) {
      s.path = { from: last || p, length: 0, points: 0 };
    }
    if (last) s.path.length += Math.hypot(p.x - last.x, p.y - last.y);
    s.path.points++;
    s.lastPos = p;
  }

  function closePath(e) {
    var path = s.path;
    s.path = null;
    if (!path || path.points < 8) return;
    var direct = Math.hypot(e.clientX - path.from.x, e.clientY - path.from.y);
    if (direct < 100) return;
    var ratio = direct / Math.max(path.length, direct);
    push(s.pathStraight, ratio);
    if (ratio < 0.999) s.pathCurved++; else s.pathsStraight++;
  }

  function onDown(e) {
    if (!trusted(e)) return;
    mark(e, 'focused');
    touched();
    if (e.pointerType === 'mouse') {
      s.clicks++;
      var from = s.pressPos;
      var travelled = from ? Math.hypot(e.clientX - from.x, e.clientY - from.y) : Infinity;
      if (s.movesSincePress < 3 && travelled > 50) s.jumps++;
      closePath(e);
      checkCentre(e);
      s.movesSincePress = 0;
      s.pressPos = s.lastPos = { x: e.clientX, y: e.clientY };
    } else {
      s.touches++;
    }
    s.down = { at: e.timeStamp, id: e.pointerId, mouse: e.pointerType === 'mouse' };
  }

  // People rarely hit the exact middle of a control. Automation tools aim for it.
  function checkCentre(e) {
    var el = targetOf(e);
    if (!el || !el.getBoundingClientRect) return;
    var r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 12) return;
    s.centreChecked++;
    if (Math.abs(e.clientX - (r.left + r.width / 2)) <= 1 &&
        Math.abs(e.clientY - (r.top + r.height / 2)) <= 1) s.centred++;
  }

  function onUp(e) {
    if (!e.isTrusted || !s.down || s.down.id !== e.pointerId) return;
    if (s.down.mouse) push(s.pressTimes, e.timeStamp - s.down.at);
    s.down = null;
  }

  /* ---------- keyboard: only timing is kept ---------- */

  function onKeyDown(e) {
    if (!trusted(e) || e.repeat) return;
    touched();
    mark(e, 'focused');
    s.lastKeydownAt = e.timeStamp;
    // Browser autofill and on-screen keyboards send key events with no code.
    // Their timing says nothing about how someone types.
    if (!e.code || ignored(targetOf(e))) return;
    s.keys++;
    var field = targetOf(e);
    if (s.lastKeyAt !== null && field === s.lastKeyField) { // moving between fields is not rhythm
      var gap = e.timeStamp - s.lastKeyAt;
      if (gap < 2000) push(s.keyGaps, gap); // longer gaps are pauses, not rhythm
    }
    s.lastKeyAt = e.timeStamp;
    s.lastKeyField = field;
    // The code pairs down with up in memory; it is deleted on release and never sent.
    s.keyDown[e.code] = e.timeStamp;
  }

  function onKeyUp(e) {
    if (!e.isTrusted || !e.code || s.keyDown[e.code] === undefined) return;
    push(s.keyHolds, e.timeStamp - s.keyDown[e.code]);
    delete s.keyDown[e.code];
  }

  function onInput(e) {
    markChange(e);
    if (!trusted(e)) return;
    touched();
    // Text that arrives as typing but with no key press behind it. Autofill,
    // paste and IMEs report other input types. Desktop dictation may not, so
    // this carries a low weight.
    if (e.inputType === 'insertText' && !e.isComposing && e.data &&
        e.timeStamp - s.lastKeydownAt > 1000) {
      s.charsWithoutKeys += e.data.length;
    }
  }

  function onPaste(e) { if (trusted(e)) { touched(); s.pastes++; } }
  function onScroll(e) { if (e.isTrusted) s.scrolls++; }

  /* ---------- scoring ---------- */

  // Each reason has a weight from 0 to 1 and a group. Reasons in one group are
  // symptoms of the same thing, so only the heaviest counts. Groups multiply.
  function combine(reasons) {
    var heaviest = {};
    reasons.forEach(function (r) {
      heaviest[r.group] = Math.max(heaviest[r.group] || 0, r.weight);
    });
    return Object.keys(heaviest).reduce(function (score, g) { return score * (1 - heaviest[g]); }, 1);
  }

  function reasonList() {
    var list = [];
    list.add = function (group, code, weight) { list.push({ group: group, code: code, weight: weight }); };
    return list;
  }

  // A browser's own getter shows its name and "[native code]" as source, and
  // refuses to run on the bare prototype. Replacements usually fail one of these.
  function replaced(name) {
    var nav = win.navigator;
    if (Object.prototype.hasOwnProperty.call(nav, name)) return true;
    var proto = win.Navigator && win.Navigator.prototype;
    var property = proto && Object.getOwnPropertyDescriptor(proto, name);
    if (!property || !property.get) return !!property;
    var source = Function.prototype.toString.call(property.get);
    if (source.indexOf('[native code]') < 0 || source.indexOf(name) < 0) return true;
    try { return property.get.call(proto) !== undefined; } catch (err) { return false; }
  }

  // Phones asking for the desktop site mix names within a family, so only
  // families are compared.
  function systemFamily(text) {
    if (/Win/.test(text)) return 'windows';
    if (/Mac|iPhone|iPad|iPod|iOS/.test(text)) return 'apple';
    if (/Linux|Android|CrOS|Chrom(e|ium) ?OS|X11/.test(text)) return 'linux';
    return null;
  }

  function userAgentMismatch() {
    var nav = win.navigator;
    var hints = nav.userAgentData;
    var family = systemFamily((/\(([^)]*)\)/.exec(nav.userAgent) || [])[1] || '');
    var others = [systemFamily(nav.platform || ''), hints ? systemFamily(hints.platform || '') : null];
    if (family && others.some(function (o) { return o && o !== family; })) return true;
    var claimed = /Chrome\/(\d+)/.exec(nav.userAgent);
    var actual = ((hints && hints.brands) || []).filter(function (b) { return b.brand === 'Chromium'; })[0];
    return !!(claimed && actual && claimed[1] !== actual.version);
  }

  function environmentReasons() {
    var nav = win.navigator;
    var out = reasonList();
    if (nav.webdriver) out.add('automation', 'webdriver', 0.9);
    if (/HeadlessChrome|PhantomJS/i.test(nav.userAgent)) out.add('automation', 'headless_user_agent', 0.8);
    if (win.callPhantom || win._phantom || win.__nightmare || win.__playwright__binding__ ||
        win.__pwInitScripts || win.domAutomation) {
      out.add('automation', 'automation_globals', 0.8);
    }
    // Browsers with userAgentData always have navigator.webdriver, so a missing one was deleted.
    if (replaced('webdriver') || (nav.userAgentData && !('webdriver' in nav))) {
      out.add('automation', 'webdriver_hidden', 0.8);
    }
    // Lower weights: privacy extensions do these for real people too.
    if (['userAgent', 'platform', 'languages', 'plugins', 'hardwareConcurrency'].some(replaced)) {
      out.add('disguise', 'navigator_replaced', 0.35);
    }
    if (userAgentMismatch()) out.add('disguise', 'user_agent_mismatch', 0.35);
    // Reported but not scored: common on bot servers, and also on remote
    // desktops and older tills.
    if (gpu && /SwiftShader|llvmpipe|softpipe|Software Renderer|Basic Render/i.test(gpu.renderer)) {
      out.add('browser', 'software_graphics', 0);
    }
    if (!nav.languages || !nav.languages.length) out.add('browser', 'no_languages', 0.3);
    if (win.outerWidth === 0 && win.outerHeight === 0) out.add('browser', 'no_window_size', 0.3);
    return out;
  }

  // Pages fill fields too, e.g. the city after a postcode is typed, so what
  // matters is the share a script filled. Cubing it keeps a few such fields
  // light and a fully scripted form heavy. Prefilled fields and saved logins
  // are left out, so they cannot dilute the share.
  function scriptFilledWeight(f) {
    var scripted = f.fieldsSilent + f.fieldsScripted + f.fieldsFocusedOnly;
    if (!scripted) return 0;
    var share = scripted / (scripted + f.fieldsByUser + f.fieldsAutofilled);
    var average = (0.7 * f.fieldsSilent + 0.35 * (f.fieldsScripted + f.fieldsFocusedOnly)) / scripted;
    return average * Math.pow(share, 3);
  }

  function behaviourReasons(f, submitting) {
    var out = reasonList();

    // How the form got its content
    if (submitting && !(f.clicks + f.touches + f.keys + f.pastes)) out.add('content', 'submit_without_input', 0.8);
    var weight = scriptFilledWeight(f);
    if (f.fieldsSilent) out.add('content', 'fields_set_silently', weight);
    if (f.fieldsScripted) out.add('content', 'fields_set_by_script', weight);
    if (f.fieldsFocusedOnly) out.add('content', 'fields_focused_not_typed', weight);
    if (f.charsWithoutKeys >= 3 && !f.touches) out.add('content', 'text_without_key_presses', 0.25);
    if (f.untrustedEvents) out.add('content', 'synthetic_events', 0.1);

    // Where the pointer went
    if (f.pointerJumps) out.add('pointer', 'pointer_jumps', f.pointerJumps >= 2 ? 0.6 : 0.2);
    if (f.centredClicks >= 2 && f.centredClicks / f.centreChecked >= 0.6) out.add('pointer', 'clicks_dead_centre', 0.6);
    if (f.straightPaths >= 2 && f.straightPaths > f.curvedPaths) out.add('pointer', 'perfectly_straight_paths', 0.5);

    // How fast and how regular it was
    if (submitting && f.msOnPage < 1500) out.add('timing', 'submitted_very_fast', 0.35);
    if (f.clicks >= 2 && f.pressMsMedian !== null && f.pressMsMedian < 10) out.add('timing', 'instant_clicks', 0.4);
    if (f.keyHoldCount >= 6 && f.keyHoldMsMedian < 10) out.add('timing', 'instant_key_presses', 0.6);
    if (f.keyGapCount >= 8 && f.keyGapMsMedian < 25) out.add('timing', 'impossible_typing_speed', 0.6);
    else if (f.keyGapCount >= 10 && f.keyGapEvenness >= 0.75) out.add('timing', 'metronome_typing', 0.5);
    return out;
  }

  // Clicks, taps or typing must have happened. If there are text fields with
  // content, the person or their browser must also have filled at least one.
  function enoughData(f) {
    var active = f.keys >= 8 || f.clicks >= 2 || f.touches >= 2;
    return active && (!f.fieldsFilled || f.fieldsByUser + f.fieldsAutofilled + f.fieldsCredentials > 0);
  }

  function features(scope) {
    var n = fieldCounts(scope);
    return {
      msOnPage: Math.round(now() - s.startedAt),
      msSinceFirstInput: s.firstInputAt === null ? null : Math.round(now() - s.firstInputAt),
      pointerMoves: s.moves, clicks: s.clicks, touches: s.touches,
      keys: s.keys, scrolls: s.scrolls, pastes: s.pastes,
      untrustedEvents: s.untrusted,
      pointerJumps: s.jumps,
      centredClicks: s.centred, centreChecked: s.centreChecked,
      pressMsMedian: round(median(s.pressTimes), 1),
      straightPaths: s.pathsStraight,
      curvedPaths: s.pathCurved,
      pathStraightnessMedian: round(median(s.pathStraight), 4),
      keyHoldCount: s.keyHolds.length, keyHoldMsMedian: round(median(s.keyHolds), 1),
      keyGapCount: s.keyGaps.length, keyGapMsMedian: round(median(s.keyGaps), 1),
      keyGapVariation: round(variation(s.keyGaps)), keyGapEvenness: round(evenness(s.keyGaps)),
      charsWithoutKeys: s.charsWithoutKeys,
      fieldsFilled: n.filled, fieldsByUser: n.user, fieldsAutofilled: n.autofilled,
      fieldsPrefilled: n.prefilled, fieldsCredentials: n.credentials,
      fieldsFocusedOnly: n.focused, fieldsScripted: n.scripted, fieldsSilent: n.silent
    };
  }

  function evaluate(form) {
    var submitting = !!form;
    var f = features(form || doc);
    var env = environmentReasons();
    var beh = behaviourReasons(f, submitting);
    var behaviour = round(combine(beh));
    var environment = round(combine(env));
    var score = round(Math.min(behaviour * environment, MAX_SCORE)); // only the total is capped
    var verdict = score < 0.4 ? 'bot' : score < 0.7 ? 'suspicious' : enoughData(f) ? 'nothing_suspicious' : 'not_enough_data';
    var result = {
      version: VERSION,
      id: s.id,
      site: options.site || null,
      origin: win.location.origin, // no path: it can hold private tokens
      score: score, // low = signs of automation
      behaviourScore: behaviour,
      environmentScore: environment,
      verdict: verdict,
      reasons: env.concat(beh).map(function (r) { return r.code; }),
      openedIn: openedIn(),
      features: f
    };
    if (options.terminal) result.terminal = String(options.terminal);
    if (device) result.device = device;
    return result;
  }

  /* ---------- where the page is open, on Apple touch devices ---------- */

  function isIpad() {
    var nav = win.navigator;
    return /iPad/.test(nav.userAgent) || (/^Mac/.test(nav.platform) && nav.maxTouchPoints > 1); // iPads call themselves Macs
  }

  // Tells plain Safari from an installed app. Not part of the score: a person in
  // Safari is still a person. An app that shows Safari's own view looks like Safari.
  function openedIn() {
    var nav = win.navigator;
    if (!isIpad() && !/iPhone|iPod/.test(nav.userAgent)) return null;
    if (nav.standalone) return 'home_screen_app';
    if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo/.test(nav.userAgent)) return 'other_browser';
    if (win.webkit && win.webkit.messageHandlers) return 'app_web_view';
    return /Version\/[\d.]+.* Safari\//.test(nav.userAgent) ? 'safari' : 'app_web_view';
  }

  /* ---------- device details: only with the device option ---------- */

  var device = null; // filled in as answers arrive
  var deviceDone = null; // resolves to the finished report

  var FONTS = ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas',
    'Courier New', 'DejaVu Sans', 'Futura', 'Georgia', 'Gill Sans', 'Helvetica Neue', 'Impact', 'Liberation Sans',
    'Lucida Grande', 'Menlo', 'Noto Sans', 'Roboto', 'Segoe UI', 'SF Pro Text', 'Tahoma', 'Times New Roman',
    'Trebuchet MS', 'Ubuntu', 'Verdana'];

  // A short non-cryptographic hash (cyrb53). Web Crypto is missing on plain
  // http pages, which in-store systems often use.
  function hash(text) {
    var a = 0xdeadbeef, b = 0x41c6ce57;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return ('0000000' + (b >>> 0).toString(16)).slice(-8) + ('0000000' + (a >>> 0).toString(16)).slice(-8);
  }

  // Browsers differ in what they expose and what they block: missing is null.
  function attempt(read) {
    try {
      var value = read();
      return value === undefined ? null : value;
    } catch (err) { return null; }
  }

  function attemptAsync(read) {
    var timeout = new Promise(function (resolve) { win.setTimeout(resolve, 2000, null); });
    var answer = Promise.resolve().then(read).then(function (v) { return v === undefined ? null : v; });
    return Promise.race([answer, timeout]).catch(function () { return null; });
  }

  function media(query) { return win.matchMedia(query).matches; }

  function firstMatch(feature, values) {
    return values.filter(function (v) { return media('(' + feature + ': ' + v + ')'); })[0] || null;
  }

  function drawCanvas() {
    var canvas = doc.createElement('canvas');
    canvas.width = 240;
    canvas.height = 60;
    var c = canvas.getContext('2d');
    c.fillStyle = '#f60';
    c.fillRect(100, 5, 80, 40);
    c.fillStyle = '#069';
    c.font = '16px Arial, sans-serif';
    c.fillText('FormSignal \ud83d\ude03 \u00e9\u00df', 4, 24);
    c.strokeStyle = 'rgba(80,200,0,.6)';
    c.arc(60, 30, 22, 0, Math.PI * 1.7);
    c.stroke();
    return canvas.toDataURL();
  }

  // Some browsers add noise to canvas output. A noisy hash would change every visit.
  function readCanvas() {
    var first = drawCanvas();
    return first === drawCanvas() ? hash(first) : null;
  }

  function readFonts() {
    var c = doc.createElement('canvas').getContext('2d');
    function width(family) {
      c.font = '72px ' + family;
      return c.measureText('mmmMWLliI0O&@').width;
    }
    var bases = ['monospace', 'serif'];
    var plain = bases.map(width);
    return FONTS.filter(function (font) {
      return bases.some(function (base, i) { return width('"' + font + '",' + base) !== plain[i]; });
    });
  }

  function readAudio() {
    var Offline = win.OfflineAudioContext || win.webkitOfflineAudioContext;
    if (!Offline) return null;
    var ctx = new Offline(1, 5000, 44100);
    var tone = ctx.createOscillator();
    var squeeze = ctx.createDynamicsCompressor();
    tone.type = 'triangle';
    tone.frequency.value = 10000;
    tone.connect(squeeze);
    squeeze.connect(ctx.destination);
    tone.start(0);
    return ctx.startRendering().then(function (buffer) {
      return hash(Array.prototype.join.call(buffer.getChannelData(0).subarray(4000), ','));
    });
  }

  // Only hardware this site was already allowed to use, so nothing prompts.
  function readPeripherals() {
    var nav = win.navigator;
    var found = [];
    function list(type, read) {
      return attemptAsync(read).then(function (items) {
        (items || []).forEach(function (d) {
          var info = d.getInfo ? d.getInfo() : d;
          found.push({
            type: type,
            name: info.productName || null,
            vendorId: info.vendorId || info.usbVendorId || null,
            productId: info.productId || info.usbProductId || null
          });
        });
      });
    }
    return Promise.all([
      list('usb', function () { return nav.usb && nav.usb.getDevices(); }),
      list('hid', function () { return nav.hid && nav.hid.getDevices(); }),
      list('serial', function () { return nav.serial && nav.serial.getPorts(); })
    ]).then(function () { return found; });
  }

  // ChromeOS only, for apps the company's own policy trusts. Others get null.
  function readManaged() {
    var m = win.navigator.managed;
    if (!m) return null;
    var found = {};
    return Promise.all([
      ['serialNumber', 'getSerialNumber'], ['assetId', 'getAnnotatedAssetId'],
      ['location', 'getAnnotatedLocation'], ['hostname', 'getHostname'], ['directoryId', 'getDirectoryId']
    ].map(function (pair) {
      return attemptAsync(function () { return m[pair[1]](); }).then(function (v) { found[pair[0]] = v; });
    })).then(function () {
      return Object.keys(found).some(function (k) { return found[k]; }) ? found : null;
    });
  }

  function collectDevice() {
    var nav = win.navigator;
    var scr = win.screen;
    var intl = attempt(function () { return win.Intl.DateTimeFormat().resolvedOptions(); }) || {};
    var link = nav.connection || {};
    device = {
      complete: false,
      deviceId: null,
      browser: {
        userAgent: nav.userAgent,
        platform: nav.platform || null,
        iPad: isIpad(),
        vendor: nav.vendor || null,
        clientHints: null,
        languages: attempt(function () { return nav.languages.slice(); }),
        cookiesEnabled: nav.cookieEnabled,
        pdfViewer: attempt(function () { return nav.pdfViewerEnabled; }),
        displayMode: attempt(function () { return firstMatch('display-mode', ['fullscreen', 'standalone', 'minimal-ui', 'browser']); }),
        secureContext: !!win.isSecureContext
      },
      hardware: {
        cpuCores: nav.hardwareConcurrency || null,
        memoryGb: nav.deviceMemory || null, // browsers round this and may cap it
        maxTouchPoints: attempt(function () { return nav.maxTouchPoints; }),
        gpu: loadGpu(),
        managed: null,
        mediaDevices: null,
        peripherals: null
      },
      screen: {
        width: scr.width, height: scr.height,
        availWidth: scr.availWidth, availHeight: scr.availHeight,
        windowWidth: win.innerWidth, windowHeight: win.innerHeight,
        pixelRatio: win.devicePixelRatio,
        colorDepth: scr.colorDepth,
        orientation: attempt(function () { return scr.orientation.type; }),
        colorGamut: attempt(function () { return firstMatch('color-gamut', ['rec2020', 'p3', 'srgb']); }),
        pointer: attempt(function () { return firstMatch('pointer', ['fine', 'coarse', 'none']); }),
        hover: attempt(function () { return media('(hover: hover)'); }),
        darkMode: attempt(function () { return media('(prefers-color-scheme: dark)'); }),
        reducedMotion: attempt(function () { return media('(prefers-reduced-motion: reduce)'); })
      },
      locale: {
        timeZone: intl.timeZone || null,
        utcOffsetMinutes: -new Date().getTimezoneOffset(),
        locale: intl.locale || null,
        calendar: intl.calendar || null
      },
      status: {
        online: nav.onLine,
        connection: link.effectiveType || null,
        downlinkMbps: link.downlink === undefined ? null : link.downlink,
        roundTripMs: link.rtt === undefined ? null : link.rtt,
        batteryLevel: null, charging: null,
        storageQuotaMb: null, storageUsedMb: null
      },
      fingerprint: {
        canvas: attempt(readCanvas),
        audio: null,
        fonts: attempt(readFonts)
      }
    };

    var d = device;
    deviceDone = Promise.all([
      attemptAsync(function () {
        return nav.userAgentData && nav.userAgentData.getHighEntropyValues(
          ['architecture', 'bitness', 'formFactors', 'fullVersionList', 'model', 'platformVersion', 'wow64']);
      }).then(function (v) { d.browser.clientHints = v; }),
      attemptAsync(readAudio).then(function (v) { d.fingerprint.audio = v; }),
      attemptAsync(readManaged).then(function (v) { d.hardware.managed = v; }),
      attemptAsync(readPeripherals).then(function (v) { d.hardware.peripherals = v; }),
      attemptAsync(function () { return nav.mediaDevices && nav.mediaDevices.enumerateDevices(); }).then(function (list) {
        if (!list) return;
        var n = { audioinput: 0, audiooutput: 0, videoinput: 0 };
        list.forEach(function (m) { n[m.kind]++; });
        d.hardware.mediaDevices = { microphones: n.audioinput, speakers: n.audiooutput, cameras: n.videoinput };
      }),
      attemptAsync(function () { return nav.getBattery && nav.getBattery(); }).then(function (b) {
        if (b) { d.status.batteryLevel = b.level; d.status.charging = b.charging; }
      }),
      attemptAsync(function () { return nav.storage && nav.storage.estimate(); }).then(function (e) {
        if (!e) return;
        d.status.storageQuotaMb = Math.round(e.quota / 1048576);
        d.status.storageUsedMb = Math.round(e.usage / 1048576);
      })
    ]).then(function () {
      d.deviceId = deviceId(d);
      d.complete = true;
      return d;
    });
  }

  // Built only from things that stay put between visits. Devices of the same
  // model and setup share an ID, which is why the terminal option exists.
  function deviceId(d) {
    var hints = d.browser.clientHints || {};
    var sides = [d.screen.width, d.screen.height].sort(function (x, y) { return x - y; }); // same when rotated
    return hash(JSON.stringify([
      d.browser.platform, hints.model, hints.architecture,
      d.hardware.cpuCores, d.hardware.memoryGb, d.hardware.maxTouchPoints, d.hardware.gpu,
      sides, d.screen.colorDepth, d.fingerprint
    ]));
  }

  /* ---------- output ---------- */

  function deliver(result) {
    if (!options.endpoint) return;
    var body = JSON.stringify(result);
    // A string body goes as text/plain, which needs no CORS preflight.
    if (win.navigator.sendBeacon && win.navigator.sendBeacon(options.endpoint, body)) return;
    win.fetch(options.endpoint, {
      method: 'POST', body: body, keepalive: true, mode: 'no-cors', credentials: 'omit'
    }).catch(function () {});
  }

  function report(event, form) {
    var result = evaluate(form);
    result.event = event;
    deliver(result);
    if (typeof options.onResult === 'function') {
      try { options.onResult(result); } catch (err) { win.console.error('[FormSignal] onResult failed', err); }
    }
    return result;
  }

  function onSubmit(e) { report('submit', e.target); }

  // Fires whenever form data is built, including form.submit() and
  // new FormData(form), so the page's own markup is never changed.
  function onFormData(e) {
    var form = e.target;
    if (!options.forms || !form.matches(options.forms)) return;
    if (form.method === 'get') return; // would leak into the URL
    e.formData.set(options.field || 'form_signal', JSON.stringify(evaluate(form)));
  }

  /* ---------- public API ---------- */

  function init(opts) {
    if (!doc) return api; // server-side rendering
    options = opts || {};
    if (started) return api;
    if (!win.PointerEvent || !win.crypto) return api; // too old to measure
    started = true;
    s = freshState();
    var on = function (type, fn) { doc.addEventListener(type, fn, { capture: true, passive: true }); };
    on('pointermove', onMove);
    on('pointerdown', onDown);
    on('pointerup', onUp);
    on('keydown', onKeyDown);
    on('keyup', onKeyUp);
    on('input', onInput);
    on('change', markChange);
    on('paste', onPaste);
    on('scroll', onScroll);
    on('submit', onSubmit);
    on('formdata', onFormData);
    win.setTimeout(function () { // after the page's own scripts
      loadGpu();
      if (options.device) api.getDevice();
    }, 0);
    notePrefilled();
    if (doc.readyState !== 'complete') {
      // Real page events only: a dispatched one could pass injected values off as prefilled.
      var onReady = function (e) { if (e.isTrusted) notePrefilled(); };
      doc.addEventListener('DOMContentLoaded', onReady);
      win.addEventListener('load', onReady);
    }
    return api;
  }

  var api = {
    version: VERSION,
    init: init,
    /** Current result, without sending anything. */
    getResult: function () { return started ? evaluate() : null; },
    /** Score now and send to the endpoint, for actions that are not forms. */
    send: function (event) { return started ? report(event || 'manual') : null; },
    /** Promise for the finished device report, or null when the option is off. */
    getDevice: function () {
      if (!started || !options.device) return Promise.resolve(null);
      if (!deviceDone) collectDevice();
      return deviceDone;
    },
    /** Start a new measurement, e.g. on a route change in a single-page app. */
    reset: function () { if (started) { s = freshState(); notePrefilled(); } }
  };
  return api;
});
