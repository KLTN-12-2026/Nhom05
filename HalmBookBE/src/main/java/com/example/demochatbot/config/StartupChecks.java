package com.example.demochatbot.config;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

/** Check settings before creating the datasource, ORM or startup runners. */
@Configuration(proxyBeanMethods = false)
public class StartupChecks {
    @Bean
    static BeanFactoryPostProcessor verifySettings(Environment env) {
        return ignored -> validate(env);
    }

    static void validate(Environment env) {
        String secret = env.getProperty("jwt.secret", "");
        if (secret.isBlank() || secret.getBytes(StandardCharsets.UTF_8).length < 64) {
            throw new IllegalStateException("JWT_SECRET must contain at least 64 random bytes for HS512.");
        }
        if (!env.matchesProfiles("prod", "production")) return;
        for (String key : List.of("spring.datasource.username", "spring.datasource.password",
                "spring.rabbitmq.username", "spring.rabbitmq.password", "halm.uploads.dir")) {
            if (env.getProperty(key, "").isBlank()) {
                throw new IllegalStateException("Missing production setting: " + key);
            }
        }
        if (env.getProperty("DB_URL", "").isBlank() && env.getProperty("SPRING_DATASOURCE_URL", "").isBlank()) {
            throw new IllegalStateException("Production requires DB_URL or SPRING_DATASOURCE_URL.");
        }
        if (!"validate".equals(env.getProperty("spring.jpa.hibernate.ddl-auto"))
                || env.getProperty("halm.initialization.enabled", Boolean.class, true)
                || env.getProperty("halm.demo.seed-enabled", Boolean.class, false)) {
            throw new IllegalStateException("Disable schema changes and sample data in production.");
        }
    }
}
