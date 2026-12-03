/**
 * Nối nhiều đoạn ghi hình MP4 phân mảnh thành MỘT file.
 *
 * Rời ứng dụng làm hệ điều hành ngắt camera và bộ ghi hình, nên khi quay lại trang giám sát phải ghi bằng một bộ ghi mới. Mỗi bộ ghi
 * tạo ra một MP4 riêng (phần mở đầu `ftyp` + `moov`, sau đó là các cặp `moof` + `mdat`). Bộ nối giữ phần mở đầu của đoạn đầu tiên,
 * bỏ phần mở đầu của các đoạn sau, rồi đánh lại số thứ tự (`mfhd`) và mốc thời gian (`tfdt`) để video chạy liền mạch.
 * Điều kiện: mọi đoạn dùng cùng kích thước khung và thông số ghi.
 *
 * Lưu ý khi sửa: nội dung nằm trong `String.raw`, không được dùng dấu backtick hay cú pháp `${...}`.
 */
export const STITCH_SCRIPT = String.raw`
function createMp4Stitcher() {
  var pending = new Uint8Array(0), moof = null, hasInit = false, sequence = 0, baseSec = 0;
  var timescale = {}, defaultDuration = {}, end = {};

  function u32(b, i) { return b[i] * 16777216 + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]; }
  function put32(b, i, v) { b[i] = (v / 16777216) & 255; b[i + 1] = (v >>> 16) & 255; b[i + 2] = (v >>> 8) & 255; b[i + 3] = v & 255; }
  function typeAt(b, i) { return String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]); }
  function concat(list) {
    var size = 0, at = 0;
    list.forEach(function (a) { size += a.length; });
    var out = new Uint8Array(size);
    list.forEach(function (a) { out.set(a, at); at += a.length; });
    return out;
  }
  function children(b, from, to, visit) {
    var i = from;
    while (i + 8 <= to) {
      var size = u32(b, i);
      if (size < 8 || i + size > to) return;
      visit(typeAt(b, i), i, i + size);
      i += size;
    }
  }

  function readInit(box) {
    children(box, 8, box.length, function (type, s, e) {
      if (type === 'trak') {
        var id = 0, scale = 0;
        children(box, s + 8, e, function (t2, s2, e2) {
          if (t2 === 'tkhd') id = u32(box, s2 + (box[s2 + 8] === 1 ? 28 : 20));
          if (t2 === 'mdia') children(box, s2 + 8, e2, function (t3, s3) {
            if (t3 === 'mdhd') scale = u32(box, s3 + (box[s3 + 8] === 1 ? 28 : 20));
          });
        });
        if (id && scale) timescale[id] = scale;
      }
      if (type === 'mvex') children(box, s + 8, e, function (t2, s2) {
        if (t2 === 'trex') defaultDuration[u32(box, s2 + 12)] = u32(box, s2 + 20);
      });
    });
  }

  function patchTraf(b, from, to) {
    var id = 0, perSample = 0, start = 0, total = 0;
    children(b, from, to, function (type, s) {
      if (type === 'tfhd') {
        var flags = u32(b, s + 8) & 16777215, at = s + 16;
        id = u32(b, s + 12);
        perSample = defaultDuration[id] || 0;
        if (flags & 1) at += 8;
        if (flags & 2) at += 4;
        if (flags & 8) perSample = u32(b, at);
      }
      if (type === 'tfdt') {
        var wide = b[s + 8] === 1;
        var old = wide ? u32(b, s + 12) * 4294967296 + u32(b, s + 16) : u32(b, s + 12);
        start = old + Math.round(baseSec * (timescale[id] || 0));
        if (wide) { put32(b, s + 12, Math.floor(start / 4294967296)); put32(b, s + 16, start % 4294967296); }
        else put32(b, s + 12, start);
      }
      if (type === 'trun') {
        var f = u32(b, s + 8) & 16777215, count = u32(b, s + 12), p = s + 16;
        if (f & 1) p += 4;
        if (f & 4) p += 4;
        var step = (f & 256 ? 4 : 0) + (f & 512 ? 4 : 0) + (f & 1024 ? 4 : 0) + (f & 2048 ? 4 : 0);
        if (f & 256) for (var i = 0; i < count; i++) total += u32(b, p + i * step);
        else total += count * perSample;
      }
    });
    if (id) end[id] = Math.max(end[id] || 0, start + total);
  }

  function patchMoof(b) {
    children(b, 8, b.length, function (type, s, e) {
      if (type === 'mfhd') { sequence += 1; put32(b, s + 12, sequence); }
      if (type === 'traf') patchTraf(b, s + 8, e);
    });
  }

  return {
    /** Gọi trước dữ liệu của một bộ ghi mới (trừ bộ ghi đầu tiên). */
    nextSegment: function () {
      pending = new Uint8Array(0);
      moof = null;
      Object.keys(end).forEach(function (id) {
        if (timescale[id]) baseSec = Math.max(baseSec, end[id] / timescale[id]);
      });
    },
    /** Nhận dữ liệu thô của bộ ghi, trả về phần đã sẵn sàng ghi vào file (chỉ gồm các khối trọn vẹn). */
    push: function (bytes) {
      pending = concat([pending, bytes]);
      var out = [], at = 0;
      while (at + 8 <= pending.length) {
        var size = u32(pending, at);
        if (size === 1) {
          if (at + 16 > pending.length) break;
          size = u32(pending, at + 8) * 4294967296 + u32(pending, at + 12);
        }
        if (size < 8 || at + size > pending.length) break;
        var type = typeAt(pending, at), box = pending.slice(at, at + size);
        at += size;
        if (type === 'ftyp') { if (!hasInit) out.push(box); }
        else if (type === 'moov') { if (!hasInit) { readInit(box); out.push(box); hasInit = true; } }
        else if (type === 'moof') moof = box;
        else if (type === 'mdat') {
          // Chỉ ghi khi đủ cả cặp, để đoạn bị cắt giữa chừng không làm hỏng file.
          if (moof) { patchMoof(moof); out.push(moof, box); moof = null; }
        }
      }
      pending = pending.slice(at);
      return concat(out);
    }
  };
}
`;
