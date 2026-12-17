package com.example.demochatbot.service.auth;

public class SocialAuthException extends RuntimeException {
    private final int status;
    private final String code;

    public SocialAuthException(int status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public int getStatus() { return status; }
    public String getCode() { return code; }

    public static SocialAuthException invalid() {
        return new SocialAuthException(401, "INVALID_SOCIAL_TOKEN", "Mã đăng nhập không hợp lệ hoặc đã hết hạn.");
    }
}
