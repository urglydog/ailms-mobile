/**
 * Hỗ trợ xem Live ngay trong app: trang `/live/{id}` của web chạy trong WebView (xem `components/live/LiveViewer.tsx`).
 *
 * Quy tắc về token:
 * - Chỉ đưa access token (sống 15 phút) vào trang, KHÔNG bao giờ đưa refresh token. Trang web vì thế không thể tự làm mới
 *   hay đăng xuất phiên của app; app làm mới rồi nạp lại.
 * - Chỉ ghi token khi trang đang đứng đúng địa chỉ web của LinguaLearn.
 */
import { WEB_URL } from '@/lib/webUrl';

export function livePath(sessionId: number): string {
  return `/live/${sessionId}`;
}

/** Đường dẫn (bỏ query/hash) nếu `url` thuộc web LinguaLearn, ngược lại `null`. */
export function webPathOf(url: string): string | null {
  if (!url.startsWith(`${WEB_URL}/`)) return null;
  const path = url.slice(WEB_URL.length).split(/[?#]/)[0] ?? '';
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

/** Ghi (hoặc xoá, khi là khách) access token vào `localStorage` của trang. */
export function tokenScript(token: string | null): string {
  const write = token
    ? `localStorage.setItem('accessToken', ${JSON.stringify(token)});`
    : `localStorage.removeItem('accessToken');`;
  return `if (location.origin === ${JSON.stringify(WEB_URL)}) { localStorage.removeItem('refreshToken'); ${write} } true;`;
}

/** Chạy trước mã của trang: nạp token và báo cho app khi trang tự chuyển sang đường dẫn khác (điều hướng phía client). */
export function beforeLoadScript(sessionId: number, token: string | null): string {
  return `${tokenScript(token)}
(function () {
  var allowed = ${JSON.stringify(livePath(sessionId))};
  function check() {
    var path = location.pathname.replace(/\\/$/, '');
    if (path !== allowed) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'left', path: path }));
  }
  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function () {
      var result = original.apply(this, arguments);
      check();
      return result;
    };
  });
  window.addEventListener('popstate', check);
})();
true;`;
}

/**
 * Chạy sau khi trang tải xong: ẩn thanh menu, chân trang và khung chat của web (app đã có thanh tiêu đề riêng).
 * Phòng trường hợp máy Android không kịp chạy mã nạp token trước trang: thiếu token thì ghi rồi tải lại một lần.
 */
export function afterLoadScript(token: string | null): string {
  return `(function () {
  var style = document.createElement('style');
  style.textContent = 'div:has(> #main-content) > :not(#main-content) { display: none !important; }';
  document.head.appendChild(style);
  if (location.origin === ${JSON.stringify(WEB_URL)} && localStorage.getItem('accessToken') !== ${JSON.stringify(token)}) {
    ${tokenScript(token)}
    location.reload();
  }
})();
true;`;
}
