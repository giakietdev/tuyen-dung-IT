import type { Locale } from "@/lib/i18n";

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
  BOT_DETECTED:
    "Không thể xác minh phiên trình duyệt hợp lệ. Vui lòng tải lại trang hoặc tắt tiện ích chặn script rồi thử lại.",
  FAILED_TO_CREATE_USER: "Không thể tạo tài khoản lúc này. Vui lòng thử lại.",
  FAILED_TO_CREATE_SESSION:
    "Không thể khởi tạo phiên đăng nhập lúc này. Vui lòng thử lại.",
  ACCOUNT_SUSPENDED:
    "Tài khoản của bạn đã bị tạm khóa. Vui lòng kiểm tra email hoặc liên hệ bộ phận hỗ trợ.",
  ACCOUNT_INACTIVE: "Tài khoản không còn hoạt động trên hệ thống.",
};

const CODE_TO_EN: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: "Incorrect email or password.",
  INVALID_PASSWORD: "Incorrect password.",
  INVALID_EMAIL: "Invalid email address format.",
  USER_ALREADY_EXISTS:
    "This email is already registered. Please sign in or reset your password.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "This email is already registered. Please use another email or sign in.",
  USER_NOT_FOUND: "No account found for this email address.",
  EMAIL_NOT_VERIFIED:
    "Your email has not been verified yet. Please verify your email before continuing.",
  INVALID_OTP: "Invalid OTP code. Please check and try again.",
  OTP_EXPIRED: "The OTP code has expired. Please request a new code.",
  TOO_MANY_ATTEMPTS:
    "Too many failed attempts. Please request a new OTP code.",
  TOO_MANY_REQUESTS:
    "Too many requests. Please wait a few minutes and try again.",
  PASSWORD_TOO_SHORT: "Password is too short (minimum 8 characters).",
  PASSWORD_TOO_LONG: "Password exceeds the maximum length (128 characters).",
  PROVIDER_NOT_FOUND:
    "This social sign-in provider is currently not enabled on the platform.",
  CREDENTIAL_ACCOUNT_NOT_FOUND:
    "This account does not have a password set yet. Please sign in with Google/GitHub or reset your password.",
  ACCOUNT_NOT_LINKED:
    "This email already exists on VN.ITJobs but is not linked to this sign-in method. Please sign in with email/password and verify your email before linking.",
  "EMAIL_DOESN'T_MATCH":
    "The email on your social account does not match your current VN.ITJobs account email. Please use an account with the same email address.",
  EMAIL_DOESN_T_MATCH:
    "The email on your social account does not match your current VN.ITJobs account email. Please use an account with the same email address.",
  EMAIL_DOES_NOT_MATCH:
    "The email on your social account does not match your current VN.ITJobs account email. Please use an account with the same email address.",
  OAUTH_EMAIL_NOT_VERIFIED:
    "Your social account email is not verified. Please verify your email on Google or GitHub and try again.",
  EMAIL_NOT_FOUND:
    "Could not retrieve an email address from your social account. Please grant email permission and try again.",
  INVALID_ORIGIN:
    "Session origin does not match a valid domain. Please reload the page or open the official app URL.",
  CROSS_SITE_NAVIGATION_LOGIN_BLOCKED:
    "Sign-in request was blocked due to a cross-site navigation check. Please reload the page and try again.",
  FORBIDDEN:
    "Request rejected by security policy. Please reload the page and try again.",
  BOT_DETECTED:
    "Unable to verify your browser session. Please reload the page or disable strict script blockers and try again.",
  FAILED_TO_CREATE_USER: "Unable to create your account right now. Please try again.",
  FAILED_TO_CREATE_SESSION:
    "Unable to start a sign-in session right now. Please try again.",
  ACCOUNT_SUSPENDED:
    "Your account has been suspended. Please check your email or contact support.",
  ACCOUNT_INACTIVE: "This account is no longer active on the platform.",
};

const MESSAGE_PATTERNS_VI: readonly (readonly [RegExp, string])[] = [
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

const MESSAGE_PATTERNS_EN: readonly (readonly [RegExp, string])[] = [
  [/invalid email or password/i, "Incorrect email or password."],
  [/invalid password/i, "Incorrect password."],
  [/invalid email/i, "Invalid email address format."],
  [
    /user already exists/i,
    "This email is already registered. Please sign in or reset your password.",
  ],
  [/user not found/i, "No account found for this email address."],
  [
    /email.*not verified/i,
    "Your email has not been verified yet. Please verify your email before continuing.",
  ],
  [/otp expired/i, "The OTP code has expired. Please request a new code."],
  [/invalid otp/i, "Invalid OTP code. Please check and try again."],
  [
    /too many attempts/i,
    "Too many failed attempts. Please request a new OTP code.",
  ],
  [
    /too many requests|rate limit/i,
    "Too many requests. Please wait a few minutes and try again.",
  ],
  [/password.*too short/i, "Password is too short (minimum 8 characters)."],
  [/password.*too long/i, "Password exceeds the maximum length (128 characters)."],
  [
    /invalid origin|untrusted origin|origin.*not allowed/i,
    "Session origin does not match a valid domain. Please reload the page or open the official app URL.",
  ],
  [
    /csrf|cross[- ]site/i,
    "Security session is invalid or has expired. Please reload the page and try again.",
  ],
  [
    /^forbidden$/i,
    "Request rejected by security policy. Please reload the page and try again.",
  ],
  [
    /account[_ ]not[_ ]linked/i,
    "This email already exists on VN.ITJobs but is not linked to this sign-in method. Please sign in with email/password and verify your email before linking.",
  ],
  [
    /email[_ ](?:doesn'?t|does[_ ]not)[_ ]match/i,
    "The email on your social account does not match your current VN.ITJobs account email. Please use an account with the same email address.",
  ],
  [
    /oauth[_ ]email[_ ]not[_ ]verified/i,
    "Your social account email is not verified. Please verify your email on Google or GitHub and try again.",
  ],
  [
    /provider not found|social.*not.*configured/i,
    "This social sign-in provider is currently not enabled on the platform.",
  ],
  [
    /account.*suspended|account.*banned/i,
    "Your account has been suspended. Please check your email or contact support.",
  ],
  [
    /account.*inactive|no longer active/i,
    "This account is no longer active on the platform.",
  ],
];

const VIETNAMESE_CHAR_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Translates Better Auth error codes and server messages into natural Vietnamese or English.
 */
export function translateAuthError(
  error: AuthErrorLike | null | undefined,
  fallback?: string,
  locale: Locale = "vi"
): string {
  const isEn = locale === "en";
  const resolvedFallback =
    fallback ??
    (isEn
      ? "Something went wrong. Please try again."
      : "Đã có lỗi xảy ra. Vui lòng thử lại.");

  const codeMap = isEn ? CODE_TO_EN : CODE_TO_VI;
  const code = error?.code?.trim().toUpperCase();
  if (code && code in codeMap) {
    return codeMap[code]!;
  }

  const patterns = isEn ? MESSAGE_PATTERNS_EN : MESSAGE_PATTERNS_VI;
  const rawMessage = error?.message?.trim() ?? "";
  if (rawMessage.length > 0) {
    for (const [pattern, localized] of patterns) {
      if (pattern.test(rawMessage)) {
        return localized;
      }
    }
    if (!isEn && VIETNAMESE_CHAR_RE.test(rawMessage)) {
      return rawMessage;
    }
  }

  if (typeof error?.status === "number") {
    if (error.status === 403) {
      return isEn
        ? "Request rejected by security policy. Please reload the page and try again."
        : "Yêu cầu bị từ chối bởi chính sách bảo mật. Vui lòng tải lại trang và thử lại.";
    }
    if (error.status >= 500) {
      return isEn
        ? "The authentication server is experiencing issues. Please try again later."
        : "Máy chủ xác thực đang gặp sự cố. Vui lòng thử lại sau.";
    }
  }

  return resolvedFallback;
}
