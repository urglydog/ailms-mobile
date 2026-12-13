/**
 * Chương trình chính của trang giám sát trong WebView: mở camera + micro, ghép "màn hình bài thi | camera" thành một video, đo bằng
 * MediaPipe (chuyển thể từ `fe/hooks/useProctoringVision.ts`) và đo mic (từ trang thi của web).
 *
 * Trang KHÔNG giữ token và không gọi API: mọi vi phạm, khung hình và dữ liệu video được gửi cho app qua `postMessage`
 * (xem `ProctorPageMessage` trong `../messages.ts`). App gọi ngược bằng các hàm `window.pv*`.
 *
 * Lưu ý khi sửa: nội dung nằm trong `String.raw`, không được dùng dấu backtick hay cú pháp `${...}`.
 */
export const MAIN_SCRIPT = String.raw`
(function () {
  var TH = window.PV.thresholds, PATHS = window.PV.paths, REC = window.PV.recording;
  var video = document.getElementById('cam');
  var recCanvas = document.getElementById('rec');
  var recCtx = recCanvas.getContext('2d');
  var overlay = createOverlay(document.getElementById('overlay'), TH);

  var stream = null, recorder = null, recStartedAt = 0, finished = false, screenImg = null, gotChunk = false;
  var overlayCanvas = document.getElementById('overlay');
  // Một canvas duy nhất cho ảnh màn hình: tạo mới liên tục tốn bộ nhớ đồ hoạ, iOS có thể thu hồi phần đang dùng cho AI.
  var screenCanvas = document.createElement('canvas'), screenCtx = screenCanvas.getContext('2d');
  var pip = null;
  // Số đếm để chẩn đoán khi chạy thử.
  var diag = { frames: 0, faces: -1, screens: 0, violations: 0 };
  var chain = Promise.resolve();
  // Mỗi lần rời ứng dụng rồi quay lại là một đoạn ghi mới, được nối tiếp vào cùng một file video.
  var mimeType = null, stitcher = null, segment = 0, segmentStopped = Promise.resolve();
  var cutAt = null, gapMs = 0, resumeToken = 0, resumeStartedAt = 0, lastChunkAt = 0;

  function post(msg) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
  function log(text) { post({ type: 'log', text: String(text) }); }
  // Mốc thời gian tính theo VIDEO (không gồm lúc rời ứng dụng) để người chấm bấm vào vi phạm là tới đúng đoạn.
  function offsetSec() { return recStartedAt ? Math.round(((cutAt || Date.now()) - recStartedAt - gapMs) / 1000) : 0; }
  function postTimeline() { post({ type: 'timeline', gapMs: gapMs, cutSec: cutAt === null ? null : offsetSec() }); }
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function violation(vtype, detail) {
    diag.violations += 1;
    if (!finished) post({ type: 'violation', vtype: vtype, detail: detail, offsetSec: offsetSec() });
  }
  window.onerror = function (message) { log(message); };

  // ───────── Camera + micro ─────────
  function openCamera() {
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: true
    });
  }
  function attach(s) {
    stream = s;
    video.srcObject = s;
    s.getTracks().forEach(function (t) { t.onended = onTrackEnded; });
    return video.play().then(function () { return s; });
  }
  function onTrackEnded() {
    if (finished || document.hidden) return;
    cutRecording('track-ended');
    resumeRecording();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) cutRecording('hidden');
    else resumeRecording();
  });

  // ───────── Ghi hình: màn hình bài thi (trái) + camera (phải) ─────────
  function drawContain(el, w, h, bx, by, bw, bh) {
    if (!w || !h) return;
    var s = Math.min(bw / w, bh / h);
    recCtx.drawImage(el, bx + (bw - w * s) / 2, by + (bh - h * s) / 2, w * s, h * s);
  }
  function drawComposite() {
    recCtx.fillStyle = '#111';
    recCtx.fillRect(0, 0, recCanvas.width, recCanvas.height);
    if (screenImg) drawContain(screenImg, screenImg.width, screenImg.height, 0, 0, REC.screenWidth, REC.height);
    if (video.readyState >= 2) drawContain(video, video.videoWidth, video.videoHeight, REC.screenWidth, 0, REC.cameraWidth, REC.height);
    drawPip();
  }
  // Khung camera nhỏ trên nửa màn hình, đúng chỗ học viên đang đặt (app không chụp được nội dung camera của chính nó).
  function drawPip() {
    if (!screenImg || !pip || video.readyState < 2 || !video.videoWidth) return;
    var s = Math.min(REC.screenWidth / screenImg.width, REC.height / screenImg.height);
    var sw = screenImg.width * s, sh = screenImg.height * s;
    var x = (REC.screenWidth - sw) / 2 + pip.x * sw, y = (REC.height - sh) / 2 + pip.y * sh;
    var w = pip.w * sw, h = pip.h * sh;
    var cover = Math.max(w / video.videoWidth, h / video.videoHeight);
    var cw = w / cover, ch = h / cover;
    recCtx.drawImage(video, (video.videoWidth - cw) / 2, (video.videoHeight - ch) / 2, cw, ch, x, y, w, h);
    if (overlayCanvas.width && overlayCanvas.height) recCtx.drawImage(overlayCanvas, x, y, w, h);
    recCtx.strokeStyle = '#3b82f6';
    recCtx.lineWidth = 2;
    recCtx.strokeRect(x, y, w, h);
  }

  function pickMimeType() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return null;
    var list = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return null;
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var url = String(reader.result);
        // Mime có thể chứa dấu phẩy (codecs=avc1,mp4a) nên phải cắt theo ';base64,'.
        resolve(url.slice(url.indexOf(';base64,') + 8));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // Tạo một bộ ghi mới trên luồng camera hiện có. Trả về false khi máy không ghi hình được.
  function startRecorder(s) {
    var out = recCanvas.captureStream(REC.fps);
    s.getAudioTracks().forEach(function (t) { out.addTrack(t); });
    var next = new MediaRecorder(out, {
      mimeType: mimeType, videoBitsPerSecond: REC.videoBitsPerSecond, audioBitsPerSecond: REC.audioBitsPerSecond
    });
    segment += 1;
    var id = segment;
    if (stitcher && id > 1) chain = chain.then(function () { stitcher.nextSegment(); });
    next.ondataavailable = function (e) {
      // Dữ liệu đến trễ của bộ ghi cũ (sau khi đã có bộ ghi mới) bị bỏ qua để không làm hỏng file.
      if (id !== segment || !e.data || e.data.size === 0) return;
      gotChunk = true;
      lastChunkAt = Date.now();
      var data = e.data;
      // Xử lý tuần tự để các đoạn được ghép đúng thứ tự.
      chain = chain.then(function () {
        if (!stitcher) return data;
        return data.arrayBuffer().then(function (buf) {
          var bytes = stitcher.push(new Uint8Array(buf));
          return bytes.length ? new Blob([bytes], { type: 'video/mp4' }) : null;
        });
      }).then(function (blob) {
        if (blob) return blobToBase64(blob).then(function (b64) { post({ type: 'chunk', data: b64 }); });
      }).catch(function (err) { log('chunk: ' + err); });
    };
    segmentStopped = new Promise(function (resolve) {
      next.onstop = function () {
        resolve();
        // Hệ điều hành tự dừng bộ ghi (không phải do nộp bài): ghi tiếp bằng đoạn mới.
        if (id === segment && !finished && cutAt === null) {
          cutRecording('stopped');
          setTimeout(resumeRecording, 500);
        }
      };
    });
    next.onerror = function (e) { log('recorder: ' + (e && e.error)); };
    next.start(REC.chunkMs);
    recorder = next;
    lastChunkAt = Date.now();
  }

  // Kết thúc đoạn đang ghi (rời ứng dụng hoặc bộ ghi bị hỏng). Chỉ MP4 nối đoạn được; định dạng khác giữ nguyên một bộ ghi.
  function cutRecording(reason, at) {
    if (finished || !stitcher || !recStartedAt || cutAt !== null) return;
    // Lệnh tạm dừng có thể đến trễ (lúc đã quay lại app), khi đó lấy mốc của dữ liệu ghi cuối cùng.
    cutAt = at || Math.min(Date.now(), lastChunkAt + REC.chunkMs);
    log('tam dung ghi: ' + reason);
    postTimeline();
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch (e) { log('stop: ' + e); }
  }

  // Mở lại camera + micro và ghi đoạn mới. Chưa mở được thì thử lại.
  function resumeRecording() {
    if (finished || document.hidden) return;
    if (!stitcher) { video.play().catch(function () {}); return; }
    if (cutAt === null || Date.now() - resumeStartedAt < 8000) return;
    resumeStartedAt = Date.now();
    resumeToken += 1;
    var token = resumeToken;
    if (stream) stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
    stream = null;
    Promise.race([segmentStopped, delay(1500)]).then(openCamera).then(function (s) {
      if (token !== resumeToken || finished) { s.getTracks().forEach(function (t) { t.stop(); }); return null; }
      return attach(s).then(function () {
        if (token !== resumeToken || finished) return;
        startRecorder(s);
        gapMs += Date.now() - cutAt;
        cutAt = null;
        resumeStartedAt = 0;
        postTimeline();
        startAudio(s);
        log('da ghi tiep');
      });
    }).catch(function (e) {
      log('resume: ' + e);
      if (token !== resumeToken) return;
      resumeStartedAt = 0;
      setTimeout(resumeRecording, 2000);
    });
  }

  // Phòng khi hệ điều hành không báo gì: đang mở mà lâu không có dữ liệu ghi thì làm đoạn mới; đang chờ ghi tiếp thì thử lại.
  setInterval(function () {
    if (finished || document.hidden || !recStartedAt) return;
    if (cutAt === null && Date.now() - lastChunkAt > 8000) cutRecording('no-data', lastChunkAt);
    if (cutAt !== null) resumeRecording();
  }, 3000);

  function startRecording(s) {
    mimeType = pickMimeType();
    if (!mimeType || !recCanvas.captureStream) { post({ type: 'fatal', reason: 'recorder-unsupported' }); return false; }
    var mp4 = mimeType.indexOf('mp4') >= 0;
    if (mp4) stitcher = createMp4Stitcher();
    drawComposite();
    setInterval(drawComposite, 1000 / REC.fps);
    post({ type: 'rec-start', ext: mp4 ? 'mp4' : 'webm' });
    startRecorder(s);
    recStartedAt = Date.now();
    setTimeout(function () {
      if (!gotChunk && !finished && !document.hidden) post({ type: 'fatal', reason: 'no-recording-data' });
    }, REC.firstChunkTimeoutMs);
    return true;
  }

  function stopMedia() {
    if (stream) stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
    stream = null;
  }

  // ───────── Micro ─────────
  var audioCtx = null, audioTimer = null, lastVoiceAt = 0, noiseFloor = 0, ambient = null, ambientSamples = [], history = [], loudSince = null;
  function startAudio(s) {
    try {
      if (audioTimer) clearInterval(audioTimer);
      if (audioCtx) audioCtx.close().catch(function () {});
      var tracks = s.getAudioTracks();
      if (tracks.length === 0) return;
      var Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
      audioCtx.resume().catch(function () {});
      var analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(new MediaStream(tracks)).connect(analyser);
      var data = new Uint8Array(analyser.frequencyBinCount);
      audioTimer = setInterval(function () {
        if (finished || audioCtx.state !== 'running') { if (audioCtx.state !== 'running') audioCtx.resume().catch(function () {}); return; }
        analyser.getByteTimeDomainData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) { var v = data[i] - 128; sum += v * v; }
        var rms = Math.sqrt(sum / data.length);
        noiseFloor = nextNoiseFloor(noiseFloor, rms, TH.voiceFloorRise);
        var hasVoice = rms > voiceThreshold(noiseFloor, TH);
        if (hasVoice) lastVoiceAt = Date.now();
        if (ambient === null) {
          ambientSamples.push(rms);
          if (ambientSamples.length >= TH.ambientSamples) ambient = median(ambientSamples);
        }
        history.push(hasVoice);
        if (history.length > TH.voiceHistorySamples) history.shift();
        if (rms > 25) {
          if (loudSince === null) loudSince = Date.now();
          else if (Date.now() - loudSince > 5000) {
            violation('AUDIO_VOICE_DETECTED', 'Phát hiện giọng nói kéo dài bất thường');
            loudSince = null;
          }
        } else loudSince = null;
      }, 500);
    } catch (e) {
      log('audio: ' + e);
    }
  }
  function voiceActive() { return Date.now() - lastVoiceAt < TH.voiceWindowMs; }
  function voiceRatio() {
    if (history.length < TH.voiceHistoryMinSamples) return 0;
    return history.filter(Boolean).length / history.length;
  }

  // ───────── Thị giác (MediaPipe) ─────────
  function startVision() {
    var mod, fileset, landmarker, delegate = 'GPU';
    var interval = TH.landmarkerIntervalMs, degraded = false, errors = 0, costs = [], lastTs = 0;
    var calibrator = createCalibrator(TH.calibrationMs, TH.calibrationMinSamples);
    var lip = createLipTracker(TH);
    var noFace = createSustained(TH.noFaceMs), multiFace = createSustained(TH.multiFaceMs);
    var headTurn = createSustained(TH.headTurnedMs), gazeAway = createSustained(TH.gazeAwayMs);
    var soundOnly = createSustained(TH.soundSustainedMs);
    var gates = {}, soft = null, lastStatus = '';

    function setStatus(next) { if (next !== lastStatus) { lastStatus = next; post({ type: 'status', status: next }); } }
    function emit(vtype, detail, status, now) {
      if (!gates[vtype]) gates[vtype] = createThrottle(TH.emitThrottleMs);
      if (!gates[vtype].allow(now)) return;
      soft = { status: status, until: now + 5000 };
      violation(vtype, detail);
    }
    function escalate() { if (!finished) post({ type: 'escalate' }); }

    function processFrame(res, now) {
      var faces = res.faceLandmarks.length;
      diag.frames += 1;
      diag.faces = faces;
      var info = { faces: res.faceLandmarks, vw: video.videoWidth, vh: video.videoHeight, headReason: null, gazeReason: null, lipMoving: false };
      if (faces !== 1) {
        headTurn.reset(); gazeAway.reset(); lip.reset();
        if (faces === 0) {
          multiFace.reset();
          setStatus('NO_FACE');
          if (noFace.update(true, now)) {
            emit('NO_FACE', 'Không thấy khuôn mặt trong khung hình liên tục (thiết bị đo, chỉ là gợi ý để giảng viên xem lại).', 'NO_FACE', now);
            escalate();
          }
        } else {
          noFace.reset();
          setStatus('MULTIPLE_FACES');
          if (multiFace.update(true, now)) {
            emit('MULTIPLE_FACES', 'Có hơn một khuôn mặt trong khung hình liên tục (thiết bị đo, chỉ là gợi ý để giảng viên xem lại).', 'MULTIPLE_FACES', now);
            escalate();
          }
        }
        overlay.pushFrame(info);
        return;
      }
      noFace.reset(); multiFace.reset();

      var landmarks = res.faceLandmarks[0] || [];
      var bs = blendshapeMap(res.faceBlendshapes[0] && res.faceBlendshapes[0].categories);
      var pose = null, gaze = null;
      try {
        var m = res.facialTransformationMatrixes[0] && res.facialTransformationMatrixes[0].data;
        pose = m ? extractHeadPose(m) : null;
      } catch (e) { log('head-pose: ' + e); }
      try { gaze = computeGazeSample(landmarks, bs); } catch (e) { log('gaze: ' + e); }
      try { lip.push(now, bs.jawOpen || 0); } catch (e) { log('mouth: ' + e); }

      var baseline = calibrator.get() || (pose ? calibrator.add(now, { yaw: pose.yaw, pitch: pose.pitch, gaze: gaze }) : null);
      var turned = false;
      if (baseline && pose) {
        var dYaw = angleDelta(pose.yaw, baseline.yaw), dPitch = angleDelta(pose.pitch, baseline.pitch);
        turned = dYaw > TH.headYawDeg || dPitch > TH.headPitchDeg;
        if (turned) info.headReason = dYaw / TH.headYawDeg >= dPitch / TH.headPitchDeg ? 'turn' : 'tilt';
      }
      if (headTurn.update(turned, now)) escalate();

      // Ánh mắt chỉ xét khi đầu KHÔNG quay (tránh đếm trùng với quay đầu).
      if (baseline && baseline.gaze && gaze && !turned) {
        try {
          var away = isGazeAway(gaze, baseline.gaze, TH);
          if (away) info.gazeReason = gazeDeltas(gaze, baseline.gaze).down >= TH.gazeDownDelta ? 'down' : 'side';
          if (gazeAway.update(away, now)) {
            emit('EYE_GAZE_AWAY', 'Ánh mắt rời khỏi màn hình liên tục trên 3 giây (đo bằng vị trí mống mắt, so với tư thế ngồi lúc bắt đầu bài thi).', 'EYE_AWAY', now);
          }
        } catch (e) { log('gaze-away: ' + e); }
      } else gazeAway.reset();

      try {
        var lipMoving = lip.moving(now);
        info.lipMoving = lipMoving;
        var soundAllowed = ambient !== null && ambient <= TH.ambientNoisyRms;
        if (soundOnly.update(soundAllowed && !lipMoving && voiceRatio() >= TH.soundRatio, now)) {
          emit('SOUND_DETECTED', 'Micro ghi nhận âm thanh kéo dài nhưng không thấy môi học viên mấp máy (có thể có người khác nói hoặc âm thanh được phát gần máy).', 'TALKING', now);
        }
        if (lipMoving) {
          if (voiceActive()) emit('TALKING_DETECTED', 'Môi mấp máy liên tục kèm có giọng nói từ micro.', 'TALKING', now);
          else emit('LIP_MOVEMENT', 'Môi mấp máy liên tục nhưng micro không ghi nhận giọng nói (có thể đang đọc thầm hoặc nói rất nhỏ).', 'TALKING', now);
        }
      } catch (e) { log('talking: ' + e); }

      if (turned) setStatus('HEAD_TURNED');
      else if (soft && now < soft.until) setStatus(soft.status);
      else setStatus('FACE_FOUND');
      overlay.pushFrame(info);
    }

    function createLandmarker(d) {
      return mod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: PATHS.faceLandmarker, delegate: d },
        runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
      });
    }

    function tick() {
      if (finished) return;
      var startedAt = performance.now();
      try {
        if (!document.hidden && video.readyState >= 2 && !video.paused && video.videoWidth > 0) {
          lastTs = Math.max(performance.now(), lastTs + 1);
          var res = landmarker.detectForVideo(video, lastTs);
          errors = 0;
          processFrame(res, Date.now());
          var now = Date.now();
          costs.push({ at: now, ms: performance.now() - startedAt });
          while (costs.length > 0 && costs[0].at < now - TH.slowWindowMs) costs.shift();
          if (!degraded && costs.length >= 10 && costs.reduce(function (s, c) { return s + c.ms; }, 0) / costs.length > TH.slowAvgMs) {
            degraded = true;
            interval = TH.slowIntervalMs;
          }
        }
      } catch (e) {
        errors += 1;
        log('frame: ' + e);
        if (errors >= TH.fatalConsecutiveErrors) {
          if (delegate === 'GPU') {
            errors = 0;
            delegate = 'CPU';
            createLandmarker('CPU').then(function (l) { landmarker = l; lastTs = 0; setTimeout(tick, interval); })
              .catch(function (err) { post({ type: 'vision', state: 'off', reason: String(err) }); });
          } else post({ type: 'vision', state: 'off', reason: 'too-many-frame-errors' });
          return;
        }
      }
      setTimeout(tick, interval);
    }

    // Điện thoại / sách: chạy riêng, thưa hơn; lỗi ở đây không làm hỏng phần còn lại.
    function startObjects() {
      mod.ObjectDetector.createFromOptions(fileset, {
        // Model int8: GPU trả kết quả rỗng nên dùng CPU (giống web).
        baseOptions: { modelAssetPath: PATHS.objectDetector, delegate: 'CPU' },
        runningMode: 'VIDEO', scoreThreshold: TH.objectDetectorFloor, maxResults: 8
      }).then(function (detector) {
        var phoneWindow = createHitWindow(TH.phoneWindowSize), bookWindow = createHitWindow(TH.bookWindowSize), failures = 0;
        function objectTick() {
          if (finished) return;
          try {
            if (!document.hidden && video.readyState >= 2 && !video.paused && video.videoWidth > 0) {
              var out = detector.detectForVideo(video, performance.now());
              var hits = summarizeObjects(out.detections, TH);
              var found = [];
              out.detections.forEach(function (d) {
                var b = d.boundingBox;
                if (!b) return;
                d.categories.forEach(function (c) {
                  var name = String(c.categoryName).trim().toLowerCase();
                  var kind = name === 'cell phone' && c.score >= TH.phoneScore ? 'phone' : name === 'book' && c.score >= TH.bookScore ? 'book' : null;
                  if (kind) found.push({ kind: kind, box: { x: b.originX, y: b.originY, w: b.width, h: b.height } });
                });
              });
              overlay.pushObjects(found, video.videoWidth, video.videoHeight);
              var phones = phoneWindow.push(hits.phone > 0), books = bookWindow.push(hits.book > 0), now = Date.now();
              if (phones >= TH.phoneWindowRequired) {
                emit('PHONE_DETECTED', 'Phát hiện vật giống điện thoại trong khung hình ở ' + phones + '/' + TH.phoneWindowSize + ' lần quét gần nhất (độ tin cậy cao nhất ' + Math.round(hits.phone * 100) + '%).', 'OBJECT', now);
              }
              if (books >= TH.bookWindowRequired) {
                emit('BOOK_DETECTED', 'Phát hiện vật giống sách hoặc tài liệu trong khung hình ở ' + books + '/' + TH.bookWindowSize + ' lần quét gần nhất (độ tin cậy cao nhất ' + Math.round(hits.book * 100) + '%).', 'OBJECT', now);
              }
              failures = 0;
            }
          } catch (e) {
            failures += 1;
            log('objects: ' + e);
            if (failures >= 3) return;
          }
          setTimeout(objectTick, TH.objectIntervalMs);
        }
        setTimeout(objectTick, TH.objectIntervalMs);
      }).catch(function (e) { log('object-model: ' + e); });
    }

    import(PATHS.module).then(function (m) {
      mod = m;
      overlay.setConnections({
        leftEye: m.FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
        rightEye: m.FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
        lips: m.FaceLandmarker.FACE_LANDMARKS_LIPS
      });
      return m.FilesetResolver.forVisionTasks(PATHS.wasm);
    }).then(function (f) {
      fileset = f;
      return createLandmarker('GPU').catch(function () { delegate = 'CPU'; return createLandmarker('CPU'); });
    }).then(function (l) {
      landmarker = l;
      post({ type: 'vision', state: 'ready' });
      setTimeout(tick, interval);
      startObjects();
    }).catch(function (e) {
      post({ type: 'vision', state: 'off', reason: String(e) });
    });
  }

  // ───────── Lệnh từ app ─────────
  window.pvScreen = function (b64) {
    var img = new Image();
    img.onload = function () {
      // Thu nhỏ một lần về đúng cỡ trong video: iPhone gửi ảnh cỡ thật, không để mỗi khung ghi hình phải co ảnh lớn.
      var s = Math.min(1, REC.screenWidth / img.width, REC.height / img.height);
      var w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
      if (screenCanvas.width !== w || screenCanvas.height !== h) {
        screenCanvas.width = w;
        screenCanvas.height = h;
      }
      // Ảnh bị thu nhỏ nhiều lần so với ảnh gốc: làm mịn mức cao để chữ không bị vỡ nét.
      screenCtx.imageSmoothingQuality = 'high';
      screenCtx.drawImage(img, 0, 0, w, h);
      screenImg = screenCanvas;
      diag.screens += 1;
    };
    img.src = 'data:image/jpeg;base64,' + b64;
  };
  window.pvFrameRect = function (x, y, w, h) { pip = { x: x, y: y, w: w, h: h }; };
  window.pvCapture = function () {
    if (finished || video.paused || !video.videoWidth) return;
    var scale = Math.min(1, 640 / video.videoWidth);
    var c = document.createElement('canvas');
    c.width = Math.round(video.videoWidth * scale);
    c.height = Math.round(video.videoHeight * scale);
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
    var url = c.toDataURL('image/jpeg', 0.7);
    overlay.noteFrameSent();
    post({ type: 'frame', data: url.slice(url.indexOf(',') + 1), offsetSec: offsetSec() });
  };
  window.pvMarkRecorded = function () { overlay.markRecorded(); };
  window.pvMarkRecordedParts = function (parts) { overlay.markRecordedParts(parts); };
  window.pvFinish = function () {
    if (finished) return;
    var duration = offsetSec();
    finished = true;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    // Chờ bộ ghi trả nốt dữ liệu rồi mới báo xong.
    Promise.race([segmentStopped, delay(2000)])
      .then(function () { return chain; })
      .then(function () { post({ type: 'rec-done', durationSec: duration }); stopMedia(); });
  };
  window.pvPause = function () { cutRecording('app-background'); };
  window.pvResume = function () { resumeRecording(); };

  setInterval(function () {
    if (finished) return;
    log('chan doan: khung AI=' + diag.frames + ' so mat=' + diag.faces + ' anh man hinh=' + diag.screens +
      ' vi pham da bao=' + diag.violations + ' am thanh=' + (audioCtx ? audioCtx.state : 'chua mo'));
  }, 10000);

  // ───────── Khởi động ─────────
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    post({ type: 'fatal', reason: 'no-getusermedia' });
    return;
  }
  openCamera().then(attach).then(function (s) {
    if (!startRecording(s)) { stopMedia(); return; }
    post({ type: 'camera-ready' });
    startAudio(s);
    startVision();
  }).catch(function (e) {
    post({ type: 'fatal', reason: 'camera: ' + e });
  });
})();
`;
