package com.example.demochatbot.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import static org.junit.jupiter.api.Assertions.*;

class StartupChecksTests {
    @Test void explicitOriginsOnlyInProductionAndNoChangeToLanDevelopment() {
        var security = new SecurityConfig(null);
        var env = new MockEnvironment();
        var request = new org.springframework.mock.web.MockHttpServletRequest("GET", "/api/home/books");
        assertNotNull(security.corsConfigurationSource(env).getCorsConfiguration(request).checkOrigin("http://192.168.1.5:5173"));
        env.setActiveProfiles("production");
        var config = security.corsConfigurationSource(env).getCorsConfiguration(request);
        assertNull(config.checkOrigin("https://untrusted.invalid"));
        assertEquals("https://localhost:5173", config.checkOrigin("https://localhost:5173"));
        env.setProperty("HALM_ALLOWED_ORIGINS", "*");
        assertThrows(IllegalStateException.class, () -> security.corsConfigurationSource(env));
    }

    @Test void invalidKeysAndMissingProductionSettingsStopStartup() {
        MockEnvironment env = new MockEnvironment().withProperty("jwt.secret", "short");
        assertThrows(IllegalStateException.class, () -> StartupChecks.validate(env));
        env.setProperty("jwt.secret", "a".repeat(64));
        StartupChecks.validate(env);
        env.setActiveProfiles("prod");
        assertThrows(IllegalStateException.class, () -> StartupChecks.validate(env));
        for (String key : new String[]{"spring.datasource.username", "spring.datasource.password",
                "spring.rabbitmq.username", "spring.rabbitmq.password", "halm.uploads.dir", "DB_URL"}) {
            env.setProperty(key, "test-only");
        }
        env.setProperty("spring.jpa.hibernate.ddl-auto", "validate");
        env.setProperty("halm.initialization.enabled", "false");
        StartupChecks.validate(env);
        env.setProperty("spring.jpa.hibernate.ddl-auto", "update");
        assertThrows(IllegalStateException.class, () -> StartupChecks.validate(env));
    }
}
