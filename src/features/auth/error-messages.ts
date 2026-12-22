export interface AuthErrorLike {
  code?: string | null;
  message?: string | null;
  status?: number | null;
}

const CODE_TO_VI: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: "Email hoặc mật khẩu không chính xác.",
  INVALID_PASSWORD: "Mật khẩu không chính xác.",
  INVALID_EMAIL: "Địa chỉ email không đúng định dạng.",
  USER_ALREADY_EXISTS:
    "Email này đã được đăng ký. Vui lòng đăng nhập hoặc đặt lại mật khẩu.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "Email này đã được đăng ký. Vui lòng dùng email khác hoặc đăng nhập.",
  USER_NOT_FOUND: "Không tìm thấy tài khoản tương ứng với email này.",
  EMAIL_NOT_VERIFIED:
    "Email chưa được xác thực. Vui lòng xác thực email trước khi tiếp tục.",
  INVALID_OTP: "Mã OTP không chính xác. Vui lòng kiểm tra lại.",
  OTP_EXPIRED: "Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.",
  TOO_MANY_ATTEMPTS:
    "Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã OTP mới.",
  TOO_MANY_REQUESTS:
    "Bạn thao tác quá nhanh. Vui lòng đợi ít phút rồi thử lại.",
  PASSWORD_TOO_SHORT: "Mật khẩu quá ngắn (tối thiểu 8 ký tự).",
  PASSWORD_TOO_LONG: "Mật khẩu vượt quá độ dài cho phép (tối đa 128 ký tự).",
  PROVIDER_NOT_FOUND:
    "Phương thức đăng nhập mạng xã hội này hiện chưa được kích hoạt trên hệ thống.",
  CREDENTIAL_ACCOUNT_NOT_FOUND:
    "Tài khoản này chưa thiết lập mật khẩu. Vui lòng đăng nhập bằng Google/GitHub hoặc đặt lại mật khẩu.",
  ACCOUNT_NOT_LINKED:
    "Email này đã tồn tại trên VN.ITJobs nhưng chưa được liên kết với phương thức đăng nhập này. Vui lòng đăng nhập bằng email/mật khẩu và xác thực email trước khi liên kết.",
  "EMAIL_DOESN'T_MATCH":
    "Email trên tài khoản mạng xã hội không khớp với email tài khoản VN.ITJobs hiện tại. Vui lòng dùng tài khoản có cùng địa chỉ email.",
  EMAIL_DOESN_T_MATCH:
    "Email trên tài khoản mạng xã hội không khớp với email tài khoản VN.ITJobs hiện tại. Vui lòng dùng tài khoản có cùng địa chỉ email.",
  EMAIL_DOES_NOT_MATCH:
    "Email trên tài khoản mạng xã hội không khớp với email tài khoản VN.ITJobs hiện tại. Vui lòng dùng tài khoản có cùng địa chỉ email.",
  OAUTH_EMAIL_NOT_VERIFIED:
    "Email trên tài khoản mạng xã hội chưa được xác thực. Vui lòng xác thực email trên Google hoặc GitHub rồi thử lại.",
  EMAIL_NOT_FOUND:
    "Không thể lấy địa chỉ email từ tài khoản mạng xã hội. Vui lòng cấp quyền đọc email và thử lại.",
  INVALID_ORIGIN:
    "Phiên truy cập không khớp tên miền hợp lệ. Vui lòng tải lại trang hoặc truy cập đúng địa chỉ ứng dụng.",
  CROSS_SITE_NAVIGATION_LOGIN_BLOCKED:
    "Yêu cầu đăng nhập bị chặn do khác nguồn truy cập. Vui lòng tải lại trang và thử lại.",
  FORBIDDEN:
    "Yêu cầu bị từ chối bởi chính sách bảo mật. Vui lòng tải lại trang và thử lại.",
  FAILED_TO_CREATE_USER: "Không thể tạo tài khoản lúc này. Vui lòng thử lại.",
  FAILED_TO_CREATE_SESSION:
    "Không thể khởi tạo phiên đăng nhập lúc này. Vui lòng thử lại.",
  ACCOUNT_SUSPENDED:
    "Tài khoản của bạn đã bị tạm khóa. Vui lòng kiểm tra email hoặc liên hệ bộ phận hỗ trợ.",
  ACCOUNT_INACTIVE: "Tài khoản không còn hoạt động trên hệ thống.",
};

const MESSAGE_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/invalid email or password/i, "Email hoặc mật khẩu không chính xác."],
  [/invalid password/i, "Mật khẩu không chính xác."],
  [/invalid email/i, "Địa chỉ email không đúng định dạng."],
  [
    /user already exists/i,
    "Email này đã được đăng ký. Vui lòng đăng nhập hoặc đặt lại mật khẩu.",
  ],
  [/user not found/i, "Không tìm thấy tài khoản tương ứng với email này."],
  [
    /email.*not verified/i,
    "Email chưa được xác thực. Vui lòng xác thực email trước khi tiếp tục.",
  ],
  [/otp expired/i, "Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới."],
  [/invalid otp/i, "Mã OTP không chính xác. Vui lòng kiểm tra lại."],
  [
    /too many attempts/i,
    "Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã OTP mới.",
  ],
  [
    /too many requests|rate limit/i,
    "Bạn thao tác quá nhanh. Vui lòng đợi ít phút rồi thử lại.",
  ],
  [/password.*too short/i, "Mật khẩu quá ngắn (tối thiểu 8 ký tự)."],
  [/password.*too long/i, "Mật khẩu vượt quá độ dài cho phép (tối đa 128 ký tự)."],
  [
    /invalid origin|untrusted origin|origin.*not allowed/i,
    "Phiên truy cập không khớp tên miền hợp lệ. Vui lòng tải lại trang hoặc truy cập đúng địa chỉ ứng dụng.",
  ],
  [
    /csrf|cross[- ]site/i,
    "Phiên bảo mật không hợp lệ hoặc đã hết hạn. Vui lòng tải lại trang và thử lại.",
  ],
  [
    /^forbidden$/i,
    "Yêu cầu bị từ chối bởi chính sách bảo mật. Vui lòng tải lại trang và thử lại.",
  ],
  [
    /account[_ ]not[_ ]linked/i,
    "Email này đã tồn tại trên VN.ITJobs nhưng chưa được liên kết với phương thức đăng nhập này. Vui lòng đăng nhập bằng email/mật khẩu và xác thực email trước khi liên kết.",
  ],
  [
    /email[_ ](?:doesn'?t|does[_ ]not)[_ ]match/i,
    "Email trên tài khoản mạng xã hội không khớp với email tài khoản VN.ITJobs hiện tại. Vui lòng dùng tài khoản có cùng địa chỉ email.",
  ],
  [
    /oauth[_ ]email[_ ]not[_ ]verified/i,
    "Email trên tài khoản mạng xã hội chưa được xác thực. Vui lòng xác thực email trên Google hoặc GitHub rồi thử lại.",
  ],
  [
    /provider not found|social.*not.*configured/i,
    "Phương thức đăng nhập mạng xã hội này hiện chưa được kích hoạt trên hệ thống.",
  ],
  [
    /account.*suspended|account.*banned/i,
    "Tài khoản của bạn đã bị tạm khóa. Vui lòng kiểm tra email hoặc liên hệ bộ phận hỗ trợ.",
  ],
  [
    /account.*inactive|no longer active/i,
    "Tài khoản không còn hoạt động trên hệ thống.",
  ],
];

const VIETNAMESE_CHAR_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Translates Better Auth error codes and English server messages into natural Vietnamese.
 */
export function translateAuthError(
  error: AuthErrorLike | null | undefined,
  fallback = "Đã có lỗi xảy ra. Vui lòng thử lại."
): string {
  const code = error?.code?.trim().toUpperCase();
  if (code && code in CODE_TO_VI) {
    return CODE_TO_VI[code]!;
  }

  const rawMessage = error?.message?.trim() ?? "";
  if (rawMessage.length > 0) {
    for (const [pattern, localized] of MESSAGE_PATTERNS) {
      if (pattern.test(rawMessage)) {
        return localized;
      }
    }
    if (VIETNAMESE_CHAR_RE.test(rawMessage)) {
      return rawMessage;
    }
  }

  if (typeof error?.status === "number") {
    if (error.status === 403) {
      return "Yêu cầu bị từ chối bởi chính sách bảo mật. Vui lòng tải lại trang và thử lại.";
    }
    if (error.status >= 500) {
      return "Máy chủ xác thực đang gặp sự cố. Vui lòng thử lại sau.";
    }
  }

  return fallback;
}
