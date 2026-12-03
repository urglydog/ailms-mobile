/**
 * Các hàm thuần của giám sát thi, chạy BÊN TRONG WebView — chuyển thể sang JavaScript từ `fe/lib/proctoring/vision/`
 * (timing, calibration, headPose, gaze, mouth, voice, objects, levels). Giữ nguyên công thức để kết quả khớp web.
 *
 * Lưu ý khi sửa: nội dung nằm trong `String.raw`, không được dùng dấu backtick hay cú pháp `${...}`.
 */
export const LOGIC_SCRIPT = String.raw`
function createSustained(requiredMs) {
  var since = null;
  return {
    update: function (active, now) {
      if (!active) { since = null; return false; }
      if (since === null) { since = now; return false; }
      if (now - since >= requiredMs) { since = now; return true; }
      return false;
    },
    reset: function () { since = null; }
  };
}

function createThrottle(intervalMs) {
  var last = -Infinity;
  return {
    allow: function (now) {
      if (now - last < intervalMs) return false;
      last = now;
      return true;
    }
  };
}

function median(values) {
  if (values.length === 0) return 0;
  var sorted = values.slice().sort(function (a, b) { return a - b; });
  var mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeBaseline(samples, minSamples) {
  if (samples.length < minSamples) return null;
  var gz = samples.map(function (s) { return s.gaze; }).filter(function (g) { return g !== null; });
  var gaze = gz.length >= minSamples ? {
    ratioH: median(gz.map(function (g) { return g.ratioH; })),
    blendH: median(gz.map(function (g) { return g.blendH; })),
    blendDown: median(gz.map(function (g) { return g.blendDown; }))
  } : null;
  return {
    yaw: median(samples.map(function (s) { return s.yaw; })),
    pitch: median(samples.map(function (s) { return s.pitch; })),
    gaze: gaze
  };
}

function createCalibrator(durationMs, minSamples) {
  var startedAt = null, samples = [], baseline = null;
  return {
    add: function (now, sample) {
      if (baseline) return baseline;
      if (startedAt === null) startedAt = now;
      samples.push(sample);
      if (now - startedAt >= durationMs) {
        baseline = computeBaseline(samples, minSamples);
        if (!baseline) { startedAt = now; samples = []; }
      }
      return baseline;
    },
    get: function () { return baseline; }
  };
}

function rotationFromMatrix(data) {
  if (data.length !== 16) return null;
  for (var k = 0; k < 16; k++) if (!isFinite(data[k])) return null;
  var EPS = 1e-4;
  var colMajor = Math.abs(data[3]) < EPS && Math.abs(data[7]) < EPS && Math.abs(data[11]) < EPS;
  var rowMajor = Math.abs(data[12]) < EPS && Math.abs(data[13]) < EPS && Math.abs(data[14]) < EPS;
  if (!colMajor && !rowMajor) return null;
  function get(r, c) { return colMajor ? data[c * 4 + r] : data[r * 4 + c]; }
  var rot = [
    [get(0, 0), get(0, 1), get(0, 2)],
    [get(1, 0), get(1, 1), get(1, 2)],
    [get(2, 0), get(2, 1), get(2, 2)]
  ];
  for (var c = 0; c < 3; c++) {
    var norm = Math.hypot(rot[0][c], rot[1][c], rot[2][c]);
    if (norm < EPS) return null;
    for (var r = 0; r < 3; r++) rot[r][c] = rot[r][c] / norm;
  }
  return rot;
}

function extractHeadPose(data) {
  var r = rotationFromMatrix(Array.prototype.slice.call(data));
  if (!r) return null;
  var deg = function (rad) { return rad * 180 / Math.PI; };
  var pitch = Math.asin(-Math.min(1, Math.max(-1, r[1][2])));
  var yaw, roll;
  if (Math.abs(r[1][2]) < 0.9999999) {
    yaw = Math.atan2(r[0][2], r[2][2]);
    roll = Math.atan2(r[1][0], r[1][1]);
  } else {
    yaw = Math.atan2(-r[2][0], r[0][0]);
    roll = 0;
  }
  return { yaw: deg(yaw), pitch: deg(pitch), roll: deg(roll) };
}

function angleDelta(a, b) {
  var d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function blendshapeMap(categories) {
  var map = {};
  (categories || []).forEach(function (c) { map[c.categoryName] = c.score; });
  return map;
}

function eyeRatio(lm, outer, inner, irisIndex) {
  var a = lm[outer], b = lm[inner], iris = lm[irisIndex];
  if (!a || !b || !iris) return null;
  var width = Math.abs(a.x - b.x);
  if (width < 1e-6) return null;
  return (iris.x - Math.min(a.x, b.x)) / width;
}

function computeGazeSample(lm, bs) {
  if (lm.length < 478) return null;
  var rr = eyeRatio(lm, 33, 133, 468), lr = eyeRatio(lm, 263, 362, 473);
  if (rr === null || lr === null) return null;
  function v(n) { return bs[n] || 0; }
  return {
    ratioH: (rr + lr) / 2,
    blendH: (v('eyeLookOutLeft') + v('eyeLookInRight') - v('eyeLookInLeft') - v('eyeLookOutRight')) / 2,
    blendDown: (v('eyeLookDownLeft') + v('eyeLookDownRight')) / 2,
    blink: (v('eyeBlinkLeft') + v('eyeBlinkRight')) / 2
  };
}

function gazeDeltas(s, b) {
  return { ratio: Math.abs(s.ratioH - b.ratioH), blend: Math.abs(s.blendH - b.blendH), down: s.blendDown - b.blendDown };
}

function isGazeAway(sample, baseline, TH) {
  if (sample.blink > TH.blinkScore) return false;
  var d = gazeDeltas(sample, baseline);
  var horizontal = (d.ratio > TH.gazeRatioDelta && d.blend > TH.gazeBlendDelta) ||
    d.ratio > TH.gazeRatioDelta * TH.gazeStrongFactor ||
    d.blend > TH.gazeBlendDelta * TH.gazeStrongFactor;
  return horizontal || d.down > TH.gazeDownDelta;
}

function createLipTracker(TH) {
  var samples = [];
  return {
    push: function (t, v) {
      samples.push({ t: t, v: v });
      var cutoff = t - TH.mouthWindowMs;
      if (samples[0].t < cutoff) samples = samples.filter(function (s) { return s.t >= cutoff; });
    },
    moving: function (now) {
      var win = samples.filter(function (s) { return s.t >= now - TH.mouthWindowMs && s.t <= now; });
      if (win.length < 6) return false;
      var min = Infinity, max = -Infinity;
      win.forEach(function (s) { if (s.v < min) min = s.v; if (s.v > max) max = s.v; });
      var amplitude = max - min;
      if (amplitude < TH.mouthMinAmplitude) return false;
      var mid = (min + max) / 2, band = amplitude * TH.mouthHysteresis, state = null, crossings = 0;
      win.forEach(function (s) {
        var next = state;
        if (s.v > mid + band) next = 'hi';
        else if (s.v < mid - band) next = 'lo';
        if (next !== null && state !== null && next !== state) crossings += 1;
        state = next;
      });
      return crossings >= TH.mouthMinCrossings;
    },
    reset: function () { samples = []; }
  };
}

function nextNoiseFloor(floor, rms, rise) { return rms < floor ? rms : floor + (rms - floor) * rise; }
function voiceThreshold(floor, TH) { return Math.max(TH.voiceMinRms, Math.min(floor * 3 + 2, TH.voiceMaxThreshold)); }

function summarizeObjects(detections, TH) {
  var phone = 0, book = 0;
  detections.forEach(function (d) {
    d.categories.forEach(function (c) {
      var name = String(c.categoryName).trim().toLowerCase();
      if (name === 'cell phone' && c.score >= TH.phoneScore) phone = Math.max(phone, c.score);
      if (name === 'book' && c.score >= TH.bookScore) book = Math.max(book, c.score);
    });
  });
  return { phone: phone, book: book };
}

function createHitWindow(size) {
  var history = [];
  return {
    push: function (present) {
      history.push(present);
      if (history.length > size) history = history.slice(history.length - size);
      return history.filter(Boolean).length;
    }
  };
}

function PartTracker(cfg) {
  var since = null, hardSince = null, normalSince = null;
  this.update = function (now, severity) {
    if (severity === 0) {
      if (normalSince === null) normalSince = now;
      if (now - normalSince >= cfg.graceMs) { since = null; hardSince = null; }
    } else {
      normalSince = null;
      if (since === null) since = now;
      if (severity === 2) { if (hardSince === null) hardSince = now; }
      else hardSince = null;
    }
    if (since === null) return 'safe';
    var elapsed = now - since;
    var hardElapsed = hardSince === null ? 0 : now - hardSince;
    if (hardElapsed >= cfg.hardViolationAfterMs || elapsed >= cfg.violationAfterMs) return 'violation';
    if (elapsed >= cfg.suspiciousAfterMs) return 'suspicious';
    return 'safe';
  };
}

function trackerConfigs(TH) {
  var NEVER = Number.MAX_SAFE_INTEGER;
  function cfg(violation, hard) { return { suspiciousAfterMs: 300, violationAfterMs: violation, hardViolationAfterMs: hard, graceMs: 400 }; }
  return {
    presence: cfg(TH.noFaceMs, TH.multiFaceMs),
    head: cfg(TH.headTurnedMs, TH.headTurnedMs),
    eyes: cfg(TH.gazeAwayMs, TH.gazeAwayMs),
    mouth: cfg(NEVER, NEVER)
  };
}
`;
