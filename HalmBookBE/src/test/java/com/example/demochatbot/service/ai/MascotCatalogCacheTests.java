package com.example.demochatbot.service.ai;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.handler.MappedInterceptor;
import org.springframework.web.util.ServletRequestPathUtils;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static com.example.demochatbot.service.ai.MascotCatalogCache.Topic;
import static org.junit.jupiter.api.Assertions.*;

class MascotCatalogCacheTests {
    private final AtomicLong clock = new AtomicLong();
    private final MascotCatalogCache cache = new MascotCatalogCache(clock::get);

    @Test void entriesExpireIndependentlyAndFailuresAreNotCached() {
        assertThrows(IllegalStateException.class, () -> cache.get(Topic.TIERS, () -> {
            throw new IllegalStateException("service unavailable");
        }));
        for (Topic topic : Topic.values()) assertEquals("initial", cache.get(topic, () -> "initial"));

        clock.set(Duration.ofMinutes(5).toNanos());
        assertEquals("changed", cache.get(Topic.PACKAGES, () -> "changed"));
        assertEquals("changed", cache.get(Topic.POPULAR_BOOKS, () -> "changed"));
        assertEquals("initial", cache.get(Topic.TIERS, () -> "changed"));
        clock.set(Duration.ofMinutes(30).toNanos());
        assertEquals("changed", cache.get(Topic.TIERS, () -> "changed"));
        assertEquals("initial", cache.get(Topic.GUIDE, () -> "changed"));
        clock.set(Duration.ofHours(24).toNanos());
        assertEquals("changed", cache.get(Topic.GUIDE, () -> "changed"));
    }

    private static class Routes extends InterceptorRegistry {
        void complete(String method, String path, int status) throws Exception {
            var request = new MockHttpServletRequest(method, path);
            ServletRequestPathUtils.parseAndCache(request);
            var response = new MockHttpServletResponse();
            response.setStatus(status);
            for (var registered : getInterceptors()) {
                var interceptor = (MappedInterceptor) registered;
                if (interceptor.matches(request)) interceptor.afterCompletion(request, response, this, null);
            }
        }
    }

    @Test void onlySuccessfulCatalogWritesInvalidateTheirOwnEntries() throws Exception {
        var routes = new Routes();
        cache.addInterceptors(routes);
        for (Topic topic : Topic.values()) cache.get(topic, () -> "initial");
        routes.complete("GET", "/api/home/potato/packages", 200);
        routes.complete("PUT", "/api/home/potato/packages/1", 403);
        routes.complete("POST", "/api/home/potato/topup", 200);
        assertEquals("initial", cache.get(Topic.PACKAGES, () -> "unexpected"));
        routes.complete("POST", "/api/home/potato/packages", 201);
        assertEquals("created", cache.get(Topic.PACKAGES, () -> "created"));
        routes.complete("PUT", "/api/home/potato/packages/1", 200);
        assertEquals("updated", cache.get(Topic.PACKAGES, () -> "updated"));
        assertEquals("initial", cache.get(Topic.TIERS, () -> "unexpected"));
        routes.complete("PUT", "/api/admin/commerce-policy", 200);
        assertEquals("changed", cache.get(Topic.TIERS, () -> "changed"));
        assertEquals("initial", cache.get(Topic.POPULAR_BOOKS, () -> "unexpected"));
        routes.complete("DELETE", "/api/admin/books/1", 204);
        assertEquals("changed", cache.get(Topic.POPULAR_BOOKS, () -> "changed"));
        assertEquals("initial", cache.get(Topic.GUIDE, () -> "unexpected"));
    }
}
