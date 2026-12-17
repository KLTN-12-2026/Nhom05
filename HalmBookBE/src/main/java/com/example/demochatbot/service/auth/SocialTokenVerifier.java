package com.example.demochatbot.service.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.*;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.HexFormat;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Provider credentials are validated before any account/database changes. */
@Service
public class SocialTokenVerifier {
    public record Profile(String provider, String subject, String email, String name, String picture) {}
    private final String googleClientId;
    private final String facebookAppId;
    private final String facebookAppSecret;
    private final RestTemplate http;
    private final JwtDecoder googleDecoder;
    private final JwtDecoder facebookDecoder;
    private static final String GRAPH = "https://graph.facebook.com/v26.0";

    @Autowired
    public SocialTokenVerifier(@Value("${google.client.id:}") String googleClientId,
                               @Value("${facebook.app.id:1559212956245733}") String facebookAppId,
                               @Value("${facebook.app.secret:}") String facebookAppSecret) {
        this(googleClientId, facebookAppId, facebookAppSecret, createHttp(), null, null);
    }

    SocialTokenVerifier(String googleClientId, String facebookAppId, String facebookAppSecret,
                        RestTemplate http, JwtDecoder googleDecoder, JwtDecoder facebookDecoder) {
        this.googleClientId = googleClientId;
        this.facebookAppId = facebookAppId;
        this.facebookAppSecret = facebookAppSecret;
        this.http = http;
        this.googleDecoder = googleDecoder != null ? googleDecoder : decoder("https://www.googleapis.com/oauth2/v3/certs", http);
        this.facebookDecoder = facebookDecoder != null ? facebookDecoder : decoder("https://www.facebook.com/.well-known/oauth/openid/jwks/", http);
    }

    private static RestTemplate createHttp() {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(5000);
        factory.setReadTimeout(5000);
        return new RestTemplate(factory);
    }

    static NimbusJwtDecoder decoder(String jwks, RestTemplate http) {
        var decoder = NimbusJwtDecoder.withJwkSetUri(jwks).restOperations(http).build();
        decoder.setJwtValidator(JwtValidators.createDefault());
        return decoder;
    }

    public Profile google(String token, boolean idToken) {
        configured(googleClientId);
        if (idToken) {
            Jwt jwt = verifiedJwt(googleDecoder, token, googleClientId, Set.of("https://accounts.google.com", "accounts.google.com"));
            require(Boolean.TRUE.equals(jwt.getClaim("email_verified")));
            return googleProfile(jwt.getClaims());
        }
        // Keep the existing web access-token flow, but reject tokens issued to other apps.
        Map<String, Object> info = get(UriComponentsBuilder.fromUriString("https://oauth2.googleapis.com/tokeninfo")
                .queryParam("access_token", token).build().encode().toUriString(), null);
        require(googleClientId.equals(info.get("aud")));
        Map<String, Object> user = get("https://www.googleapis.com/oauth2/v3/userinfo", token);
        require(Boolean.TRUE.equals(user.get("email_verified")));
        return googleProfile(user);
    }

    private Profile googleProfile(Map<String, Object> data) {
        String email = string(data.get("email"));
        require(!email.isBlank() && email.contains("@"));
        String subject = string(data.get("sub"));
        require(!subject.isBlank());
        return new Profile("GOOGLE", subject, email, string(data.get("name")), string(data.get("picture")));
    }

    public Profile facebook(String accessToken, String authenticationToken, String nonce) {
        configured(facebookAppId);
        if (authenticationToken != null && !authenticationToken.isBlank()) {
            require(nonce != null && !nonce.isBlank() && nonce.length() <= 256 && nonce.chars().noneMatch(Character::isWhitespace));
            Jwt jwt = verifiedJwt(facebookDecoder, authenticationToken, facebookAppId, Set.of("https://www.facebook.com"));
            require(nonce.equals(jwt.getClaimAsString("nonce")));
            // Limited Login does not return a Graph API access token.
            return facebookProfile(jwt.getSubject(), jwt.getClaims(), string(jwt.getClaim("picture")));
        }
        configured(facebookAppSecret);
        Map<String, Object> debug = get(UriComponentsBuilder.fromUriString(GRAPH + "/debug_token")
                .queryParam("input_token", accessToken).build().encode().toUriString(), facebookAppId + "|" + facebookAppSecret);
        Map<String, Object> data = object(debug.get("data"));
        require(Boolean.TRUE.equals(data.get("is_valid")) && facebookAppId.equals(data.get("app_id")));
        String subject = string(data.get("user_id"));
        require(!subject.isBlank());
        requireNotExpired(data.get("expires_at"));
        requireNotExpired(data.get("data_access_expires_at"));
        Map<String, Object> user = get(GRAPH + "/me?fields=id,name,email,picture.type(large)&appsecret_proof=" + appSecretProof(accessToken), accessToken);
        require(subject.equals(user.get("id")));
        String picture = string(object(object(user.get("picture")).get("data")).get("url"));
        return facebookProfile(subject, user, picture);
    }

    private Profile facebookProfile(String subject, Map<String, Object> user, String picture) {
        String email = string(user.get("email"));
        if (email.isBlank()) email = subject + "@facebook.halmbook.com";
        return new Profile("FACEBOOK", subject, email, string(user.get("name")), picture);
    }

    private String appSecretProof(String accessToken) {
        try {
            Mac hmac = Mac.getInstance("HmacSHA256");
            hmac.init(new SecretKeySpec(facebookAppSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(hmac.doFinal(accessToken.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 unavailable");
        }
    }

    private Jwt verifiedJwt(JwtDecoder decoder, String token, String audience, Set<String> issuers) {
        try {
            Jwt jwt = decoder.decode(token);
            require(jwt.getSubject() != null && !jwt.getSubject().isBlank());
            require(jwt.getExpiresAt() != null && jwt.getExpiresAt().isAfter(Instant.now()));
            require(jwt.getAudience().contains(audience) && issuers.contains(jwt.getClaimAsString("iss")));
            return jwt;
        } catch (JwtException | IllegalArgumentException e) {
            for (Throwable cause = e; cause != null; cause = cause.getCause()) {
                if (cause instanceof RestClientException) {
                    throw new SocialAuthException(503, "SOCIAL_PROVIDER_UNAVAILABLE", "Chưa lấy được khóa xác thực từ nhà cung cấp. Vui lòng thử lại.");
                }
            }
            throw SocialAuthException.invalid();
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> get(String uri, String bearerToken) {
        try {
            HttpHeaders headers = new HttpHeaders();
            if (bearerToken != null) headers.setBearerAuth(bearerToken);
            Map<String, Object> body = http.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), Map.class).getBody();
            if (body == null) throw SocialAuthException.invalid();
            return body;
        } catch (HttpClientErrorException e) {
            throw SocialAuthException.invalid();
        } catch (RestClientException e) {
            // Do not log provider URLs/exceptions: these may contain credentials.
            throw new SocialAuthException(503, "SOCIAL_PROVIDER_UNAVAILABLE", "Chưa kết nối được dịch vụ xác thực. Vui lòng thử lại.");
        }
    }

    private static void requireNotExpired(Object value) {
        if (value instanceof Number number && number.longValue() != 0) require(number.longValue() > Instant.now().getEpochSecond());
    }
    private static void configured(String value) {
        if (value == null || value.isBlank() || "dummy-id".equals(value))
            throw new SocialAuthException(503, "SOCIAL_CONFIG_MISSING", "BE chưa cấu hình đủ thông tin đăng nhập mạng xã hội.");
    }
    private static void require(boolean condition) { if (!condition) throw SocialAuthException.invalid(); }
    private static String string(Object value) { return value instanceof String s ? s : ""; }
    @SuppressWarnings("unchecked")
    private static Map<String, Object> object(Object value) { return value instanceof Map<?, ?> map ? (Map<String, Object>) map : Map.of(); }
}
