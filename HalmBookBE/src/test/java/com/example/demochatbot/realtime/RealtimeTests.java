package com.example.demochatbot.realtime;

import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.*;
import com.example.demochatbot.service.account.CustomUserDetails;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class RealtimeTests {
    final JwtTokenProvider tokens = mock(JwtTokenProvider.class);
    final TokenBlacklistService blacklist = new TokenBlacklistService();
    final RealtimeHub hub = new RealtimeHub(tokens, blacklist);
    final CommittedChanges events = new CommittedChanges(null, hub);
    final MockMvc mvc = MockMvcBuilders.standaloneSetup(new RealtimeController(hub))
            .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver()).build();

    @AfterEach void done() {
        SecurityContextHolder.clearContext();
        hub.stop();
    }

    MvcResult subscribe(int id, Role role) throws Exception {
        SecurityContextHolder.clearContext();
        var request = get("/api/home/events").param("customerId", "private-1").param("admin", "true");
        if (role != null) {
            Customer customer = new Customer();
            customer.setCustomer_id("private-" + id);
            Account account = new Account();
            account.setRole(role);
            account.setAccount_id(id);
            account.setCustomer(customer);
            var principal = new CustomUserDetails(account);
            var auth = UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.getAuthorities());
            SecurityContextHolder.getContext().setAuthentication(auth);
            when(tokens.validateToken("token-" + id)).thenReturn(true);
            request.header("Authorization", "Bearer token-" + id);
        }
        return mvc.perform(request).andExpect(status().isOk()).andExpect(request().asyncStarted())
                .andExpect(header().string("Cache-Control", "private, no-store, no-transform"))
                .andExpect(content().string("data:ready\n\n")).andReturn();
    }

    private void await(MvcResult stream, String topic) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (System.nanoTime() < end) {
            hub.flush();
            if (stream.getResponse().getContentAsString().contains(topic)) return;
            Thread.sleep(10);
        }
        fail(stream.getResponse().getContentAsString());
    }

    @Test void fanoutSeparatesGuestCustomerAdminAndPlatform() throws Exception {
        var guest = subscribe(0, null);
        var owner = subscribe(1, Role.USER);
        var other = subscribe(2, Role.USER);
        var admin = subscribe(3, Role.ADMIN);
        Customer customer = new Customer();
        customer.setCustomer_id("private-1");
        Orders order = new Orders();
        order.setCustomer(customer);
        events.route(order, null);
        events.route(order, null);
        var ticket = new SupportTicket();
        ticket.setCustomer(customer);
        ticket.setMessage("confidential");
        events.route(ticket, null);
        var record = new Access_Record();
        record.setCustomer(customer);
        events.route(record, null);
        var notification = new Notification();
        notification.setCustomerId("private-1");
        events.route(notification, null);
        var banner = new Banner();
        banner.setPlatform("APP");
        events.route(banner, null);
        events.route(new BookOffer(), null);
        for (var stream : new MvcResult[] {guest, owner, other, admin}) await(stream, "OFFERS");
        String publicOnly = "data:ready\n\ndata:OFFERS\n\n";
        assertEquals(publicOnly, guest.getResponse().getContentAsString());
        assertEquals(publicOnly, other.getResponse().getContentAsString());
        assertEquals("data:ready\n\ndata:OFFERS,WALLET,ACCESS,NOTIFICATIONS,SUPPORT\n\n",
                owner.getResponse().getContentAsString());
        assertEquals("data:ready\n\ndata:OFFERS,SUPPORT,FINANCE,RENTALS,ANALYTICS\n\n",
                admin.getResponse().getContentAsString());
        banner.setPlatform("WEB");
        events.route(banner, null);
        await(guest, "BANNERS");
    }

    @Test void invalidTokenCannotDowngradeAndRevocationStopsDelivery() throws Exception {
        mvc.perform(get("/api/home/events").header("Authorization", "Bearer invalid"))
                .andExpect(status().isUnauthorized());
        var owner = subscribe(1, Role.USER);
        var admin = subscribe(2, Role.ADMIN);
        blacklist.blacklistToken("token-1", null);
        hub.customer("private-1", RealtimeHub.Topic.WALLET);
        hub.account(2);
        await(admin, "ACCOUNT");
        owner.getAsyncResult(2000);
        admin.getAsyncResult(2000);
        assertEquals("data:ready\n\n", owner.getResponse().getContentAsString());
    }

    @Test void hibernateFlushBeforeRollbackDoesNotSendChanges() throws Exception {
        // Real Hibernate commit/rollback callbacks with an in-memory JDBC double. No demo DB.
        var db = mock(DataSource.class);
        var connection = mock(Connection.class);
        var statement = mock(PreparedStatement.class);
        when(db.getConnection()).thenReturn(connection);
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        when(statement.executeUpdate()).thenReturn(1);
        var registry = new StandardServiceRegistryBuilder()
                .applySetting("hibernate.connection.datasource", db)
                .applySetting("hibernate.boot.allow_jdbc_metadata_access", false)
                .applySetting("hibernate.dialect", "org.hibernate.dialect.MySQLDialect")
                .applySetting("hibernate.hbm2ddl.auto", "none").build();
        try (var factory = new MetadataSources(registry).addAnnotatedClass(SiteSetting.class)
                .buildMetadata().buildSessionFactory()) {
            new CommittedChanges(factory, hub).afterSingletonsInstantiated();
            var guest = subscribe(0, null);
            try (var session = factory.openSession()) {
                var tx = session.beginTransaction();
                session.persist(SiteSetting.builder().settingKey("rollback").build());
                session.flush();
                tx.rollback();
            }
            hub.everyone(RealtimeHub.Topic.CATALOG);
            await(guest, "CATALOG");
            assertFalse(guest.getResponse().getContentAsString().contains("SETTINGS"));
            try (var session = factory.openSession()) {
                var tx = session.beginTransaction();
                session.persist(SiteSetting.builder().settingKey("commit").build());
                tx.commit();
                tx = session.beginTransaction();
                await(guest, "SETTINGS");
                session.find(SiteSetting.class, "commit").setSettingValue("updated");
                tx.commit();
                tx = session.beginTransaction();
                session.remove(session.find(SiteSetting.class, "commit"));
                tx.commit();
            }
            verify(connection, atLeastOnce()).commit();
            verify(connection).rollback();
        } finally {
            StandardServiceRegistryBuilder.destroy(registry);
        }
    }
}
