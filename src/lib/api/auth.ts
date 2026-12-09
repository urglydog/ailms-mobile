import { ApiError, api, clearTokens, setTokens } from '@/lib/api/client';
import type {
  ForgotPasswordRequest,
  GoogleMobileExchangeRequest,
  LoginRequest,
  MessageResponse,
  RegisterRequest,
  ResetPasswordRequest,
  TokenResponse,
  VerifyOtpRequest,
} from '@/types/auth';

/**
 * Tài khoản Giảng viên/Quản trị bật xác thực hai bước (TOTP): BE không cấp token ngay mà đòi thêm mã 6 số. App di động
 * chưa có màn nhập mã nên báo rõ cách xử lý thay vì lưu token rỗng và treo ở trạng thái "đã đăng nhập".
 */
async function acceptTokens(tokens: TokenResponse): Promise<TokenResponse> {
  if (tokens.mfaRequired || !tokens.accessToken) {
    throw new ApiError({
      type: 'about:blank',
      title: 'MFA_REQUIRED',
      status: 401,
      detail: 'Tài khoản của bạn đang bật xác thực hai bước, nhưng ứng dụng di động chưa hỗ trợ bước này. Vui lòng đăng nhập trên trình duyệt web.',
      instance: '',
      code: 'MFA_REQUIRED',
      timestamp: '',
    });
  }
  await setTokens(tokens.accessToken, tokens.refreshToken);
  return tokens;
}

export const authApi = {
  async login(data: LoginRequest): Promise<TokenResponse> {
    return acceptTokens(await api.post<TokenResponse>('/api/v1/auth/login', data));
  },

  /** Best-effort — lỗi (mất mạng, token đã hết hạn) không nên chặn việc đăng xuất phía client. */
  async logout(refreshToken: string): Promise<void> {
    try {
      await api.post('/api/v1/auth/logout', { refreshToken });
    } catch {
      // best-effort, xem docblock
    }
    await clearTokens();
  },

  /** Bước 1/2 đăng ký — chưa tạo tài khoản thật, chỉ gửi OTP về email. */
  register(data: RegisterRequest): Promise<MessageResponse> {
    return api.post<MessageResponse>('/api/v1/auth/register', data);
  },

  /** Bước 2/2 — xác thực OTP mới thật sự tạo tài khoản. Không trả token, vẫn phải đăng nhập lại. */
  verifyOtp(data: VerifyOtpRequest): Promise<MessageResponse> {
    return api.post<MessageResponse>('/api/v1/auth/register/verify', data);
  },

  forgotPassword(data: ForgotPasswordRequest): Promise<MessageResponse> {
    return api.post<MessageResponse>('/api/v1/auth/forgot-password', data);
  },

  /** Khớp bản Web — đặt lại mật khẩu xong BE trả token luôn (tự đăng nhập), không cần quay lại màn login. */
  async resetPassword(data: ResetPasswordRequest): Promise<TokenResponse> {
    return acceptTokens(await api.post<TokenResponse>('/api/v1/auth/reset-password', data));
  },

  /**
   * Bước cuối đăng nhập Google trên mobile — đổi mã dùng-1-lần (app nhận được sau khi
   * `signInWithGoogle` mở trình duyệt xong) lấy JWT thật. Xem `lib/auth/googleAuth.ts`.
   */
  async exchangeGoogleCode(data: GoogleMobileExchangeRequest): Promise<TokenResponse> {
    return acceptTokens(await api.post<TokenResponse>('/api/v1/auth/oauth/google/mobile-exchange', data));
  },
};
