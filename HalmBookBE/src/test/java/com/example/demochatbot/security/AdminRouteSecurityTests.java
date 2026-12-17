package com.example.demochatbot.security;

import com.example.demochatbot.config.JwtAuthenticationFilter;
import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.config.SecurityConfig;
import com.example.demochatbot.repository.AccountRepository;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.mockito.Mockito.mock;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Exercise the real filter chain without contacting the database or external services. */
class AdminRouteSecurityTests {
    private AnnotationConfigWebApplicationContext context;
    private MockMvc mvc;

    @BeforeEach void setup() {
        context = new AnnotationConfigWebApplicationContext();
        context.getEnvironment().setActiveProfiles("production");
        context.setServletContext(new MockServletContext());
        context.register(TestConfig.class);
        context.refresh();
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @AfterEach void cleanup() { if (context != null) context.close(); }

    @Configuration
    @EnableWebSecurity
    @EnableWebMvc
    @Import(SecurityConfig.class)
    static class TestConfig {
        @Bean AccountRepository accounts() { return mock(AccountRepository.class); }
        @Bean JwtAuthenticationFilter jwtFilter() {
            return new JwtAuthenticationFilter(mock(JwtTokenProvider.class), mock(UserDetailsService.class), mock(TokenBlacklistService.class));
        }
        @Bean ProbeEndpoints endpoints() { return new ProbeEndpoints(); }
    }

    @RestController
    static class ProbeEndpoints {
        @RequestMapping({"/api/admin/analytics", "/api/admin/analytics/revenue", "/api/admin/support-tickets",
                "/api/admin/support-tickets/7/reply", "/api/home/books/book/read-url", "/api/home/books/book/content",
                "/api/home/books", "/api/user/support-tickets", "/api/home/potato/topup",
                "/api/home/potato/momo/create", "/api/home/potato/momo/status/1", "/api/home/potato/momo/ipn"})
        String ok() { return "ok"; }
    }

    @Test void productionCorsChecksPreflightAndAuthenticationErrors() throws Exception {
        String origin = "https://localhost:5173";
        String path = "/api/admin/analytics";
        mvc.perform(options(path).header("Origin", origin).header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isOk()).andExpect(header().string("Access-Control-Allow-Origin", origin));
        mvc.perform(get(path).header("Origin", origin))
                .andExpect(status().isUnauthorized()).andExpect(header().string("Access-Control-Allow-Origin", origin));
        mvc.perform(get(path).header("Origin", "https://untrusted.invalid"))
                .andExpect(status().isForbidden()).andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
    }

    @Test void momoIsClosedEvenToAdminsButManualTopupStillWorks() throws Exception {
        String prefix = "/api/home/potato/";
        mvc.perform(post(prefix + "momo/ipn")).andExpect(status().isUnauthorized());
        for (String role : new String[]{"USER", "ADMIN"}) {
            var actor = user("staff").roles(role);
            mvc.perform(post(prefix + "momo/create").with(actor)).andExpect(status().isForbidden());
            mvc.perform(get(prefix + "momo/status/1").with(actor)).andExpect(status().isForbidden());
            mvc.perform(post(prefix + "momo/ipn").with(actor)).andExpect(status().isForbidden());
            mvc.perform(post(prefix + "topup").with(actor)).andExpect(status().isOk());
        }
    }

    @Test void adminReportsAndTicketsRequireAnAdminForReadsAndWrites() throws Exception {
        for (String path : new String[]{"/api/admin/analytics", "/api/admin/analytics/revenue", "/api/admin/support-tickets"}) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).with(user("reader").roles("USER"))).andExpect(status().isForbidden());
            mvc.perform(get(path).with(user("admin").roles("ADMIN"))).andExpect(status().isOk());
        }
        String reply = "/api/admin/support-tickets/7/reply";
        mvc.perform(post(reply)).andExpect(status().isUnauthorized());
        mvc.perform(post(reply).with(user("reader").roles("USER"))).andExpect(status().isForbidden());
        mvc.perform(post(reply).with(user("admin").roles("ADMIN"))).andExpect(status().isOk());
    }

    @Test void readingRoutesRequireLoginWhileCatalogAndGuestSupportStayPublic() throws Exception {
        for (String path : new String[]{"/api/home/books/book/read-url", "/api/home/books/book/content"}) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).with(user("reader").roles("USER"))).andExpect(status().isOk());
        }
        mvc.perform(get("/api/home/books")).andExpect(status().isOk());
        mvc.perform(post("/api/user/support-tickets")).andExpect(status().isOk());
    }
}
