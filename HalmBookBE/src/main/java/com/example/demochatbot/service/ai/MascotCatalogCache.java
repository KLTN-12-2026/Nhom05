package com.example.demochatbot.service.ai;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.time.Duration;
import java.util.EnumMap;
import java.util.Set;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/** Fixed-size local cache. Never use a reader identifier, question or model response as a cache key. */
@Component
public class MascotCatalogCache implements WebMvcConfigurer {
    enum Topic {
        GUIDE(Duration.ofDays(1)), PACKAGES(Duration.ofMinutes(5)),
        TIERS(Duration.ofMinutes(30)), POPULAR_BOOKS(Duration.ofMinutes(5));

        final long lifetime;
        Topic(Duration ttl) { lifetime = ttl.toNanos(); }
    }

    private static final class Slot {
        private String text;
        private long loadedAt;

        synchronized String get(Topic topic, LongSupplier ticker, Supplier<String> loader) {
            if (text == null || ticker.getAsLong() - loadedAt >= topic.lifetime) {
                String result = loader.get();
                if (result == null || result.isBlank()) return result;
                text = result;
                loadedAt = ticker.getAsLong();
            }
            return text;
        }

        synchronized void clear() { text = null; }
    }

    private final EnumMap<Topic, Slot> slots = new EnumMap<>(Topic.class);
    private final LongSupplier ticker;

    public MascotCatalogCache() { this(System::nanoTime); }

    MascotCatalogCache(LongSupplier ticker) {
        this.ticker = ticker;
        for (Topic topic : Topic.values()) slots.put(topic, new Slot());
    }

    String get(Topic topic, Supplier<String> loader) {
        return slots.get(topic).get(topic, ticker, loader);
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        evictAfterWrite(registry, Topic.PACKAGES, "/api/home/potato/packages", "/api/home/potato/packages/**");
        evictAfterWrite(registry, Topic.TIERS, "/api/admin/commerce-policy");
        evictAfterWrite(registry, Topic.POPULAR_BOOKS, "/api/admin/books", "/api/admin/books/**");
    }

    // Invalidate after the admin endpoint and its transaction have finished.
    private void evictAfterWrite(InterceptorRegistry registry, Topic topic, String... routes) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
                if (ex == null && response.getStatus() / 100 == 2
                        && Set.of("POST", "PUT", "PATCH", "DELETE").contains(request.getMethod())) {
                    slots.get(topic).clear();
                }
            }
        }).addPathPatterns(routes);
    }
}
