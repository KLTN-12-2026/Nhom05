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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Exercise the real filter chain without contacting the database or external services. */
class AdminRouteSecurityTests {
    private AnnotationConfigWebApplicationContext context;
    private MockMvc mvc;

    @BeforeEach void setup() {
        context = new AnnotationConfigWebApplicationContext();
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
                "/api/home/books", "/api/user/support-tickets"})
        String ok() { return "ok"; }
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
