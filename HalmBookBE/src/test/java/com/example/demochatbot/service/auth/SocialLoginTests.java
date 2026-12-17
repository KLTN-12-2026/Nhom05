package com.example.demochatbot.service.auth;

import com.example.demochatbot.controller.AuthController;
import com.example.demochatbot.dto.SocialLoginRequest;
import com.example.demochatbot.repository.AccountRepository;
import com.example.demochatbot.repository.CustomerRepository;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.time.Instant;
import java.util.Date;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class SocialLoginTests {
    private final RestTemplate http = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
    private final JwtDecoder google = SocialTokenVerifier.decoder("https://provider.test/google-jwks", http);
    private final JwtDecoder facebook = SocialTokenVerifier.decoder("https://provider.test/facebook-jwks", http);
    private final SocialTokenVerifier verifier = new SocialTokenVerifier("web-client", "fb-app", "server-secret", http, google, facebook);

    private RSAKey key() throws Exception { return new RSAKeyGenerator(2048).keyID("test-key").generate(); }
    private String token(RSAKey key, String issuer, String audience, Instant expires, boolean verified, String nonce) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(issuer).audience(audience).subject("provider-user")
                .issueTime(Date.from(Instant.now().minusSeconds(30))).expirationTime(Date.from(expires))
                .claim("email", "reader@example.com").claim("email_verified", verified).claim("name", "Reader");
        if (nonce != null) claims.claim("nonce", nonce);
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(), claims.build());
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }
    private void jwks(String provider, RSAKey key) {
        server.expect(requestTo("https://provider.test/" + provider + "-jwks"))
                .andRespond(withSuccess(new JWKSet(key.toPublicJWK()).toString(), MediaType.APPLICATION_JSON));
    }
    private void invalid(Runnable action) {
        var error = assertThrows(SocialAuthException.class, action::run);
        assertEquals(401, error.getStatus()); assertEquals("INVALID_SOCIAL_TOKEN", error.getCode());
    }

    @Test void googleSignedIdentityTokenAccepted() throws Exception {
        var key = key(); jwks("google", key);
        var profile = verifier.google(token(key, "https://accounts.google.com", "web-client", Instant.now().plusSeconds(300), true, null), true);
        assertEquals("reader@example.com", profile.email()); assertEquals("provider-user", profile.subject()); server.verify();
    }
    @Test void googleWrongAudienceRejected() throws Exception {
        var key = key(); jwks("google", key);
        String token = token(key, "https://accounts.google.com", "other-app", Instant.now().plusSeconds(300), true, null);
        invalid(() -> verifier.google(token, true));
    }
    @Test void googleUnverifiedEmailRejected() throws Exception {
        var key = key(); jwks("google", key);
        String token = token(key, "https://accounts.google.com", "web-client", Instant.now().plusSeconds(300), false, null);
        invalid(() -> verifier.google(token, true));
    }
    @Test void googleWrongIssuerRejected() throws Exception {
        var key = key(); jwks("google", key);
        String token = token(key, "https://attacker.test", "web-client", Instant.now().plusSeconds(300), true, null);
        invalid(() -> verifier.google(token, true));
    }
    @Test void expiredGoogleTokenRejected() throws Exception {
        var key = key(); jwks("google", key);
        String token = token(key, "https://accounts.google.com", "web-client", Instant.now().minusSeconds(120), true, null);
        invalid(() -> verifier.google(token, true));
    }
    @Test void invalidSignatureRejected() throws Exception {
        var key = key(); jwks("google", key);
        String token = token(key(), "https://accounts.google.com", "web-client", Instant.now().plusSeconds(300), true, null);
        invalid(() -> verifier.google(token, true));
    }
    @Test void webGoogleAccessTokenStillWorksWithAudienceValidation() {
        server.expect(requestTo("https://oauth2.googleapis.com/tokeninfo?access_token=web-access"))
                .andRespond(withSuccess("{\"aud\":\"web-client\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://www.googleapis.com/oauth2/v3/userinfo"))
                .andExpect(header("Authorization", "Bearer web-access"))
                .andRespond(withSuccess("{\"sub\":\"google-user\",\"email\":\"reader@example.com\",\"email_verified\":true}", MediaType.APPLICATION_JSON));
        assertEquals("GOOGLE", verifier.google("web-access", false).provider()); server.verify();
    }
    @Test void webGoogleAccessTokenFromOtherAppRejectedBeforeUserinfo() {
        server.expect(anything()).andRespond(withSuccess("{\"aud\":\"other-app\"}", MediaType.APPLICATION_JSON));
        invalid(() -> verifier.google("web-access", false)); server.verify();
    }
    @Test void facebookAccessTokenValidatedForOurAppAndUser() {
        server.expect(requestTo("https://graph.facebook.com/v26.0/debug_token?input_token=fb-access"))
                .andExpect(header("Authorization", "Bearer fb-app|server-secret"))
                .andRespond(withSuccess("{\"data\":{\"is_valid\":true,\"app_id\":\"fb-app\",\"user_id\":\"fb-user\",\"expires_at\":4102444800}}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://graph.facebook.com/v26.0/me?fields=id,name,email,picture.type(large)&appsecret_proof=83ffb9327f825e575876c23c576d74ae072a57fd684b448e00bca0a6b06f4b12"))
                .andExpect(header("Authorization", "Bearer fb-access"))
                .andRespond(withSuccess("{\"id\":\"fb-user\",\"name\":\"Reader\"}", MediaType.APPLICATION_JSON));
        assertEquals("fb-user@facebook.halmbook.com", verifier.facebook("fb-access", null, null).email()); server.verify();
    }
    @Test void facebookWrongAppRejected() {
        server.expect(anything()).andRespond(withSuccess("{\"data\":{\"is_valid\":true,\"app_id\":\"attacker\",\"user_id\":\"fb-user\"}}", MediaType.APPLICATION_JSON));
        invalid(() -> verifier.facebook("fb-access", null, null));
    }
    @Test void facebookExpiredAccessTokenRejected() {
        server.expect(anything()).andRespond(withSuccess("{\"data\":{\"is_valid\":true,\"app_id\":\"fb-app\",\"user_id\":\"fb-user\",\"expires_at\":1}}", MediaType.APPLICATION_JSON));
        invalid(() -> verifier.facebook("fb-access", null, null));
    }
    @Test void limitedLoginUsesJwksAndNonceWithoutGraphCalls() throws Exception {
        var key = key(); jwks("facebook", key);
        String token = token(key, "https://www.facebook.com", "fb-app", Instant.now().plusSeconds(300), true, "exact-nonce");
        assertEquals("FACEBOOK", verifier.facebook(null, token, "exact-nonce").provider()); server.verify();
    }
    @Test void limitedLoginWrongNonceRejected() throws Exception {
        var key = key(); jwks("facebook", key);
        String token = token(key, "https://www.facebook.com", "fb-app", Instant.now().plusSeconds(300), true, "original-nonce");
        invalid(() -> verifier.facebook(null, token, "wrong-nonce"));
    }
    @Test void missingFacebookSecretIsConfigurationError() {
        var missing = new SocialTokenVerifier("web-client", "fb-app", "", http, google, facebook);
        assertEquals(503, assertThrows(SocialAuthException.class, () -> missing.facebook("access", null, null)).getStatus());
    }
    @Test void providerUnavailableIsNotAccountLocked() {
        server.expect(anything()).andRespond(withServerError());
        assertEquals(503, assertThrows(SocialAuthException.class, () -> verifier.google("access", false)).getStatus());
    }
    @Test void jwksUnavailableIsServiceError() throws Exception {
        server.expect(anything()).andRespond(withServerError());
        String token = token(key(), "https://accounts.google.com", "web-client", Instant.now().plusSeconds(300), true, null);
        assertEquals(503, assertThrows(SocialAuthException.class, () -> verifier.google(token, true)).getStatus());
    }
    @Test void controllerRoutesNewAndLegacyTokensAndPreservesErrorStatuses() {
        var controller = new AuthController(); var service = mock(AuthServiceImpl.class);
        ReflectionTestUtils.setField(controller, "authService", service);
        var empty = new SocialLoginRequest();
        assertEquals(400, controller.authenticateGoogle(empty).getStatusCode().value());
        assertEquals(400, controller.authenticateFacebook(empty).getStatusCode().value());
        var googleReq = new SocialLoginRequest(); googleReq.setIdToken("identity");
        when(service.processGoogleIdToken("identity")).thenThrow(SocialAuthException.invalid());
        assertEquals(401, controller.authenticateGoogle(googleReq).getStatusCode().value());
        googleReq.setToken("ambiguous"); assertEquals(400, controller.authenticateGoogle(googleReq).getStatusCode().value());
        var fb = new SocialLoginRequest(); fb.setToken("access");
        when(service.processFacebookLogin("access")).thenThrow(new SocialAuthException(403, "ACCOUNT_LOCKED", "Locked"));
        assertEquals(403, controller.authenticateFacebook(fb).getStatusCode().value());
        doThrow(new SocialAuthException(503, "SOCIAL_CONFIG_MISSING", "Missing")).when(service).processFacebookLogin("access");
        assertEquals(503, controller.authenticateFacebook(fb).getStatusCode().value());
        fb.setToken(null); fb.setAuthenticationToken("limited");
        assertEquals(400, controller.authenticateFacebook(fb).getStatusCode().value());
        fb.setNonce("nonce"); controller.authenticateFacebook(fb);
        verify(service).processFacebookLimitedLogin("limited", "nonce");
    }
    @Test void invalidCredentialNeverCreatesOrUpdatesAccounts() {
        var service = new AuthServiceImpl(); var tokens = mock(SocialTokenVerifier.class);
        var accounts = mock(AccountRepository.class); var customers = mock(CustomerRepository.class);
        ReflectionTestUtils.setField(service, "socialTokenVerifier", tokens);
        ReflectionTestUtils.setField(service, "accountRepository", accounts);
        ReflectionTestUtils.setField(service, "customerRepository", customers);
        when(tokens.google("forged", true)).thenThrow(SocialAuthException.invalid());
        invalid(() -> service.processGoogleIdToken("forged")); verifyNoInteractions(accounts, customers);
    }
}
