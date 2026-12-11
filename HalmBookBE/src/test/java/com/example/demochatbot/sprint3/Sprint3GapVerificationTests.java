package com.example.demochatbot.sprint3;

import com.example.demochatbot.config.JwtAuthenticationFilter;
import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.config.SecurityConfig;
import com.example.demochatbot.controller.*;
import com.example.demochatbot.dto.ResetPasswordRequest;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.account.CustomUserDetails;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.data.CloudinaryService;
import com.example.demochatbot.service.email.EmailService;
import com.example.demochatbot.service.mission.MissionService;
import com.example.demochatbot.service.order.OrderService;
import com.example.demochatbot.service.order.RentalPricing;
import com.example.demochatbot.service.policy.CommercePolicyService;
import com.example.demochatbot.service.tier.TierService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@DisplayName("Sprint 3 Gap Verification Suite (S3-M01 .. S3-M07)")
class Sprint3GapVerificationTests {

    private static final String TEST_SECRET = "HalmBookSecretKeyForJwtTokenProviderUnitTestingMustBeAtLeast512BitsLongForHS512AlgorithmSecurityCompliance2026";

    private static Customer makeCustomer(int accountId, String cid, String name, int balance) {
        Customer c = new Customer();
        c.setCustomer_id(cid);
        c.setCustomerName(name);
        c.setEmail(cid.toLowerCase() + "@halm.test");
        c.setPhoneNumber("090000" + accountId);
        c.setPotatoBalance(balance);
        c.setTotalPotatoEarned(balance);
        Account acc = new Account();
        acc.setAccount_id(accountId);
        acc.setUsername(c.getEmail());
        acc.setPassword("hashed");
        acc.setRole(Role.USER);
        acc.setStatus("ACTIVE");
        c.setAccount(acc);
        return c;
    }

    private static void setAuth(int id, Role role) {
        Account acc = new Account();
        acc.setAccount_id(id);
        acc.setUsername("user_" + id + "@halm.test");
        acc.setPassword("x");
        acc.setRole(role);
        acc.setStatus("ACTIVE");
        CustomUserDetails details = new CustomUserDetails(acc);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(details, null, details.getAuthorities())
        );
    }

    @AfterEach
    void cleanup() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("S3-M01: Analytics periods, date boundaries, zero denominator safety, and revenue separation")
    @SuppressWarnings("unchecked")
    void s3M01_analyticsPeriodsBoundariesZeroAndRole() {
        AnalyticsAdminController ctrl = new AnalyticsAdminController();
        OrdersRepository ordersRepo = mock(OrdersRepository.class);
        AccessRecordRepository accessRepo = mock(AccessRecordRepository.class);
        BookRepository bookRepo = mock(BookRepository.class);
        CustomerRepository customerRepo = mock(CustomerRepository.class);

        ReflectionTestUtils.setField(ctrl, "ordersRepository", ordersRepo);
        ReflectionTestUtils.setField(ctrl, "accessRecordRepository", accessRepo);
        ReflectionTestUtils.setField(ctrl, "bookRepository", bookRepo);
        ReflectionTestUtils.setField(ctrl, "customerRepository", customerRepo);

        LocalDate today = LocalDate.now(MissionService.ZONE);
        Customer cust = makeCustomer(1, "C00001", "Reader One", 120);

        // Today APPROVED VND topup (50k)
        Orders todayApproved = new Orders();
        todayApproved.setOrders_id(1);
        todayApproved.setCustomer(cust);
        todayApproved.setOrderType("TOPUP_POTATO");
        todayApproved.setPaymentCurrency("VND");
        todayApproved.setPayment_status("APPROVED");
        todayApproved.setTotal_amount(50000);
        todayApproved.setOrder_date(today.atTime(10, 0));

        // Yesterday APPROVED VND topup (100k) -> excluded from 1d, included in 7d
        Orders yesterdayApproved = new Orders();
        yesterdayApproved.setOrders_id(2);
        yesterdayApproved.setCustomer(cust);
        yesterdayApproved.setOrderType("TOPUP_POTATO");
        yesterdayApproved.setPaymentCurrency("VND");
        yesterdayApproved.setPayment_status("PAID");
        yesterdayApproved.setTotal_amount(100000);
        yesterdayApproved.setOrder_date(today.minusDays(1).atTime(23, 59));

        // Pending VND topup (999k) & Book POTATO order (25) -> MUST NOT count as revenue
        Orders pendingTopup = new Orders();
        pendingTopup.setOrders_id(3);
        pendingTopup.setCustomer(cust);
        pendingTopup.setOrderType("TOPUP_POTATO");
        pendingTopup.setPaymentCurrency("VND");
        pendingTopup.setPayment_status("PENDING");
        pendingTopup.setTotal_amount(999000);
        pendingTopup.setOrder_date(today.atTime(12, 0));

        Orders bookOrder = new Orders();
        bookOrder.setOrders_id(4);
        bookOrder.setCustomer(cust);
        bookOrder.setOrderType("RENT_BOOK");
        bookOrder.setPaymentCurrency("POTATO");
        bookOrder.setPayment_status("PAID");
        bookOrder.setTotal_amount(25);
        bookOrder.setOrder_date(today.atTime(13, 0));

        when(ordersRepo.findAll()).thenReturn(List.of(todayApproved, yesterdayApproved, pendingTopup, bookOrder));
        when(accessRepo.findAll()).thenReturn(List.of());
        when(bookRepo.findAll()).thenReturn(List.of());
        when(customerRepo.findAll()).thenReturn(List.of(cust));

        ResponseStatusException badPeriod = assertThrows(ResponseStatusException.class, () -> ctrl.getAnalyticsOverview("invalid"));
        assertEquals(HttpStatus.BAD_REQUEST, badPeriod.getStatusCode());

        Map<String, Object> d1 = (Map<String, Object>) ctrl.getDashboardOverview("1d").getBody();
        assertNotNull(d1);
        Map<String, Object> stats1 = (Map<String, Object>) d1.get("stats");
        assertEquals(150000.0, (double) stats1.get("totalRevenue")); // all-time approved VND only (excludes pending 999k & book 25)
        Map<String, Object> rev1d = (Map<String, Object>) ((Map<String, Object>) d1.get("charts")).get("revenueChart");
        assertEquals(List.of(0.05), rev1d.get("revenue")); // only today's 50k in 1d bucket (in millions)

        Map<String, Object> ov7d = (Map<String, Object>) ctrl.getAnalyticsOverview("7d").getBody();
        assertNotNull(ov7d);
        Map<String, Object> cards7d = (Map<String, Object>) ov7d.get("summaryCards");
        assertEquals("—", cards7d.get("revenueGrowth")); // previous window 0 -> safe dash, no NaN/Infinity
        assertEquals(120L, cards7d.get("circulatingPotatoes"));

        // Empty DB zero denominator safety across all periods
        when(ordersRepo.findAll()).thenReturn(List.of());
        when(customerRepo.findAll()).thenReturn(List.of());
        for (String p : List.of("1d", "7d", "month", "quarter", "year")) {
            Map<String, Object> res = (Map<String, Object>) ctrl.getDashboardOverview(p).getBody();
            assertNotNull(res);
            assertFalse(res.toString().contains("NaN"));
            assertFalse(res.toString().contains("Infinity"));
        }
    }

    @Configuration
    @EnableWebSecurity
    @EnableWebMvc
    @Import(SecurityConfig.class)
    static class SecurityProbeConfig {
        @Bean
        AccountRepository accounts() {
            return mock(AccountRepository.class);
        }

        @Bean
        static org.springframework.context.support.PropertySourcesPlaceholderConfigurer pspc() {
            return new org.springframework.context.support.PropertySourcesPlaceholderConfigurer();
        }

        @Bean
        JwtTokenProvider jwtProvider() {
            return new JwtTokenProvider();
        }

        @Bean
        TokenBlacklistService blacklist() {
            return new TokenBlacklistService();
        }

        @Bean
        JwtAuthenticationFilter jwtFilter(JwtTokenProvider provider, UserDetailsService uds, TokenBlacklistService bl) {
            return new JwtAuthenticationFilter(provider, uds, bl);
        }

        @Bean
        ProbeController probeController() {
            return new ProbeController();
        }
    }

    @RestController
    static class ProbeController {
        @RequestMapping({
                "/api/admin/support-tickets",
                "/api/admin/analytics/dashboard",
                "/api/admin/finance/summary",
                "/api/admin/promotions",
                "/api/promotions",
                "/api/home/customer/info"
        })
        String ok() {
            return "ok";
        }
    }

    @Test
    @DisplayName("S3-M02 & S3-M04-F10: Real JWT filter role checks, legacy /api/promotions alias, mid-session downgrade, and deleted account JWT")
    void s3M02_securityChainAndDeletedOrDowngradedJwt() throws Exception {
        AnnotationConfigWebApplicationContext ctx = new AnnotationConfigWebApplicationContext();
        ctx.setServletContext(new MockServletContext());
        ctx.getEnvironment().getPropertySources().addFirst(
                new org.springframework.mock.env.MockPropertySource()
                        .withProperty("jwt.secret", TEST_SECRET)
                        .withProperty("jwt.expiration", "3600000")
        );
        ctx.register(SecurityProbeConfig.class);
        ctx.refresh();
        try {
            MockMvc mvc = MockMvcBuilders.webAppContextSetup(ctx).apply(springSecurity()).build();
            AccountRepository accounts = ctx.getBean(AccountRepository.class);
            JwtTokenProvider jwt = ctx.getBean(JwtTokenProvider.class);

            Account adminAcc = new Account();
            adminAcc.setAccount_id(10);
            adminAcc.setUsername("admin@halm.test");
            adminAcc.setPassword("x");
            adminAcc.setRole(Role.ADMIN);
            adminAcc.setStatus("ACTIVE");

            Account userAcc = new Account();
            userAcc.setAccount_id(11);
            userAcc.setUsername("reader@halm.test");
            userAcc.setPassword("x");
            userAcc.setRole(Role.USER);
            userAcc.setStatus("ACTIVE");

            when(accounts.findByUsername("admin@halm.test")).thenReturn(Optional.of(adminAcc));
            when(accounts.findByUsername("reader@halm.test")).thenReturn(Optional.of(userAcc));
            when(accounts.findByUsername("deleted@halm.test")).thenReturn(Optional.empty());

            String adminJwt = jwt.generateToken("admin@halm.test", "ROLE_ADMIN");
            String userJwt = jwt.generateToken("reader@halm.test", "ROLE_USER");
            String deletedJwt = jwt.generateToken("deleted@halm.test", "ROLE_USER");

            // S3-M02-F05 FIXED: /api/admin/support-tickets strictly blocks Guest(401) & USER(403), allows ADMIN(200)
            for (String adminPath : List.of("/api/admin/support-tickets", "/api/admin/analytics/dashboard", "/api/admin/finance/summary", "/api/admin/promotions")) {
                mvc.perform(get(adminPath)).andExpect(status().isUnauthorized());
                mvc.perform(get(adminPath).header("Authorization", "Bearer " + userJwt)).andExpect(status().isForbidden());
                mvc.perform(get(adminPath).header("Authorization", "Bearer " + adminJwt)).andExpect(status().isOk());
            }

            // S3-M02-F11 FIXED: /api/promotions strictly blocks Guest(401) & USER(403), allows ADMIN(200)
            mvc.perform(get("/api/promotions")).andExpect(status().isUnauthorized());
            mvc.perform(get("/api/promotions").header("Authorization", "Bearer " + userJwt)).andExpect(status().isForbidden());
            mvc.perform(get("/api/promotions").header("Authorization", "Bearer " + adminJwt)).andExpect(status().isOk());

            // S3-M02-F08: Tampered/forged JWT rejected
            mvc.perform(get("/api/home/customer/info").header("Authorization", "Bearer " + userJwt + "tamper"))
                    .andExpect(status().isUnauthorized());

            // S3-M04-F10: Deleted account JWT never restores identity
            mvc.perform(get("/api/home/customer/info").header("Authorization", "Bearer " + deletedJwt))
                    .andExpect(status().isUnauthorized());

            // S3-M02-F13: Role downgraded in DB mid-session -> existing admin JWT immediately gets 403
            adminAcc.setRole(Role.USER);
            mvc.perform(get("/api/admin/analytics/dashboard").header("Authorization", "Bearer " + adminJwt))
                    .andExpect(status().isForbidden());
        } finally {
            ctx.close();
        }
    }

    @Test
    @DisplayName("S3-M03: Ownership / IDOR guards for music delete, notifications, and gift history")
    void s3M03_ownershipAndIdorGuards() {
        CustomerService cs = mock(CustomerService.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        CustomerMusicRepository cmr = mock(CustomerMusicRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);

        UserFeaturesController ctrl = new UserFeaturesController(
                cs, mock(OrderService.class), mock(CloudinaryService.class),
                cr, mock(AccessRecordRepository.class), mock(UserMissionClaimRepository.class),
                nr, mock(FavoriteBookRepository.class), mock(PotatoTransactionRepository.class),
                mock(BookRepository.class), mock(TierService.class), cmr,
                mock(CustomerVoucherRepository.class), bgr, mock(PromotionRepository.class)
        );

        Customer ownerA = makeCustomer(1, "C00001", "Owner A", 50);
        Customer attackerB = makeCustomer(2, "C00002", "Attacker B", 50);

        CustomerMusic musicA = new CustomerMusic();
        musicA.setId(99);
        musicA.setCustomer(ownerA);
        musicA.setTitle("Track A");

        Notification notifA = Notification.builder().notificationId(88L).customerId("C00001").title("Private").isRead(false).build();

        when(cs.getCurrentAccountId()).thenReturn(2);
        when(cr.findCustomerById(2)).thenReturn(attackerB);
        when(cmr.findByIdAndCustomerId(99, "C00001")).thenReturn(Optional.of(musicA));
        when(cmr.findByIdAndCustomerId(99, "C00002")).thenReturn(Optional.empty());
        when(nr.findByNotificationIdAndCustomerId(88L, "C00001")).thenReturn(Optional.of(notifA));
        when(nr.findByNotificationIdAndCustomerId(88L, "C00002")).thenReturn(Optional.empty());

        setAuth(2, Role.USER);
        ResponseEntity<?> delRes = ctrl.deleteCustomerMusic(99);
        assertEquals(404, delRes.getStatusCode().value());
        verify(cmr, never()).delete(any());

        ResponseEntity<?> notifRes = ctrl.markNotificationAsRead(88L);
        assertEquals(404, notifRes.getStatusCode().value());
        assertFalse(notifA.getIsRead());

        // Gifts sent/received strictly keyed to authenticated customer
        when(bgr.findBySenderCustomerId("C00002")).thenReturn(List.of());
        ResponseEntity<?> sentRes = ctrl.getGiftsSent();
        assertEquals(200, sentRes.getStatusCode().value());
        verify(bgr).findBySenderCustomerId("C00002");
        verify(bgr, never()).findBySenderCustomerId("C00001");
    }

    @Test
    @DisplayName("S3-M04-F01..F11: OTP valid reset, wrong/expired/cross-email rejection, and one-time reuse block")
    void s3M04_otpLifecycleValidation() {
        AccountRepository accRepo = mock(AccountRepository.class);
        CustomerRepository custRepo = mock(CustomerRepository.class);
        EmailService emailSvc = mock(EmailService.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        PasswordController ctrl = new PasswordController();
        ReflectionTestUtils.setField(ctrl, "accountRepository", accRepo);
        ReflectionTestUtils.setField(ctrl, "customerRepository", custRepo);
        ReflectionTestUtils.setField(ctrl, "emailService", emailSvc);
        ReflectionTestUtils.setField(ctrl, "passwordEncoder", encoder);

        Customer custA = makeCustomer(1, "C00001", "Alice", 0);
        String oldHash = encoder.encode("OldPass@123");
        custA.getAccount().setPassword(oldHash);
        custA.getAccount().setOtpCode("123456");
        custA.getAccount().setOtpExpiration(LocalDateTime.now().plusMinutes(5));

        Customer custB = makeCustomer(2, "C00002", "Bob", 0);
        String bobHash = encoder.encode("BobPass@123");
        custB.getAccount().setPassword(bobHash);
        custB.getAccount().setOtpCode("654321");
        custB.getAccount().setOtpExpiration(LocalDateTime.now().plusMinutes(5));

        when(custRepo.findByEmail("c00001@halm.test")).thenReturn(Optional.of(custA));
        when(custRepo.findByEmail("c00002@halm.test")).thenReturn(Optional.of(custB));

        // Wrong OTP -> 400 & password unchanged
        ResetPasswordRequest wrongOtp = new ResetPasswordRequest();
        wrongOtp.setEmail("c00001@halm.test");
        wrongOtp.setOtp("000000");
        wrongOtp.setNewPassword("NewPass@999");
        assertEquals(400, ctrl.resetPassword(wrongOtp).getStatusCode().value());
        assertTrue(encoder.matches("OldPass@123", custA.getAccount().getPassword()));

        // Cross-email OTP (Bob's OTP for Alice) -> 400
        ResetPasswordRequest crossOtp = new ResetPasswordRequest();
        crossOtp.setEmail("c00001@halm.test");
        crossOtp.setOtp("654321");
        crossOtp.setNewPassword("NewPass@999");
        assertEquals(400, ctrl.resetPassword(crossOtp).getStatusCode().value());

        // Expired OTP -> 400
        custB.getAccount().setOtpExpiration(LocalDateTime.now().minusSeconds(5));
        ResetPasswordRequest expiredReq = new ResetPasswordRequest();
        expiredReq.setEmail("c00002@halm.test");
        expiredReq.setOtp("654321");
        expiredReq.setNewPassword("NewPass@999");
        assertEquals(400, ctrl.resetPassword(expiredReq).getStatusCode().value());
        assertTrue(encoder.matches("BobPass@123", custB.getAccount().getPassword()));

        // Valid OTP within 5 min -> 200, password changed, OTP cleared
        ResetPasswordRequest okReq = new ResetPasswordRequest();
        okReq.setEmail("c00001@halm.test");
        okReq.setOtp("123456");
        okReq.setNewPassword("NewPass@999");
        assertEquals(200, ctrl.resetPassword(okReq).getStatusCode().value());
        assertTrue(encoder.matches("NewPass@999", custA.getAccount().getPassword()));
        assertNull(custA.getAccount().getOtpCode());

        // Reuse cleared OTP -> 400
        assertEquals(400, ctrl.resetPassword(okReq).getStatusCode().value());
    }

    @Test
    @DisplayName("S3-M05 & S3-M06-F09: Admin wallet adjust guards and BookGift server-enforced price")
    void s3M05_s3M06_adminAdjustAndGiftSpoofedPrice() {
        CustomerAdminController adminCtrl = new CustomerAdminController();
        CustomerRepository custRepo = mock(CustomerRepository.class);
        PotatoTransactionRepository txRepo = mock(PotatoTransactionRepository.class);
        ReflectionTestUtils.setField(adminCtrl, "customerRepository", custRepo);
        ReflectionTestUtils.setField(adminCtrl, "potatoTransactionRepository", txRepo);

        Customer sender = makeCustomer(1, "C00001", "Sender", 50);
        when(custRepo.findById("C00001")).thenReturn(Optional.of(sender));

        // Zero adjust & negative overdraft rejected
        assertEquals(400, adminCtrl.adjustPotato("C00001", Map.of("amount", 0)).getStatusCode().value());
        assertEquals(400, adminCtrl.adjustPotato("C00001", Map.of("amount", -51, "reason", "Overdraft")).getStatusCode().value());
        assertEquals(50, sender.getPotatoBalance());

        // Valid admin adjust (+15)
        assertEquals(200, adminCtrl.adjustPotato("C00001", Map.of("amount", 15, "reason", "Compensation")).getStatusCode().value());
        assertEquals(65, sender.getPotatoBalance());
        verify(txRepo, times(1)).save(argThat(tx -> tx.getAmount() == 15 && tx.getBalanceAfter() == 65));

        // S3-M06-F09: Gift book ignores spoofed potatoPrice=1 in body; charges server RentalPricing ("30" = 25)
        CustomerService cs = mock(CustomerService.class);
        BookRepository br = mock(BookRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        UserFeaturesController ufCtrl = new UserFeaturesController(
                cs, mock(OrderService.class), mock(CloudinaryService.class),
                custRepo, arr, mock(UserMissionClaimRepository.class),
                nr, mock(FavoriteBookRepository.class), txRepo,
                br, mock(TierService.class), mock(CustomerMusicRepository.class),
                mock(CustomerVoucherRepository.class), bgr, mock(PromotionRepository.class)
        );

        Customer receiver = makeCustomer(2, "C00002", "Receiver", 0);
        Book book = new Book();
        book.setBook_id("B0001");
        book.setBookName("Doraemon");
        book.setRent_price(40.0);

        when(cs.getCurrentAccountId()).thenReturn(1);
        when(custRepo.findCustomerById(1)).thenReturn(sender);
        when(br.findById("B0001")).thenReturn(Optional.of(book));
        when(custRepo.findByIdentifier("C00002")).thenReturn(List.of(receiver));
        when(arr.findByCustomerIdAndBookId("C00002", "B0001")).thenReturn(Optional.empty());
        when(bgr.save(any(BookGift.class))).thenAnswer(inv -> {
            BookGift g = inv.getArgument(0);
            g.setGiftId(77L);
            return g;
        });

        int expectedPrice = (int) Math.round(RentalPricing.price("30", book)); // 25
        Map<String, Object> giftBody = new HashMap<>();
        giftBody.put("recipientIdentifier", "C00002");
        giftBody.put("planKey", "30");
        giftBody.put("potatoPrice", 1); // Spoofed client price!
        giftBody.put("message", "Happy reading");

        ResponseEntity<?> giftRes = ufCtrl.giftBookToRecipient("B0001", giftBody);
        assertEquals(200, giftRes.getStatusCode().value());
        assertEquals(65 - expectedPrice, sender.getPotatoBalance());
        verify(txRepo).save(argThat(tx -> "GIFT_BOOK".equals(tx.getType()) && tx.getAmount() == -expectedPrice));
        verify(arr).save(any(Access_Record.class));
    }

    @Test
    @DisplayName("S3-M07-F05 & F10: Duplicate rental rejection returns 409 without double refund; stale policy revision returns 409")
    void s3M07_duplicateRefundAndPolicyRevisionConflict() {
        BookRentalAdminController rentalAdmin = new BookRentalAdminController();
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        OrderItemRepository oir = mock(OrderItemRepository.class);
        PotatoTransactionRepository txRepo = mock(PotatoTransactionRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        EntityManager em = mock(EntityManager.class);

        ReflectionTestUtils.setField(rentalAdmin, "accessRecordRepository", arr);
        ReflectionTestUtils.setField(rentalAdmin, "customerRepository", cr);
        ReflectionTestUtils.setField(rentalAdmin, "orderItemRepository", oir);
        ReflectionTestUtils.setField(rentalAdmin, "potatoTransactionRepository", txRepo);
        ReflectionTestUtils.setField(rentalAdmin, "notificationRepository", nr);
        ReflectionTestUtils.setField(rentalAdmin, "entityManager", em);

        Customer cust = makeCustomer(1, "C00001", "Reader", 10);
        Book book = new Book();
        book.setBook_id("B0001");
        book.setBookName("Clean Architecture");

        Orders paidOrder = new Orders();
        paidOrder.setPaymentCurrency("POTATO");
        paidOrder.setPayment_status("PAID");
        paidOrder.setTotal_amount(25);
        Order_Item oi = new Order_Item();
        oi.setOrder_item_id(501);
        oi.setOrders(paidOrder);
        oi.setBook(book);
        oi.setPrice(25.0);
        paidOrder.setOrder_items(List.of(oi));

        Access_Record ar = new Access_Record();
        ar.setAccess_record_id(300);
        ar.setCustomer(cust);
        ar.setBook(book);
        ar.setStatus("ACTIVE");

        when(arr.findByIdForUpdate(300)).thenReturn(Optional.of(ar));
        when(arr.findById(300)).thenReturn(Optional.of(ar));
        when(cr.findByIdForUpdate("C00001")).thenReturn(Optional.of(cust));
        when(oir.findLatestByCustomerAndBook(cust, book)).thenReturn(List.of(oi));

        assertEquals(200, rentalAdmin.rejectRental("300", Map.of("reason", "Hết bản quyền")).getStatusCode().value());
        assertEquals(35, cust.getPotatoBalance());
        assertEquals("REJECTED", ar.getStatus());

        // Second / concurrent reject call hits REJECTED guard -> 409 CONFLICT, balance stays 35
        assertEquals(409, rentalAdmin.rejectRental("300", Map.of("reason", "Retry")).getStatusCode().value());
        assertEquals(35, cust.getPotatoBalance());
        verify(txRepo, times(1)).save(any(PotatoTransaction.class));
        verify(em, atLeastOnce()).refresh(any(), eq(LockModeType.PESSIMISTIC_WRITE));

        // S3-M07-F10: CommercePolicyService revision conflict returns 409 CONFLICT
        CommercePolicyRepository policyRepo = mock(CommercePolicyRepository.class);
        MembershipTierRepository tierRepo = mock(MembershipTierRepository.class);
        TierService tierSvc = mock(TierService.class);
        CommercePolicyService policyService = new CommercePolicyService(policyRepo, tierRepo, tierSvc, new ObjectMapper());

        CommercePolicy policy = new CommercePolicy();
        policy.setId(1);
        policy.setRevision(5);
        when(policyRepo.lockForCheckout()).thenReturn(Optional.of(policy));
        when(policyRepo.lockForUpdate()).thenReturn(Optional.of(policy));

        ResponseStatusException checkoutStale = assertThrows(ResponseStatusException.class, () -> policyService.checkout(4L));
        assertEquals(HttpStatus.CONFLICT, checkoutStale.getStatusCode());

        ResponseStatusException adminStale = assertThrows(ResponseStatusException.class,
                () -> policyService.update(new CommercePolicyService.Update(4L, List.of(), List.of())));
        assertEquals(HttpStatus.CONFLICT, adminStale.getStatusCode());
    }
}
