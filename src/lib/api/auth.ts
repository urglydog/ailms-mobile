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

/** BE đòi thêm mã xác thực hai bước (TOTP): mang theo mã tạm `mfaToken` để màn đăng nhập hiện bước nhập mã. */
export class MfaRequiredError extends Error {
  readonly mfaToken: string;

  constructor(mfaToken: string) {
    super('MFA_REQUIRED');
    this.name = 'MfaRequiredError';
    this.mfaToken = mfaToken;
  }
}

/**
 * Tài khoản Giảng viên/Quản trị bật xác thực hai bước: BE không cấp token ngay mà trả `mfaRequired` + `mfaToken`.
 * Khi đó ném `MfaRequiredError` để màn đăng nhập chuyển sang bước nhập mã (không lưu token rỗng).
 */
async function acceptTokens(tokens: TokenResponse): Promise<TokenResponse> {
  if (tokens.mfaRequired && tokens.mfaToken) {
    throw new MfaRequiredError(tokens.mfaToken);
  }
  if (!tokens.accessToken) {
    throw new ApiError({
      type: 'about:blank',
      title: 'NO_TOKEN',
      status: 401,
      detail: 'Không đăng nhập được, vui lòng thử lại.',
      instance: '',
      code: 'NO_TOKEN',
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

  /** Bước đăng nhập thứ hai: mã tạm từ `MfaRequiredError` + mã 6 số hoặc mã khôi phục. Thành công thì lưu token. */
  async verifyMfa(data: { mfaToken: string; code: string }): Promise<TokenResponse> {
    return acceptTokens(await api.post<TokenResponse>('/api/v1/auth/mfa/verify', data));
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
