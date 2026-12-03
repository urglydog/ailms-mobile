/**
 * Lớp phủ trên khung camera (khung mặt, viền mắt + tròng mắt, viền môi, khung điện thoại/sách) đổi màu xanh → vàng → đỏ — chuyển thể
 * rút gọn từ `fe/components/exam/ProctorOverlay.tsx` cho khung camera nhỏ trên điện thoại (một nhãn duy nhất ở đáy khung).
 *
 * Lưu ý khi sửa: nội dung nằm trong `String.raw`, không được dùng dấu backtick hay cú pháp `${...}`.
 */
export const OVERLAY_SCRIPT = String.raw`
function createOverlay(canvas, TH) {
  var ctx = canvas.getContext('2d');
  var COLORS = { safe: '#12753F', suspicious: '#D97706', violation: '#C0302A' };
  var LABELS = {
    'presence:none': 'Không thấy khuôn mặt', 'presence:multi': 'Có thêm một người',
    'head:turn': 'Bạn đang quay đầu', 'head:tilt': 'Bạn đang cúi hoặc ngẩng',
    'eyes:side': 'Mắt đang nhìn sang bên', 'eyes:down': 'Mắt đang nhìn xuống', 'mouth:talk': 'Bạn đang nói chuyện'
  };
  var RECORDED = {
    head: 'Đã ghi nhận: quay đầu', eyes: 'Đã ghi nhận: nhìn ra ngoài', mouth: 'Đã ghi nhận: nói chuyện',
    presence: 'Đã ghi nhận: khuôn mặt', objects: 'Đã ghi nhận: vật dụng'
  };
  var FACE_PARTS = ['presence', 'head', 'eyes', 'mouth'];
  var cfg = trackerConfigs(TH);
  var trackers = {};
  FACE_PARTS.forEach(function (p) { trackers[p] = new PartTracker(cfg[p]); });
  var levels = { presence: 'safe', head: 'safe', eyes: 'safe', mouth: 'safe' };
  var reasons = {};
  var recordedUntil = {};
  var frame = null, objects = null, pending = null, connections = null;

  function problemParts(now) {
    var faceProblems = FACE_PARTS.filter(function (p) { return levels[p] !== 'safe'; });
    var reds = faceProblems.filter(function (p) { return levels[p] === 'violation'; });
    if (reds.length > 0) return reds;
    var seen = objects && objects.list.length > 0 && now - objects.at < 3000;
    return seen ? faceProblems.concat(['objects']) : faceProblems;
  }
  function recorded(part, now) { return (recordedUntil[part] || 0) > now; }

  function draw() {
    var now = performance.now();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var fresh = frame && now - frame.at < 1500;
    function level(p) { return recorded(p, now) ? 'violation' : fresh ? levels[p] : 'safe'; }
    // Video hiển thị kiểu object-fit: cover nên toạ độ phải phóng và cắt giống vậy.
    function mapper(vw, vh) {
      var scale = Math.max(cw / vw, ch / vh);
      var ox = (cw - vw * scale) / 2, oy = (ch - vh * scale) / 2;
      return {
        pt: function (p) { return { x: p.x * vw * scale + ox, y: p.y * vh * scale + oy }; },
        rect: function (r) { return { x: r.x * scale + ox, y: r.y * scale + oy, w: r.w * scale, h: r.h * scale }; }
      };
    }
    function box(r, color, dashed) {
      ctx.save();
      ctx.setLineDash(dashed ? [5, 3] : []);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }
    function lines(pts, conns, lv) {
      ctx.save();
      ctx.globalAlpha = lv === 'safe' ? 0.5 : 1;
      ctx.strokeStyle = COLORS[lv];
      ctx.lineWidth = lv === 'safe' ? 0.8 : 1.4;
      ctx.beginPath();
      conns.forEach(function (c) {
        var a = pts[c.start], b = pts[c.end];
        if (a && b) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      });
      ctx.stroke();
      ctx.restore();
    }

    if (fresh && frame.faces.length > 0) {
      var m = mapper(frame.vw, frame.vh);
      frame.faces.forEach(function (face, fi) {
        var pts = face.map(m.pt);
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach(function (p) {
          if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
        });
        var fw = maxX - minX, fh = maxY - minY;
        var r = { x: minX - fw * 0.14, y: minY - fh * 0.2, w: fw * 1.28, h: fh * 1.27 };
        if (fi > 0) { box(r, COLORS[level('presence')]); return; }
        box(r, COLORS[level('head')]);
        if (connections) {
          lines(pts, connections.leftEye, level('eyes'));
          lines(pts, connections.rightEye, level('eyes'));
          lines(pts, connections.lips, level('mouth'));
        }
        if (pts.length >= 478) {
          [468, 473].forEach(function (center) {
            var c = pts[center], e = pts[center + 1];
            if (!c || !e) return;
            ctx.beginPath();
            ctx.arc(c.x, c.y, Math.max(1, Math.hypot(e.x - c.x, e.y - c.y)), 0, Math.PI * 2);
            ctx.strokeStyle = COLORS[level('eyes')];
            ctx.lineWidth = 1;
            ctx.stroke();
          });
        }
      });
    } else if (fresh && level('presence') !== 'safe') {
      box({ x: cw * 0.2, y: ch * 0.15, w: cw * 0.6, h: ch * 0.6 }, COLORS[level('presence')], true);
    }

    var objectSeen = objects && objects.list.length > 0 && now - objects.at < 3000;
    if (objectSeen) {
      var om = mapper(objects.vw, objects.vh);
      objects.list.forEach(function (o) { box(om.rect(o.box), recorded('objects', now) ? COLORS.violation : COLORS.suspicious); });
    }

    // Một nhãn duy nhất ở đáy khung: ưu tiên nội dung đã ghi nhận, rồi tới bộ phận nặng nhất.
    var text = null, lv = 'safe';
    var all = FACE_PARTS.concat(['objects']);
    for (var i = 0; i < all.length && !text; i++) if (recorded(all[i], now)) { text = RECORDED[all[i]]; lv = 'violation'; }
    ['violation', 'suspicious'].forEach(function (want) {
      FACE_PARTS.forEach(function (p) {
        if (!text && level(p) === want && LABELS[p + ':' + reasons[p]]) { text = LABELS[p + ':' + reasons[p]]; lv = want; }
      });
    });
    if (!text && objectSeen) { text = objects.list[0].kind === 'phone' ? 'Phát hiện điện thoại' : 'Phát hiện sách/tài liệu'; lv = 'suspicious'; }
    if (text) {
      ctx.font = '600 8.5px -apple-system, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS[lv];
      ctx.fillRect(0, ch - 15, cw, 15);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, cw / 2, ch - 7.5, cw - 4);
    }
  }
  setInterval(draw, 100);

  return {
    setConnections: function (c) { connections = c; },
    pushFrame: function (f) {
      var now = performance.now();
      var sev = { presence: 0, head: 0, eyes: 0, mouth: 0 };
      if (f.faces.length === 0) { sev.presence = 1; reasons.presence = 'none'; }
      else if (f.faces.length > 1) { sev.presence = 2; reasons.presence = 'multi'; }
      else {
        if (f.headReason) { sev.head = 1; reasons.head = f.headReason; }
        if (f.gazeReason) { sev.eyes = 1; reasons.eyes = f.gazeReason; }
        if (f.lipMoving) { sev.mouth = 1; reasons.mouth = 'talk'; }
      }
      FACE_PARTS.forEach(function (p) { levels[p] = trackers[p].update(now, sev[p]); });
      frame = { faces: f.faces, vw: f.vw, vh: f.vh, at: now };
    },
    pushObjects: function (list, vw, vh) { objects = { list: list, vw: vw, vh: vh, at: performance.now() }; },
    noteFrameSent: function () { var now = performance.now(); pending = { parts: problemParts(now), at: now }; },
    markRecorded: function () {
      var now = performance.now();
      var parts = pending && now - pending.at < 30000 ? pending.parts : problemParts(now);
      pending = null;
      parts.forEach(function (p) { recordedUntil[p] = now + 8000; });
    },
    markRecordedParts: function (parts) {
      var now = performance.now();
      parts.forEach(function (p) { recordedUntil[p] = now + 8000; });
    }
  };
}
`;
