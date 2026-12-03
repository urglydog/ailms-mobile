import { PROCTORING_THRESHOLDS, RECORDING, VISION_PATHS } from '@/lib/proctoring/config';

import { LOGIC_SCRIPT } from './logicScript';
import { MAIN_SCRIPT } from './mainScript';
import { OVERLAY_SCRIPT } from './overlayScript';
import { STITCH_SCRIPT } from './stitchScript';

/** Trang HTML giám sát thi nhúng trong app (nạp bằng WebView với `baseUrl` là web LinguaLearn để tải được model/wasm cùng nguồn). */
export function buildProctorHtml(): string {
  const config = JSON.stringify({ thresholds: PROCTORING_THRESHOLDS, paths: VISION_PATHS, recording: RECORDING });
  const width = RECORDING.screenWidth + RECORDING.cameraWidth;
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">',
    '<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:#000}',
    '#cam,#overlay{position:absolute;left:0;top:0;width:100%;height:100%}#cam{object-fit:cover}',
    // Canvas ghi hình phải nằm trong trang (ẩn ngoài khung nhìn) thì WebKit mới lấy được luồng ổn định.
    '#rec{position:fixed;left:-9999px;top:0;opacity:0}</style></head><body>',
    '<video id="cam" autoplay muted playsinline></video><canvas id="overlay"></canvas>',
    `<canvas id="rec" width="${width}" height="${RECORDING.height}"></canvas>`,
    `<script>window.PV=${config};</script>`,
    `<script>${LOGIC_SCRIPT}\n${OVERLAY_SCRIPT}\n${STITCH_SCRIPT}\n${MAIN_SCRIPT}</script>`,
    '</body></html>',
  ].join('');
}
