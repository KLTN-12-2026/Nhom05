package com.example.demochatbot.realtime;

import com.example.demochatbot.config.JwtAuthenticationFilter;
import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.config.SecurityConfig;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.Account;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.model.Orders;
import com.example.demochatbot.repository.AccountRepository;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.Filter;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.test.context.support.TestPropertySourceUtils;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;
import java.util.EnumSet;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RealtimeHttpTests {
    @Configuration
    @EnableWebSecurity
    @EnableWebMvc
    @Import({SecurityConfig.class, RealtimeController.class, RealtimeHub.class, TokenBlacklistService.class})
    static class LocalConfig {
        @Bean AccountRepository accounts() {
            var repo = mock(AccountRepository.class);
            for (Role role : Role.values()) {
                var account = new Account();
                account.setAccount_id(role.ordinal() + 1);
                account.setUsername(role.name());
                account.setRole(role);
                var customer = new Customer();
                customer.setCustomer_id(role.name());
                account.setCustomer(customer);
                when(repo.findByUsername(role.name())).thenReturn(Optional.of(account));
            }
            return repo;
        }

        @Bean JwtTokenProvider tokens() { return new JwtTokenProvider(); }

        @Bean JwtAuthenticationFilter jwtFilter(JwtTokenProvider tokens, UserDetailsService details,
                                                 TokenBlacklistService blacklist) {
            return new JwtAuthenticationFilter(tokens, details, blacklist);
        }
    }

    // Real HTTP and the application's security chain. All data and identities are local test doubles.
    @Test void twoBrowsersReceiveDifferentChangesOverHttp(@TempDir Path temp) throws Exception {
        Tomcat server = new Tomcat();
        server.setBaseDir(temp.toString());
        server.setPort(0);
        server.getConnector().setProperty("address", "127.0.0.1");
        var app = server.addContext("", temp.toString());
        var spring = new AnnotationConfigWebApplicationContext();
        TestPropertySourceUtils.addInlinedPropertiesToEnvironment(spring,
                "jwt.secret=" + java.util.UUID.randomUUID().toString().repeat(2), "jwt.expiration=60000");
        spring.register(LocalConfig.class);
        app.addServletContainerInitializer((classes, servlet) -> {
            spring.setServletContext(servlet);
            spring.refresh();
            var security = servlet.addFilter("security", spring.getBean("springSecurityFilterChain", Filter.class));
            security.setAsyncSupported(true);
            security.addMappingForUrlPatterns(EnumSet.of(DispatcherType.REQUEST), false, "/*");
            var dispatcher = servlet.addServlet("mvc", new DispatcherServlet(spring));
            dispatcher.setAsyncSupported(true);
            dispatcher.addMapping("/");
        }, null);
        try {
            server.start();
            var uri = URI.create("http://127.0.0.1:" + server.getConnector().getLocalPort() + "/api/home/events");
            var tokens = spring.getBean(JwtTokenProvider.class);
            try (var client = HttpClient.newHttpClient();
                 var user = open(client, uri, tokens.generateToken("USER", "USER"));
                 var admin = open(client, uri, tokens.generateToken("ADMIN", "ADMIN"))) {
                assertEquals("data:ready", next(user));
                assertEquals("data:ready", next(admin));
                var hub = spring.getBean(RealtimeHub.class);
                var order = new Orders();
                order.setCustomer(spring.getBean(AccountRepository.class).findByUsername("USER").orElseThrow().getCustomer());
                long sent = System.nanoTime();
                new CommittedChanges(null, hub).route(order, null);
                assertEquals("data:WALLET", next(user));
                assertEquals("data:FINANCE,ANALYTICS", next(admin));
                System.out.println("SSE HTTP fanout ms = " + TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - sent));
                hub.everyone(RealtimeHub.Topic.BANNERS);
                assertEquals("data:BANNERS", next(user));
                assertEquals("data:BANNERS", next(admin));
            }
        } finally {
            spring.close();
            server.stop();
            server.destroy();
        }
    }

    private static InputStream open(HttpClient client, URI uri, String token) throws Exception {
        var request = HttpRequest.newBuilder(uri).header("Authorization", "Bearer " + token)
                .header("Accept", "text/event-stream").timeout(Duration.ofSeconds(8)).build();
        var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
        assertEquals(200, response.statusCode());
        assertTrue(response.headers().firstValue("content-type").orElse("").startsWith("text/event-stream"));
        return response.body();
    }

    private static String next(InputStream stream) throws Exception {
        var executor = Executors.newVirtualThreadPerTaskExecutor();
        try {
            return executor.submit(() -> {
                var line = new StringBuilder();
                for (int c; (c = stream.read()) != -1;) {
                    if (c == '\n' && line.length() > 0) break;
                    if (c != '\r' && c != '\n') line.append((char) c);
                }
                return line.toString();
            }).get(3, TimeUnit.SECONDS);
        } finally {
            executor.shutdownNow();
        }
    }
}
