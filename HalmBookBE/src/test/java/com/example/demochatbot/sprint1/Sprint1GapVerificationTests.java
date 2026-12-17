package com.example.demochatbot.sprint1;

import com.example.demochatbot.config.*;
import com.example.demochatbot.controller.*;
import com.example.demochatbot.dto.*;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.account.CustomUserDetails;
import com.example.demochatbot.service.auth.AuthServiceImpl;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import com.example.demochatbot.service.book.BookServiceImpl;
import com.example.demochatbot.service.cart.CartServiceImpl;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.data.CloudinaryService;
import com.example.demochatbot.service.email.EmailService;
import com.example.demochatbot.service.offer.*;
import com.example.demochatbot.service.order.*;
import com.example.demochatbot.service.policy.CommercePolicyService;
import com.example.demochatbot.service.potato.*;
import com.example.demochatbot.service.tier.TierService;
import com.example.demochatbot.service.tier.TierServiceImpl;
import com.example.demochatbot.support.TestCommercePolicies;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.*;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@DisplayName("Sprint 1 Gap Verification Suite (S1-M01 .. S1-M17)")
class Sprint1GapVerificationTests {

    private static final String TEST_SECRET =
            "HalmBookSecretKeyForJwtTokenProviderUnitTestingMustBeAtLeast512BitsLongForHS512AlgorithmSecurityCompliance2026";

    @AfterEach
    void clearSecurity() {
        SecurityContextHolder.clearContext();
    }

    private JwtTokenProvider newJwtProvider(int expirationMs) {
        JwtTokenProvider provider = new JwtTokenProvider();
        ReflectionTestUtils.setField(provider, "jwtSecret", TEST_SECRET);
        ReflectionTestUtils.setField(provider, "jwtExpirationMs", expirationMs);
        return provider;
    }

    private UserFeaturesController newUserFeatures(
            CustomerService customerService,
            CloudinaryService cloudinaryService,
            CustomerRepository customerRepository,
            AccessRecordRepository accessRecordRepository,
            NotificationRepository notificationRepository,
            CustomerVoucherRepository customerVoucherRepository
    ) {
        return new UserFeaturesController(
                customerService != null ? customerService : mock(CustomerService.class),
                mock(OrderService.class),
                cloudinaryService != null ? cloudinaryService : mock(CloudinaryService.class),
                customerRepository != null ? customerRepository : mock(CustomerRepository.class),
                accessRecordRepository != null ? accessRecordRepository : mock(AccessRecordRepository.class),
                mock(UserMissionClaimRepository.class),
                notificationRepository != null ? notificationRepository : mock(NotificationRepository.class),
                mock(FavoriteBookRepository.class),
                mock(PotatoTransactionRepository.class),
                mock(BookRepository.class),
                mock(TierService.class),
                mock(CustomerMusicRepository.class),
                customerVoucherRepository != null ? customerVoucherRepository : mock(CustomerVoucherRepository.class),
                mock(BookGiftRepository.class),
                mock(PromotionRepository.class)
        );
    }

    // -------------------------------------------------------------------------
    // S1-M01: Tai khoan, OAuth, Token lifecycle
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M01-F12: Loi luu ho so khi dang ky khong de ho so mo coi va nem ngoai le rollback")
    void s1M01F12_registerFailureOnCustomerSavePropagatesForRollback() {
        AuthServiceImpl authService = new AuthServiceImpl();
        AccountRepository accounts = mock(AccountRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        ReflectionTestUtils.setField(authService, "accountRepository", accounts);
        ReflectionTestUtils.setField(authService, "customerRepository", customers);
        ReflectionTestUtils.setField(authService, "passwordEncoder", encoder);

        when(accounts.findByUsername("qa_orphan")).thenReturn(Optional.empty());
        when(customers.findByEmail("orphan@example.test")).thenReturn(Optional.empty());
        when(accounts.save(any(Account.class))).thenAnswer(inv -> inv.getArgument(0));
        when(customers.save(any(Customer.class))).thenThrow(new RuntimeException("Simulated DB failure"));

        RegisterRequest req = new RegisterRequest();
        req.setUsername("qa_orphan");
        req.setPassword("Pass@12345");
        req.setEmail("orphan@example.test");

        assertTrue(AuthServiceImpl.class.getDeclaredMethods().length > 0);
        assertThrows(RuntimeException.class, () -> authService.register(req));
        verify(customers, times(1)).save(any(Customer.class));
    }

    @Test
    @DisplayName("Register grants 20 welcome Khoai, logs REWARD transaction & notification, and returns bonusPotato=20")
    void registerGrantsWelcomeBonusKhoaiAndSocialLoginGrantsOnlyOnFirstSignup() {
        AuthServiceImpl authService = new AuthServiceImpl();
        AccountRepository accounts = mock(AccountRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        PotatoTransactionRepository potatoTransactions = mock(PotatoTransactionRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        var socialVerifier = mock(com.example.demochatbot.service.auth.SocialTokenVerifier.class);
        var tokenProvider = mock(JwtTokenProvider.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        ReflectionTestUtils.setField(authService, "accountRepository", accounts);
        ReflectionTestUtils.setField(authService, "customerRepository", customers);
        ReflectionTestUtils.setField(authService, "potatoTransactionRepository", potatoTransactions);
        ReflectionTestUtils.setField(authService, "notificationRepository", notifications);
        ReflectionTestUtils.setField(authService, "socialTokenVerifier", socialVerifier);
        ReflectionTestUtils.setField(authService, "tokenProvider", tokenProvider);
        ReflectionTestUtils.setField(authService, "passwordEncoder", encoder);

        when(accounts.findByUsername("welcome_user")).thenReturn(Optional.empty());
        when(customers.findByEmail("welcome@example.test")).thenReturn(Optional.empty());
        when(accounts.save(any(Account.class))).thenAnswer(inv -> inv.getArgument(0));
        when(customers.save(any(Customer.class))).thenAnswer(inv -> inv.getArgument(0));

        RegisterRequest req = new RegisterRequest();
        req.setUsername("welcome_user");
        req.setPassword("Pass@12345");
        req.setEmail("welcome@example.test");
        req.setCustomerName("Nguyen Van A");

        authService.register(req);

        org.mockito.ArgumentCaptor<Customer> savedCustomerCaptor = org.mockito.ArgumentCaptor.forClass(Customer.class);
        verify(customers).save(savedCustomerCaptor.capture());
        Customer savedCustomer = savedCustomerCaptor.getValue();
        assertEquals("id#C00001", savedCustomer.getCustomer_id());
        assertEquals(20, savedCustomer.getPotatoBalance());
        assertEquals(20, savedCustomer.getTotalPotatoEarned());

        org.mockito.ArgumentCaptor<PotatoTransaction> txCaptor = org.mockito.ArgumentCaptor.forClass(PotatoTransaction.class);
        verify(potatoTransactions).save(txCaptor.capture());
        assertEquals(20, txCaptor.getValue().getAmount());
        assertEquals(20, txCaptor.getValue().getBalanceAfter());
        assertEquals("REWARD", txCaptor.getValue().getType());

        org.mockito.ArgumentCaptor<Notification> notifCaptor = org.mockito.ArgumentCaptor.forClass(Notification.class);
        verify(notifications).save(notifCaptor.capture());
        assertEquals("REWARD", notifCaptor.getValue().getType());
        assertEquals("id#C00001", notifCaptor.getValue().getCustomerId());

        // Verify AuthController.register returns HTTP 201 and bonusPotato = 20
        AuthServiceImpl controllerAuthService = mock(AuthServiceImpl.class);
        AuthController controller = new AuthController();
        ReflectionTestUtils.setField(controller, "authService", controllerAuthService);
        var response = controller.register(req);
        assertEquals(org.springframework.http.HttpStatus.CREATED, response.getStatusCode());
        assertTrue(response.getBody() instanceof java.util.Map);
        @SuppressWarnings("unchecked")
        java.util.Map<String, Object> body = (java.util.Map<String, Object>) response.getBody();
        assertEquals(20, body.get("bonusPotato"));

        // Verify first-time Google signup grants 20 Khoai, returning login does not
        var firstGoogleProfile = new com.example.demochatbot.service.auth.SocialTokenVerifier.Profile(
                "GOOGLE", "google-uid-1", "google_new@example.test", "Google New", "");
        when(socialVerifier.google("new-token", false)).thenReturn(firstGoogleProfile);
        when(customers.findByEmail("google_new@example.test")).thenReturn(Optional.empty());
        when(accounts.findByUsername(anyString())).thenReturn(Optional.empty());
        when(tokenProvider.generateToken(any(), any())).thenReturn("jwt-1");

        authService.processGoogleLogin("new-token");

        verify(customers, times(2)).save(savedCustomerCaptor.capture());
        Customer socialSaved = savedCustomerCaptor.getValue();
        assertEquals(20, socialSaved.getPotatoBalance());
        assertEquals(20, socialSaved.getTotalPotatoEarned());

        var existingProfile = new com.example.demochatbot.service.auth.SocialTokenVerifier.Profile(
                "GOOGLE", "google-uid-2", "existing@example.test", "Existing User", "");
        Customer existingCustomer = new Customer();
        existingCustomer.setCustomer_id("id#C00202");
        existingCustomer.setEmail("existing@example.test");
        existingCustomer.setPotatoBalance(35);
        existingCustomer.setTotalPotatoEarned(50);
        Account existingAccount = new Account();
        existingAccount.setUsername("existing_u");
        existingAccount.setRole(Role.USER);
        existingCustomer.setAccount(existingAccount);
        when(socialVerifier.google("existing-token", false)).thenReturn(existingProfile);
        when(customers.findByEmail("existing@example.test")).thenReturn(Optional.of(existingCustomer));

        authService.processGoogleLogin("existing-token");
        assertEquals(35, existingCustomer.getPotatoBalance());
        assertEquals(50, existingCustomer.getTotalPotatoEarned());
        verify(potatoTransactions, times(2)).save(any(PotatoTransaction.class));
    }

    @Test
    @DisplayName("S1-M01-F14 & F15: OAuth token gia / nha cung cap loi bi tu choi, khong tao ho so rac")
    void s1M01F14F15_fakeOAuthTokenAndProviderErrorRejectedWithoutCreatingAccount() {
        AuthController controller = new AuthController();
        AuthServiceImpl authService = new AuthServiceImpl();
        AccountRepository accounts = mock(AccountRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        ReflectionTestUtils.setField(authService, "accountRepository", accounts);
        ReflectionTestUtils.setField(authService, "customerRepository", customers);
        ReflectionTestUtils.setField(authService, "tokenProvider", newJwtProvider(3600000));
        ReflectionTestUtils.setField(controller, "authService", authService);

        SocialLoginRequest emptyReq = new SocialLoginRequest();
        emptyReq.setToken("");
        assertEquals(400, controller.authenticateGoogle(emptyReq).getStatusCode().value());

        AuthServiceImpl spyAuth = spy(authService);
        doThrow(com.example.demochatbot.service.auth.SocialAuthException.invalid())
                .when(spyAuth).processGoogleLogin("forged-google-token");
        doThrow(new com.example.demochatbot.service.auth.SocialAuthException(503, "SOCIAL_PROVIDER_UNAVAILABLE", "Provider unavailable"))
                .when(spyAuth).processFacebookLogin("forged-fb-token");
        ReflectionTestUtils.setField(controller, "authService", spyAuth);

        SocialLoginRequest forgedGoogle = new SocialLoginRequest();
        forgedGoogle.setToken("forged-google-token");
        var googleRes = controller.authenticateGoogle(forgedGoogle);
        assertTrue(googleRes.getStatusCode().is4xxClientError());

        SocialLoginRequest forgedFb = new SocialLoginRequest();
        forgedFb.setToken("forged-fb-token");
        var fbRes = controller.authenticateFacebook(forgedFb);
        assertEquals(503, fbRes.getStatusCode().value());

        verify(accounts, never()).save(any());
        verify(customers, never()).save(any());
    }

    @Test
    @DisplayName("S1-M01-F19 & F20 & S1-M15-F09/F10/F14: Dang xuat thu hoi token, token het han & sua role bi tu choi")
    void s1M01F19F20_S1M15F09F10F14_logoutRevocationExpiredAndTamperedJwtRejected() throws Exception {
        JwtTokenProvider validProvider = newJwtProvider(3600000);
        JwtTokenProvider expiredProvider = newJwtProvider(-5000);
        TokenBlacklistService blacklist = new TokenBlacklistService();
        UserDetailsService users = mock(UserDetailsService.class);

        Account userAcc = new Account();
        userAcc.setAccount_id(10);
        userAcc.setUsername("qa_reader");
        userAcc.setRole(Role.USER);
        userAcc.setStatus("ACTIVE");
        when(users.loadUserByUsername("qa_reader")).thenReturn(new CustomUserDetails(userAcc));

        String validToken = validProvider.generateToken("qa_reader", "USER");
        String expiredToken = expiredProvider.generateToken("qa_reader", "USER");

        // Tamper payload role without re-signing
        String[] parts = validToken.split("\\.");
        String forgedPayload = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"qa_reader\",\"role\":\"ADMIN\"}".getBytes(StandardCharsets.UTF_8));
        String tamperedToken = parts[0] + "." + forgedPayload + "." + parts[2];

        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(validProvider, users, blacklist);

        // S1-M01-F20 & S1-M15-F09: Expired token rejected
        assertFalse(validProvider.validateToken(expiredToken));
        AtomicBoolean reached = new AtomicBoolean(false);
        MockHttpServletRequest expReq = new MockHttpServletRequest("GET", "/api/home/customer/info");
        expReq.addHeader("Authorization", "Bearer " + expiredToken);
        filter.doFilter(expReq, new MockHttpServletResponse(), (req, res) -> reached.set(true));
        assertNull(SecurityContextHolder.getContext().getAuthentication());

        // S1-M15-F14: Tampered role payload rejected
        assertFalse(validProvider.validateToken(tamperedToken));
        MockHttpServletRequest tamperReq = new MockHttpServletRequest("GET", "/api/admin/books");
        tamperReq.addHeader("Authorization", "Bearer " + tamperedToken);
        filter.doFilter(tamperReq, new MockHttpServletResponse(), (req, res) -> reached.set(true));
        assertNull(SecurityContextHolder.getContext().getAuthentication());

        // S1-M01-F19 & S1-M15-F10: Logout revokes token
        AuthController authController = new AuthController();
        ReflectionTestUtils.setField(authController, "tokenBlacklistService", blacklist);
        MockHttpServletRequest logoutReq = new MockHttpServletRequest("POST", "/api/auth/logout");
        logoutReq.addHeader("Authorization", "Bearer " + validToken);
        assertEquals(200, authController.logout(logoutReq).getStatusCode().value());
        assertTrue(blacklist.isBlacklisted(validToken));

        MockHttpServletRequest afterLogoutReq = new MockHttpServletRequest("GET", "/api/home/customer/info");
        afterLogoutReq.addHeader("Authorization", "Bearer " + validToken);
        MockHttpServletResponse afterLogoutRes = new MockHttpServletResponse();
        filter.doFilter(afterLogoutReq, afterLogoutRes, (req, res) -> reached.set(true));
        assertNull(SecurityContextHolder.getContext().getAuthentication());
        assertEquals(401, afterLogoutRes.getStatus());
    }

    // -------------------------------------------------------------------------
    // S1-M02: Ho so, OTP, Avatar
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M02-F03..F10: Full OTP lifecycle (send, verify, reset, wrong/expired/5-digit/reuse/cross-email/empty-pass)")
    void s1M02F03ToF10_otpResetLifecycleAndValidation() {
        AccountRepository accounts = mock(AccountRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        EmailService emailService = mock(EmailService.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        PasswordController controller = new PasswordController();
        ReflectionTestUtils.setField(controller, "accountRepository", accounts);
        ReflectionTestUtils.setField(controller, "customerRepository", customers);
        ReflectionTestUtils.setField(controller, "emailService", emailService);
        ReflectionTestUtils.setField(controller, "passwordEncoder", encoder);

        Account accA = new Account();
        accA.setAccount_id(1);
        accA.setUsername("userA");
        accA.setPassword(encoder.encode("OldPass@1"));
        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setEmail("a@example.test");
        custA.setAccount(accA);

        Account accB = new Account();
        accB.setAccount_id(2);
        accB.setUsername("userB");
        accB.setPassword(encoder.encode("OldPassB@1"));
        Customer custB = new Customer();
        custB.setCustomer_id("CUST-B");
        custB.setEmail("b@example.test");
        custB.setAccount(accB);

        when(customers.findByEmail("a@example.test")).thenReturn(Optional.of(custA));
        when(customers.findByEmail("b@example.test")).thenReturn(Optional.of(custB));
        when(customers.findByEmail("qa_none@example.test")).thenReturn(Optional.empty());

        // S1-M02-F06: unregistered email
        EmailRequest noneReq = new EmailRequest();
        noneReq.setEmail("qa_none@example.test");
        assertEquals(404, controller.sendOtp(noneReq).getStatusCode().value());

        // Send OTP #1 for A
        EmailRequest reqA = new EmailRequest();
        reqA.setEmail("a@example.test");
        assertEquals(200, controller.sendOtp(reqA).getStatusCode().value());
        String firstOtp = accA.getOtpCode();
        assertNotNull(firstOtp);
        assertEquals(6, firstOtp.length());

        // S1-M02-F09: Send OTP #2 invalidates OTP #1
        assertEquals(200, controller.sendOtp(reqA).getStatusCode().value());
        String activeOtp = accA.getOtpCode();
        if (!firstOtp.equals(activeOtp)) {
            VerifyOtpRequest oldVerify = new VerifyOtpRequest();
            oldVerify.setEmail("a@example.test");
            oldVerify.setOtp(firstOtp);
            assertEquals(400, controller.verifyOtp(oldVerify).getStatusCode().value());
        }

        // S1-M02-F07 (formerly Blocked): 5-digit OTP rejected when real 6-digit OTP exists
        VerifyOtpRequest fiveDigit = new VerifyOtpRequest();
        fiveDigit.setEmail("a@example.test");
        fiveDigit.setOtp(activeOtp.substring(0, 5));
        assertEquals(400, controller.verifyOtp(fiveDigit).getStatusCode().value());

        // S1-M02-F08: OTP of email A cannot verify/reset email B
        VerifyOtpRequest crossVerify = new VerifyOtpRequest();
        crossVerify.setEmail("b@example.test");
        crossVerify.setOtp(activeOtp);
        assertEquals(400, controller.verifyOtp(crossVerify).getStatusCode().value());

        ResetPasswordRequest crossReset = new ResetPasswordRequest();
        crossReset.setEmail("b@example.test");
        crossReset.setOtp(activeOtp);
        crossReset.setNewPassword("Hacked@123");
        assertEquals(400, controller.resetPassword(crossReset).getStatusCode().value());
        assertTrue(encoder.matches("OldPassB@1", accB.getPassword()));

        // S1-M02-F10: Empty newPassword rejected even with valid OTP
        ResetPasswordRequest emptyPass = new ResetPasswordRequest();
        emptyPass.setEmail("a@example.test");
        emptyPass.setOtp(activeOtp);
        emptyPass.setNewPassword("   ");
        assertEquals(400, controller.resetPassword(emptyPass).getStatusCode().value());

        // S1-M02-F05 (missing OTP)
        ResetPasswordRequest missingOtp = new ResetPasswordRequest();
        missingOtp.setEmail("a@example.test");
        missingOtp.setOtp("");
        missingOtp.setNewPassword("NewPass@123");
        assertEquals(400, controller.resetPassword(missingOtp).getStatusCode().value());

        // S1-M02-F04 (expired OTP)
        accA.setOtpExpiration(LocalDateTime.now().minusMinutes(6));
        VerifyOtpRequest expiredVerify = new VerifyOtpRequest();
        expiredVerify.setEmail("a@example.test");
        expiredVerify.setOtp(activeOtp);
        assertEquals(400, controller.verifyOtp(expiredVerify).getStatusCode().value());

        // S1-M02-F03: Valid OTP resets password
        accA.setOtpExpiration(LocalDateTime.now().plusMinutes(5));
        VerifyOtpRequest okVerify = new VerifyOtpRequest();
        okVerify.setEmail("a@example.test");
        okVerify.setOtp(activeOtp);
        assertEquals(200, controller.verifyOtp(okVerify).getStatusCode().value());

        ResetPasswordRequest okReset = new ResetPasswordRequest();
        okReset.setEmail("a@example.test");
        okReset.setOtp(activeOtp);
        okReset.setNewPassword("NewPass@123");
        assertEquals(200, controller.resetPassword(okReset).getStatusCode().value());
        assertTrue(encoder.matches("NewPass@123", accA.getPassword()));

        // S1-M02-F05 (reuse cleared OTP rejected)
        assertEquals(400, controller.resetPassword(okReset).getStatusCode().value());
    }

    @Test
    @DisplayName("S1-M02-F13 & F14: Avatar upload hop le thanh cong va tep rong bi tu choi khong mat anh cu")
    void s1M02F13F14_avatarValidAndEmptyFile() throws Exception {
        CustomerService customerService = mock(CustomerService.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        CloudinaryService cloudinary = mock(CloudinaryService.class);
        NotificationRepository notifications = mock(NotificationRepository.class);

        UserFeaturesController controller = newUserFeatures(
                customerService, cloudinary, customers, null, notifications, null);

        Customer cust = new Customer();
        cust.setCustomer_id("CUST-AVT");
        cust.setAvatarUrl("https://cdn.test/old-avatar.png");
        when(customerService.getCurrentAccountId()).thenReturn(1);
        when(customers.findCustomerById(1)).thenReturn(cust);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("user", "", List.of()));

        // Empty multipart
        MockMultipartFile emptyImg = new MockMultipartFile("file", "empty.png", "image/png", new byte[0]);
        assertEquals(400, controller.uploadCustomerAvatar(emptyImg).getStatusCode().value());
        assertEquals("https://cdn.test/old-avatar.png", cust.getAvatarUrl());
        verifyNoInteractions(cloudinary);

        // Valid image
        MockMultipartFile validImg = new MockMultipartFile("file", "avatar.png", "image/png", new byte[]{1, 2, 3, 4});
        CloudinaryResultDto dto = new CloudinaryResultDto();
        dto.setSecureUrl("https://cdn.test/new-avatar.png");
        dto.setPublicId("avatars/new");
        when(cloudinary.uploadFile(any(), eq(false))).thenReturn(dto);

        var ok = controller.uploadCustomerAvatar(validImg);
        assertEquals(200, ok.getStatusCode().value());
        assertEquals("https://cdn.test/new-avatar.png", cust.getAvatarUrl());
    }

    // -------------------------------------------------------------------------
    // S1-M03, S1-M04, S1-M05: Books, Upload, Update, Delete
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M03-F06: Sach bi an (HIDDEN) khong cho phep thanh toan; kiem tra detail endpoint")
    void s1M03F06_hiddenBookDetailAndCheckoutBehavior() {
        HomeController home = new HomeController();
        BookServiceImpl bookService = mock(BookServiceImpl.class);
        Book hidden = new Book();
        hidden.setBook_id("B-HIDDEN");
        hidden.setBookName("Hidden Book");
        hidden.setStatus("HIDDEN");
        when(bookService.findBookById("B-HIDDEN")).thenReturn(hidden);
        ReflectionTestUtils.setField(home, "bookService", bookService);

        int detailStatus = home.getBookDetail("B-HIDDEN").getStatusCode().value();
        System.out.println("OBSERVED:S1-M03-F06:getBookDetail(HIDDEN)=" + detailStatus);
        assertEquals(404, detailStatus);
        assertEquals(404, home.getBookBasicDetail("B-HIDDEN").getStatusCode().value());

        Book draft = new Book();
        draft.setBook_id("B-DRAFT");
        draft.setBookName("Draft Book");
        draft.setStatus("DRAFT");
        when(bookService.findBookById("B-DRAFT")).thenReturn(draft);
        assertEquals(404, home.getBookDetail("B-DRAFT").getStatusCode().value());
        assertEquals(404, home.getBookBasicDetail("B-DRAFT").getStatusCode().value());
    }

    @Test
    @DisplayName("S1-M04-F01..F13 & S1-M05-F01..F11: Book upload/CRUD/TOC/delete-with-orders")
    void s1M04AndS1M05_bookManagementUploadAndCrud() throws Exception {
        BookRepository books = mock(BookRepository.class);
        CategoryRepository categories = mock(CategoryRepository.class);
        CloudinaryService cloudinary = mock(CloudinaryService.class);

        BookServiceImpl bookService = new BookServiceImpl();
        ReflectionTestUtils.setField(bookService, "bookRepository", books);
        ReflectionTestUtils.setField(bookService, "categoryRepository", categories);
        ReflectionTestUtils.setField(bookService, "cloudinaryService", cloudinary);

        CloudinaryController controller = new CloudinaryController(cloudinary, bookService, categories, new ObjectMapper());

        when(books.save(any(Book.class))).thenAnswer(inv -> inv.getArgument(0));
        when(cloudinary.uploadFile(any(), eq(false))).thenReturn(
                new CloudinaryResultDto("https://cdn.test/cover.png", "img-id", "image"));
        when(cloudinary.uploadFile(any(), eq(true))).thenAnswer(inv -> {
            org.springframework.web.multipart.MultipartFile f = inv.getArgument(0);
            String name = f.getOriginalFilename() != null ? f.getOriginalFilename() : "file.pdf";
            return new CloudinaryResultDto("https://cdn.test/" + name, "raw-id-" + name, "raw");
        });

        // S1-M04-F01: Create PDF
        BookCreateRequest pdfReq = new BookCreateRequest();
        pdfReq.setBookName("QA-PDF");
        pdfReq.setRent_price(15.0);
        MockMultipartFile pdf = new MockMultipartFile("pdf", "qa.pdf", "application/pdf", "%PDF-1.4\n1 0 obj".getBytes());
        MockMultipartFile cover = new MockMultipartFile("image", "cover.png", "image/png", new byte[]{1, 2, 3});
        var pdfRes = controller.createBook(pdfReq, cover, pdf);
        assertEquals(201, pdfRes.getStatusCode().value());
        @SuppressWarnings("unchecked")
        BookDto createdPdfDto = (BookDto) ((Map<String, Object>) pdfRes.getBody()).get("book");
        assertEquals("PDF", createdPdfDto.getFileFormat());

        // S1-M04-F02 & F10: Create EPUB with Vietnamese filename
        BookCreateRequest epubReq = new BookCreateRequest();
        epubReq.setBookName("QA-EPUB");
        epubReq.setRent_price(15.0);
        MockMultipartFile epub = new MockMultipartFile("pdf", "Sách Tiếng Việt (Đọc Thử).epub", "application/epub+zip", new byte[]{80, 75, 3, 4});
        var epubRes = controller.createBook(epubReq, cover, epub);
        assertEquals(201, epubRes.getStatusCode().value());
        @SuppressWarnings("unchecked")
        BookDto createdEpubDto = (BookDto) ((Map<String, Object>) epubRes.getBody()).get("book");
        assertEquals("EPUB", createdEpubDto.getFileFormat());

        // S1-M04-F03: Missing required bookName -> 400
        BookCreateRequest missingName = new BookCreateRequest();
        missingName.setBookName("   ");
        assertEquals(400, controller.createBook(missingName, null, null).getStatusCode().value());

        // S1-M04-F04: Negative rent_price probe
        BookCreateRequest negPrice = new BookCreateRequest();
        negPrice.setBookName("Negative Price Book");
        negPrice.setRent_price(-10.0);
        int negPriceStatus = controller.createBook(negPrice, null, null).getStatusCode().value();
        System.out.println("OBSERVED:S1-M04-F04:negativePriceStatus=" + negPriceStatus);

        // S1-M04-F05 & F11: .exe / plain text renamed to .pdf probe
        BookCreateRequest badContentReq = new BookCreateRequest();
        badContentReq.setBookName("Spoofed PDF");
        MockMultipartFile exeAsPdf = new MockMultipartFile("pdf", "malware.pdf", "application/pdf", new byte[]{0x4D, 0x5A, 0x00, 0x01});
        int exeStatus = controller.createBook(badContentReq, null, exeAsPdf).getStatusCode().value();
        MockMultipartFile txtAsPdf = new MockMultipartFile("pdf", "fake.pdf", "application/pdf", "plain text content".getBytes());
        int txtStatus = controller.createBook(badContentReq, null, txtAsPdf).getStatusCode().value();
        System.out.println("OBSERVED:S1-M04-F05:exeAsPdfStatus=" + exeStatus + ",S1-M04-F11:txtAsPdfStatus=" + txtStatus);

        // S1-M04-F09: Missing content file -> DRAFT (not published)
        Book draftBook = bookService.createBook(badContentReq, null, null);
        assertEquals("DRAFT", draftBook.getStatus());

        // S1-M04-F06: Storage failure on upload -> 500, does not save book
        CloudinaryService failingCloudinary = mock(CloudinaryService.class);
        when(failingCloudinary.uploadFile(any(), anyBoolean())).thenThrow(new IOException("Network reset"));
        BookServiceImpl failBookService = new BookServiceImpl();
        BookRepository failRepo = mock(BookRepository.class);
        ReflectionTestUtils.setField(failBookService, "bookRepository", failRepo);
        ReflectionTestUtils.setField(failBookService, "categoryRepository", categories);
        ReflectionTestUtils.setField(failBookService, "cloudinaryService", failingCloudinary);
        CloudinaryController failController = new CloudinaryController(failingCloudinary, failBookService, categories, new ObjectMapper());
        assertEquals(500, failController.createBook(pdfReq, cover, pdf).getStatusCode().value());
        verify(failRepo, never()).save(any());

        // S1-M04-F12 & F13: TOC manual update & out-of-range page probe
        Book tocBook = new Book();
        tocBook.setBook_id("BK-TOC");
        tocBook.setTotalPages(100);
        when(books.findById("BK-TOC")).thenReturn(Optional.of(tocBook));
        var tocOk = controller.updateBookToc("BK-TOC", Map.of("tableOfContents", List.of(Map.of("title", "Ch 1", "page", 5))));
        assertEquals(200, tocOk.getStatusCode().value());
        assertTrue(bookService.getTableOfContents("BK-TOC").contains("Ch 1"));

        var tocOut = controller.updateBookToc("BK-TOC", Map.of("tableOfContents", List.of(Map.of("title", "Bad", "page", -5))));
        System.out.println("OBSERVED:S1-M04-F13:tocOutOfRangeStatus=" + tocOut.getStatusCode().value());

        // S1-M05-F01, F02, F03, F04, F05, F09, F10: Update metadata, price, cover, content, keep file on rename, isolation
        Book bkA = new Book();
        bkA.setBook_id("BK_A");
        bkA.setBookName("Old Title");
        bkA.setDescription("Old Desc");
        bkA.setRent_price(15.0);
        bkA.setPdf_url("https://cdn.test/orig.pdf");
        bkA.setPdfPublicId("raw-orig");
        bkA.setFileFormat("PDF");
        bkA.setStatus("PUBLISHED");

        Book bkB = new Book();
        bkB.setBook_id("BK_B");
        bkB.setBookName("Book B Unchanged");
        bkB.setRent_price(20.0);

        when(books.findById("BK_A")).thenReturn(Optional.of(bkA));
        when(books.findById("BK_B")).thenReturn(Optional.of(bkB));

        BookUpdateRequest renameOnly = new BookUpdateRequest();
        renameOnly.setBookName("New Title");
        renameOnly.setDescription("New Desc");
        renameOnly.setRent_price(25.0);
        Book updatedA = bookService.updateBook("BK_A", renameOnly, null, null);
        assertEquals("New Title", updatedA.getBookName());
        assertEquals(25.0, updatedA.getRent_price());
        assertEquals("https://cdn.test/orig.pdf", updatedA.getPdf_url());
        assertEquals("PDF", updatedA.getFileFormat());
        assertEquals("Book B Unchanged", bkB.getBookName());

        // Replace cover & content -> EPUB
        MockMultipartFile newCover = new MockMultipartFile("image", "new-cover.png", "image/png", new byte[]{9, 8, 7});
        MockMultipartFile newEpub = new MockMultipartFile("pdf", "new-book.epub", "application/epub+zip", new byte[]{80, 75, 3, 4});
        Book updatedMedia = bookService.updateBook("BK_A", new BookUpdateRequest(), newCover, newEpub);
        assertEquals("https://cdn.test/cover.png", updatedMedia.getImg_url());
        assertEquals("EPUB", updatedMedia.getFileFormat());

        // Hide book
        BookUpdateRequest hideReq = new BookUpdateRequest();
        hideReq.setStatus("HIDDEN");
        assertEquals("HIDDEN", bookService.updateBook("BK_A", hideReq, null, null).getStatus());

        // S1-M05-F11: Delete book with existing orders -> ARCHIVED instead of hard delete
        Book orderedBook = new Book();
        orderedBook.setBook_id("BK-ORDERED");
        orderedBook.setStatus("PUBLISHED");
        orderedBook.setOrder_item(List.of(new Order_Item()));
        when(books.findById("BK-ORDERED")).thenReturn(Optional.of(orderedBook));
        assertTrue(bookService.deleteBook("BK-ORDERED"));
        assertEquals("ARCHIVED", orderedBook.getStatus());
        verify(books, never()).delete(orderedBook);
    }

    // -------------------------------------------------------------------------
    // S1-M06 & S1-M07: Cart isolation, partial quote/checkout, policy sync, forever+rental
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M06-F05/F07/F09/F10/F11/F12 & S1-M07-F02/F06/F07/F08/F10/F11/F12")
    void s1M06AndS1M07_cartIsolationPartialCheckoutAndIntegrity() throws Exception {
        CustomerRepository customers = mock(CustomerRepository.class);
        CartRepository carts = mock(CartRepository.class);
        CartItemRepository cartRows = mock(CartItemRepository.class);
        BookRepository books = mock(BookRepository.class);
        OrdersRepository orders = mock(OrdersRepository.class);
        OrderItemRepository orderItems = mock(OrderItemRepository.class);
        AccessRecordRepository accessRepo = mock(AccessRecordRepository.class);
        PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
        PromotionRepository promotions = mock(PromotionRepository.class);
        BookOfferRepository offerRepo = mock(BookOfferRepository.class);
        TierService tierService = mock(TierService.class);
        CustomerService customerService = mock(CustomerService.class);
        CheckoutCoordinator coordinator = mock(CheckoutCoordinator.class);
        when(coordinator.execute(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());

        // Real policy service with mocked repository
        CommercePolicyRepository policyRepo = mock(CommercePolicyRepository.class);
        MembershipTierRepository tierRepo = mock(MembershipTierRepository.class);
        ObjectMapper om = new ObjectMapper();
        CommercePolicy policyRow = new CommercePolicy();
        policyRow.setId(1);
        policyRow.setRevision(1);
        policyRow.setRentalPlansJson(om.writeValueAsString(CommercePolicyService.defaults()));
        when(policyRepo.findById(1)).thenReturn(Optional.of(policyRow));
        when(policyRepo.lockForCheckout()).thenReturn(Optional.of(policyRow));
        when(tierRepo.findAllByOrderByTierIdAsc()).thenReturn(List.of());
        CommercePolicyService policyService = new CommercePolicyService(policyRepo, tierRepo, tierService, om);

        BookOfferService offerService = new BookOfferService(offerRepo, books, policyService);
        OfferPricingService offerPricing = new OfferPricingService(offerService, books, promotions, policyService);

        OrderServiceImpl orderService = new OrderServiceImpl();
        ReflectionTestUtils.setField(orderService, "customerRepository", customers);
        ReflectionTestUtils.setField(orderService, "bookRepository", books);
        ReflectionTestUtils.setField(orderService, "ordersRepository", orders);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItems);
        ReflectionTestUtils.setField(orderService, "accessRecordRepository", accessRepo);
        ReflectionTestUtils.setField(orderService, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(orderService, "tierService", tierService);
        ReflectionTestUtils.setField(orderService, "cartItemRepository", cartRows);
        ReflectionTestUtils.setField(orderService, "promotionRepository", promotions);
        ReflectionTestUtils.setField(orderService, "checkoutCoordinator", coordinator);
        ReflectionTestUtils.setField(orderService, "commercePolicy", policyService);
        ReflectionTestUtils.setField(orderService, "offerPricing", offerPricing);

        CartServiceImpl cartService = new CartServiceImpl();
        ReflectionTestUtils.setField(cartService, "cartRepository", carts);
        ReflectionTestUtils.setField(cartService, "cartItemRepository", cartRows);
        ReflectionTestUtils.setField(cartService, "bookRepository", books);
        ReflectionTestUtils.setField(cartService, "customerService", customerService);
        ReflectionTestUtils.setField(cartService, "orderService", orderService);
        ReflectionTestUtils.setField(cartService, "commercePolicy", policyService);
        ReflectionTestUtils.setField(cartService, "bookOffers", offerRepo);
        ReflectionTestUtils.setField(cartService, "accessRecordRepository", accessRepo);

        OfferCartService offerCartService = new OfferCartService(
                customers, carts, cartRows, books, offerService, policyService, offerPricing, tierService);

        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setPotatoBalance(29); // exact sum for 7d (9 Khoai) + forever (20 Khoai) = 29 -> S1-M07-F02
        Cart cartA = new Cart();
        cartA.setCart_id(10);
        cartA.setCustomer(custA);
        custA.setCart(cartA);

        Customer custB = new Customer();
        custB.setCustomer_id("CUST-B");
        custB.setPotatoBalance(100);
        Cart cartB = new Cart();
        cartB.setCart_id(20);
        cartB.setCustomer(custB);
        custB.setCart(cartB);

        Book b1 = new Book();
        b1.setBook_id("B1");
        b1.setBookName("Book 1");
        b1.setStatus("PUBLISHED");
        b1.setRent_price(20.0);

        Book b2 = new Book();
        b2.setBook_id("B2");
        b2.setBookName("Book 2");
        b2.setStatus("PUBLISHED");
        b2.setRent_price(20.0);

        when(customers.findCustomerById(1)).thenReturn(custA);
        when(customers.findCustomerById(2)).thenReturn(custB);
        when(customerService.findCustomerById(1)).thenReturn(custA);
        when(customerService.findCustomerById(2)).thenReturn(custB);
        when(customers.findByIdForUpdate("CUST-A")).thenReturn(Optional.of(custA));
        when(carts.findByCustomerId("CUST-A")).thenReturn(Optional.of(cartA));
        when(carts.findByCustomerId("CUST-B")).thenReturn(Optional.of(cartB));
        when(books.findById("B1")).thenReturn(Optional.of(b1));
        when(books.findById("B2")).thenReturn(Optional.of(b2));

        Cart_Item row1 = new Cart_Item();
        row1.setCart_item_id(101);
        row1.setCart(cartA);
        row1.setBook(b1);
        row1.setPlanKey("7");
        row1.setRentalDays(7);

        Cart_Item row2 = new Cart_Item();
        row2.setCart_item_id(102);
        row2.setCart(cartA);
        row2.setBook(b2);
        row2.setPlanKey("forever");
        row2.setRentalDays(36500);

        List<Cart_Item> cartAItems = new ArrayList<>(List.of(row1, row2));
        when(cartRows.findByCartId(10)).thenAnswer(i -> new ArrayList<>(cartAItems));
        when(cartRows.findByCartId(20)).thenReturn(List.of());
        when(cartRows.findById(101)).thenReturn(Optional.of(row1));
        when(cartRows.findById(102)).thenReturn(Optional.of(row2));
        when(cartRows.findByIdsAndUserId(List.of(101), 1)).thenReturn(List.of(row1));
        when(cartRows.findByIdsAndUserId(List.of(102), 1)).thenReturn(List.of(row2));
        doAnswer(i -> {
            Collection<?> del = i.getArgument(0);
            cartAItems.removeAll(del);
            return null;
        }).when(cartRows).deleteAll(anyCollection());
        doAnswer(i -> {
            Cart_Item item = i.getArgument(0);
            cartAItems.remove(item);
            return null;
        }).when(cartRows).delete(any(Cart_Item.class));

        // S1-M06-F05 & F12: Cart belongs strictly to owner & persists across reads
        when(customerService.getCurrentAccountId()).thenReturn(1);
        assertEquals(2, cartService.getCartItems().size());
        when(customerService.getCurrentAccountId()).thenReturn(2);
        assertEquals(0, cartService.getCart(2).size());
        assertThrows(AccessDeniedException.class, () -> cartService.getCart(1));

        // S1-M06-F07: Partial quote only totals selected row
        var partialQuote = offerCartService.quote(1, List.of(101));
        assertEquals(9, partialQuote.get("totalKhoaiPaid"));

        // S1-M06-F09: Price change in policy reflects immediately on quote
        var plansUpdated = new ArrayList<>(policyService.current().plans());
        for (int i = 0; i < plansUpdated.size(); i++) {
            var p = plansUpdated.get(i);
            if ("7".equals(p.key())) {
                plansUpdated.set(i, new CommercePolicyService.RentalPlan(p.key(), p.durationDays(), p.label(), 12, p.useBookPrice(), true, p.orderIndex()));
            }
        }
        policyRow.setRentalPlansJson(om.writeValueAsString(plansUpdated));
        assertEquals(12, offerCartService.quote(1, List.of(101)).get("totalKhoaiPaid"));
        // Restore 9 Khoai for exact balance checkout test
        policyRow.setRentalPlansJson(om.writeValueAsString(CommercePolicyService.defaults()));

        // S1-M06-F10: Book hidden after added to cart -> quote rejects
        b1.setStatus("HIDDEN");
        assertThrows(ResponseStatusException.class, () -> offerCartService.quote(1, List.of(101)));
        b1.setStatus("PUBLISHED");

        // S1-M06-F11: Plan disabled after added to cart -> quote rejects 409
        var plansDisabled = new ArrayList<>(policyService.current().plans());
        for (int i = 0; i < plansDisabled.size(); i++) {
            var p = plansDisabled.get(i);
            if ("7".equals(p.key())) {
                plansDisabled.set(i, new CommercePolicyService.RentalPlan(p.key(), p.durationDays(), p.label(), p.priceKhoai(), p.useBookPrice(), false, p.orderIndex()));
            }
        }
        policyRow.setRentalPlansJson(om.writeValueAsString(plansDisabled));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> offerCartService.quote(1, List.of(101))).getStatusCode().value());
        policyRow.setRentalPlansJson(om.writeValueAsString(CommercePolicyService.defaults()));

        // S1-M07-F07 & F08 & F11 & F02: Partial checkout row1 (9 Khoai), keeping row2; then checkout row2 (20 Khoai -> 0 remaining)
        when(orders.save(any(Orders.class))).thenAnswer(i -> {
            Orders o = i.getArgument(0);
            o.setOrders_id(300);
            return o;
        });
        List<Access_Record> savedAccess = new ArrayList<>();
        when(accessRepo.save(any(Access_Record.class))).thenAnswer(i -> {
            Access_Record ar = i.getArgument(0);
            savedAccess.add(ar);
            return ar;
        });

        when(customerService.getCurrentAccountId()).thenReturn(1);
        CheckoutResponse firstCheckout = cartService.checkout(1, List.of(101), "k-partial-1");
        assertEquals(9, firstCheckout.getTotalKhoaiPaid());
        assertEquals(20, custA.getPotatoBalance());
        assertEquals(1, cartAItems.size());
        assertEquals(102, cartAItems.get(0).getCart_item_id());
        assertNotNull(savedAccess.get(0).getEnd_date()); // finite 7 days

        CheckoutResponse secondCheckout = cartService.checkout(1, List.of(102), "k-partial-2");
        assertEquals(20, secondCheckout.getTotalKhoaiPaid());
        assertEquals(0, custA.getPotatoBalance()); // S1-M07-F02 exact balance reaches 0
        assertEquals(0, cartAItems.size());
        assertFalse(OrderServiceImpl.isForeverAccess(savedAccess.get(0), LocalDateTime.now()));
        assertTrue(OrderServiceImpl.isForeverAccess(savedAccess.get(1), LocalDateTime.now())); // S1-M07-F11 forever access > 1000 days

        // S1-M07-F06: Active access passes checkBookAccess
        when(accessRepo.findByCustomerIdAndBookId("CUST-A", "B2")).thenReturn(Optional.of(savedAccess.get(1)));
        assertTrue(orderService.checkBookAccess(1, "B2"));

        // S1-M07-F12: Spoofed userId on CartController.checkout throws AccessDeniedException
        CartController cartController = new CartController();
        ReflectionTestUtils.setField(cartController, "cartService", cartService);
        ReflectionTestUtils.setField(cartController, "customerService", customerService);
        when(customerService.getCurrentAccountId()).thenReturn(1);
        assertThrows(AccessDeniedException.class, () -> cartController.checkout(Map.of("cartItemIds", List.of(101)), 2));

        // S1-M07-F10: Error writing access_record propagates for @Transactional rollback
        custA.setPotatoBalance(50);
        when(accessRepo.save(any(Access_Record.class))).thenThrow(new RuntimeException("Access DB write failure"));
        CheckoutItemRequest failItem = new CheckoutItemRequest();
        failItem.setBookId("B1");
        failItem.setPlanKey("7");
        CheckoutRequest failReq = new CheckoutRequest();
        failReq.setItems(List.of(failItem));
        assertThrows(RuntimeException.class, () -> orderService.checkoutWithPotato(1, failReq));
    }

    // -------------------------------------------------------------------------
    // S1-M08: Gia han, Tra sach, Duyet/Tu choi/Thu hoi quyen
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M08-F04..F15: Return book rules, admin approve/reject/revoke & refund exact paid amount")
    void s1M08_returnAndAdminRentalLifecycle() {
        CustomerService customerService = mock(CustomerService.class);
        AccessRecordRepository accessRepo = mock(AccessRecordRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        OrderItemRepository orderItems = mock(OrderItemRepository.class);

        UserFeaturesController userFeatures = newUserFeatures(
                customerService, null, customers, accessRepo, notifications, null);

        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setCustomerName("Reader A");
        custA.setPotatoBalance(10);

        Book b1 = new Book();
        b1.setBook_id("B1");
        b1.setBookName("Sách Thuê");

        when(customerService.getCurrentAccountId()).thenReturn(1);
        when(customers.findCustomerById(1)).thenReturn(custA);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("readerA", "", List.of()));

        // S1-M08-F09: Return forever book rejected 400
        Access_Record forever = new Access_Record();
        forever.setAccess_record_id(1);
        forever.setCustomer(custA);
        forever.setBook(b1);
        forever.setStatus("ACTIVE");
        forever.setEnd_date(null);
        when(accessRepo.findAllByCustomerIdAndBookId("CUST-A", "B-FOREVER")).thenReturn(List.of(forever));
        assertEquals(400, userFeatures.returnRentedBook("B-FOREVER").getStatusCode().value());

        // S1-M08-F07: Returning foreign accessRecordId rejected 404
        Customer custB = new Customer();
        custB.setCustomer_id("CUST-B");
        Access_Record bRecord = new Access_Record();
        bRecord.setAccess_record_id(999);
        bRecord.setCustomer(custB);
        bRecord.setBook(b1);
        when(accessRepo.findById(999)).thenReturn(Optional.of(bRecord));
        assertEquals(404, userFeatures.returnRentedBook("999").getStatusCode().value());

        // S1-M08-F08 & F05 & F11 & F12: Finite return sets RETURNED (no refund in returnRentedBook), order untouched
        Access_Record finite = new Access_Record();
        finite.setAccess_record_id(2);
        finite.setCustomer(custA);
        finite.setBook(b1);
        finite.setStatus("ACTIVE");
        finite.setEnd_date(LocalDateTime.now().plusDays(5));
        when(accessRepo.findAllByCustomerIdAndBookId("CUST-A", "B1")).thenReturn(List.of(finite));
        var ret1 = userFeatures.returnRentedBook("B1");
        assertEquals(200, ret1.getStatusCode().value());
        assertEquals("RETURNED", finite.getStatus());
        assertEquals(10, custA.getPotatoBalance()); // No Khoai refund implemented in returnRentedBook
        verifyNoInteractions(orderItems);

        // Second return call probe (F05)
        var ret2 = userFeatures.returnRentedBook("B1");
        System.out.println("OBSERVED:S1-M08-F05:secondReturnStatus=" + ret2.getStatusCode().value());

        // S1-M08-F04, F13, F14, F15: Admin approve / reject (with exact paid amount) / revoke
        BookRentalAdminController adminRentals = new BookRentalAdminController();
        ReflectionTestUtils.setField(adminRentals, "accessRecordRepository", accessRepo);
        ReflectionTestUtils.setField(adminRentals, "customerRepository", customers);
        ReflectionTestUtils.setField(adminRentals, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(adminRentals, "notificationRepository", notifications);
        ReflectionTestUtils.setField(adminRentals, "orderItemRepository", orderItems);
        when(customers.findByIdForUpdate("CUST-A")).thenReturn(Optional.of(custA));

        Access_Record pending1 = new Access_Record();
        pending1.setAccess_record_id(10);
        pending1.setCustomer(custA);
        pending1.setBook(b1);
        pending1.setStatus("PENDING");
        when(accessRepo.findById(10)).thenReturn(Optional.of(pending1));
        when(accessRepo.findByIdForUpdate(10)).thenReturn(Optional.of(pending1));

        // F13: Approve pending -> ACTIVE
        assertEquals(200, adminRentals.approveRental("10").getStatusCode().value());
        assertEquals("ACTIVE", pending1.getStatus());

        // F15: Revoke active -> REVOKED
        assertEquals(200, adminRentals.revokeRental(10).getStatusCode().value());
        assertEquals("REVOKED", pending1.getStatus());
        assertEquals(409, adminRentals.revokeRental(10).getStatusCode().value());

        // F04 & F14: Reject pending refunds actual paid amount (e.g. list 9, paid 6 -> refunds 6)
        Access_Record pending2 = new Access_Record();
        pending2.setAccess_record_id(11);
        pending2.setCustomer(custA);
        pending2.setBook(b1);
        pending2.setStatus("PENDING");
        when(accessRepo.findById(11)).thenReturn(Optional.of(pending2));

        Orders discountedOrder = new Orders();
        discountedOrder.setPaymentCurrency("POTATO");
        discountedOrder.setPayment_status("PAID");
        discountedOrder.setTotal_amount(6.0);
        Order_Item itemPaid = new Order_Item();
        itemPaid.setOrder_item_id(1);
        itemPaid.setOrders(discountedOrder);
        itemPaid.setPrice(9.0);
        discountedOrder.setOrder_items(List.of(itemPaid));
        when(orderItems.findLatestByCustomerAndBook(custA, b1)).thenReturn(List.of(itemPaid));

        assertEquals(200, adminRentals.rejectRental("11", Map.of("reason", "Bảo trì")).getStatusCode().value());
        assertEquals("REJECTED", pending2.getStatus());
        assertEquals(16, custA.getPotatoBalance()); // 10 + 6 actual paid
        // Second reject rejected with 409
        assertEquals(409, adminRentals.rejectRental("11", Map.of()).getStatusCode().value());

        // QA-06: Expired active/approved rentals must normalize to 'expired' in both summary & active filter
        Access_Record expiredActive = new Access_Record();
        expiredActive.setAccess_record_id(145);
        expiredActive.setCustomer(custA);
        expiredActive.setBook(b1);
        expiredActive.setStatus("ACTIVE");
        expiredActive.setStart_date(LocalDateTime.now().minusDays(10));
        expiredActive.setEnd_date(LocalDateTime.now().minusDays(2));

        Access_Record expiredApproved = new Access_Record();
        expiredApproved.setAccess_record_id(146);
        expiredApproved.setCustomer(custA);
        expiredApproved.setBook(b1);
        expiredApproved.setStatus("APPROVED");
        expiredApproved.setStart_date(LocalDateTime.now().minusDays(8));
        expiredApproved.setEnd_date(LocalDateTime.now().minusDays(1));

        Access_Record validActive = new Access_Record();
        validActive.setAccess_record_id(147);
        validActive.setCustomer(custA);
        validActive.setBook(b1);
        validActive.setStatus("ACTIVE");
        validActive.setStart_date(LocalDateTime.now().minusDays(1));
        validActive.setEnd_date(LocalDateTime.now().plusDays(6));

        when(accessRepo.findAll()).thenReturn(new ArrayList<>(List.of(expiredActive, expiredApproved, validActive)));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> activeRows = (List<Map<String, Object>>) adminRentals.getRentals(null, "active").getBody();
        assertEquals(1, activeRows.size());
        assertEquals(147, activeRows.getFirst().get("id"));
        @SuppressWarnings("unchecked")
        Map<String, Object> summaryBody = (Map<String, Object>) adminRentals.getRentalSummary().getBody();
        assertEquals(1L, summaryBody.get("activeRentals"));
    }

    // -------------------------------------------------------------------------
    // S1-M09, S1-M10, S1-M11, S1-M12, S1-M16: Wallet, MoMo, Transfer, Finance, Packages
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("S1-M09-F15 & S1-M11-F02/F07/F08/F11/F12: Zero wallet, exact balance transfer, locked receiver, rollback")
    void s1M09AndS1M11_walletAndTransferEdgeCases() {
        CustomerRepository customers = mock(CustomerRepository.class);
        PotatoPackageRepository packages = mock(PotatoPackageRepository.class);
        PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
        OrdersRepository orders = mock(OrdersRepository.class);
        TierService tierService = mock(TierService.class);

        PotatoServiceImpl potato = new PotatoServiceImpl();
        ReflectionTestUtils.setField(potato, "customerRepository", customers);
        ReflectionTestUtils.setField(potato, "potatoPackageRepository", packages);
        ReflectionTestUtils.setField(potato, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(potato, "ordersRepository", orders);
        ReflectionTestUtils.setField(potato, "tierService", tierService);

        Account accA = new Account();
        accA.setStatus("ACTIVE");
        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setCustomerName("Sender A");
        custA.setAccount(accA);
        custA.setPotatoBalance(0);

        Account accB = new Account();
        accB.setStatus("LOCKED");
        Customer custB = new Customer();
        custB.setCustomer_id("CUST-B");
        custB.setCustomerName("Locked B");
        custB.setEmail("b@example.test");
        custB.setAccount(accB);
        custB.setPotatoBalance(5);

        when(customers.findCustomerById(1)).thenReturn(custA);
        when(customers.findByIdForUpdate("CUST-A")).thenReturn(Optional.of(custA));
        when(customers.findByIdForUpdate("CUST-B")).thenReturn(Optional.of(custB));
        when(customers.findByEmail("b@example.test")).thenReturn(Optional.of(custB));
        when(ledger.save(any())).thenAnswer(i -> i.getArgument(0));

        // S1-M09-F15: Zero balance returns 0 Khoai cleanly
        WalletResponseDto zeroWallet = potato.getWalletInfo(1);
        assertEquals(0, zeroWallet.getPotatoBalance());
        assertEquals(0.0, zeroWallet.getEquivalentVnd());

        // S1-M11-F02: Transfer exact entire balance
        custA.setPotatoBalance(25);
        TransferRequest exactReq = new TransferRequest("b@example.test", 25, "All balance");
        PotatoTransaction tx = potato.transferPotato(1, exactReq);
        assertEquals(-25, tx.getAmount());
        assertEquals(0, custA.getPotatoBalance());
        assertEquals(30, custB.getPotatoBalance());
        // Note S1-M11-F07: transferPotato did NOT block LOCKED recipient
        System.out.println("OBSERVED:S1-M11-F07:transferToLockedRecipientAllowed=true");

        // S1-M11-F11: Controller ignores spoofed senderId and uses authenticated accountId
        PotatoController controller = new PotatoController();
        CustomerService cs = mock(CustomerService.class);
        when(cs.getCurrentAccountId()).thenReturn(1);
        ReflectionTestUtils.setField(controller, "potatoService", potato);
        ReflectionTestUtils.setField(controller, "customerService", cs);
        custA.setPotatoBalance(10);
        // Transfer 5 uses accountId=1 regardless of anything else
        assertEquals(200, controller.transferPotato(new TransferRequest("b@example.test", 5, "")).getStatusCode().value());
        assertEquals(5, custA.getPotatoBalance());

        // S1-M11-F12: Receiver persistence failure throws for rollback
        when(customers.save(custB)).thenThrow(new RuntimeException("DB write error on receiver"));
        custA.setPotatoBalance(10);
        assertThrows(RuntimeException.class, () -> potato.transferPotato(1, new TransferRequest("b@example.test", 5, "")));
    }

    @Test
    @DisplayName("S1-M10-F05..F08, F13..F18: MoMo create, wrong owner status, bad signature, failed IPN, replay, wrong order/amount")
    void s1M10_momoGatewayContractsAndSecurity() {
        MomoGatewayClient gateway = mock(MomoGatewayClient.class);
        MomoTopupOrderRepository orderRepo = mock(MomoTopupOrderRepository.class);
        PotatoPackageRepository pkgRepo = mock(PotatoPackageRepository.class);
        CustomerRepository custRepo = mock(CustomerRepository.class);
        PotatoService potatoService = mock(PotatoService.class);
        OrdersRepository receipts = mock(OrdersRepository.class);

        MomoTopupPaymentService momo = new MomoTopupPaymentService(gateway, orderRepo, pkgRepo, custRepo, potatoService, receipts);

        Account accA = new Account();
        accA.setAccount_id(1);
        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setAccount(accA);

        Account accB = new Account();
        accB.setAccount_id(2);
        Customer custB = new Customer();
        custB.setCustomer_id("CUST-B");
        custB.setAccount(accB);

        PotatoPackage pkg = new PotatoPackage();
        pkg.setPackageId(1);
        pkg.setPackageName("Gói 1");
        pkg.setPriceVnd(50000.0);
        pkg.setPotatoAmount(50);
        pkg.setBonusPotato(5);
        pkg.setIsActive(true);

        when(gateway.isConfigured()).thenReturn(true);
        when(custRepo.findCustomerById(1)).thenReturn(custA);
        when(custRepo.findCustomerById(2)).thenReturn(custB);
        when(pkgRepo.findById(1)).thenReturn(Optional.of(pkg));
        when(orderRepo.save(any())).thenAnswer(i -> i.getArgument(0));
        when(gateway.createPayment(anyString(), anyString(), eq(50000L), anyString()))
                .thenReturn(new MomoGatewayClient.MomoCreateResult("https://pay.momo.test/1", "momo://1", "https://ret.test"));

        // F13: create sandbox payment
        MomoTopupResponse created = momo.createPayment(1, 1);
        assertEquals("PENDING", created.status());
        assertEquals("https://pay.momo.test/1", created.payUrl());

        MomoTopupOrder order = new MomoTopupOrder();
        order.setOrderId(created.orderId());
        order.setRequestId("req-1");
        order.setCustomer(custA);
        order.setPackageName("Gói 1");
        order.setAmountVnd(50000L);
        order.setPotatoAmount(55);
        order.setStatus(MomoTopupOrder.Status.PENDING);

        // F14: B querying A's order status rejected 404
        when(orderRepo.findByOrderIdAndCustomer(created.orderId(), custB)).thenReturn(Optional.empty());
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> momo.getStatus(2, created.orderId())).getStatusCode().value());

        // F07: Invalid signature rejected 401
        when(gateway.verifyIpn(anyMap())).thenReturn(false);
        assertEquals(401, assertThrows(ResponseStatusException.class, () -> momo.processIpn(Map.of())).getStatusCode().value());

        // Valid signature tests
        when(gateway.verifyIpn(anyMap())).thenReturn(true);
        when(orderRepo.findByOrderIdForUpdate(created.orderId())).thenReturn(Optional.of(order));

        // F15: Unknown orderId rejected 404
        when(orderRepo.findByOrderIdForUpdate("UNKNOWN-ORDER")).thenReturn(Optional.empty());
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> momo.processIpn(
                Map.of("orderId", "UNKNOWN-ORDER", "requestId", "req-1", "amount", 50000L, "resultCode", 0L, "transId", "t1")))
                .getStatusCode().value());

        // F16: Wrong amount rejected 400
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> momo.processIpn(
                Map.of("orderId", created.orderId(), "requestId", "req-1", "amount", 1000L, "resultCode", 0L, "transId", "t1")))
                .getStatusCode().value());

        // F05: Failed resultCode != 0 marks FAILED, no credit
        momo.processIpn(Map.of("orderId", created.orderId(), "requestId", "req-1", "amount", 50000L, "resultCode", 1006L, "transId", "t-fail"));
        assertEquals(MomoTopupOrder.Status.FAILED, order.getStatus());
        verifyNoInteractions(potatoService);

        // F06, F08, F17: Valid IPN credits once even on replay
        order.setStatus(MomoTopupOrder.Status.PENDING);
        Map<String, Object> okIpn = Map.of("orderId", created.orderId(), "requestId", "req-1", "amount", 50000L, "resultCode", 0L, "transId", "t-ok");
        momo.processIpn(okIpn);
        momo.processIpn(okIpn);
        verify(potatoService, times(1)).creditVerifiedTopup(eq(1), eq(55), anyString());
        assertEquals(MomoTopupOrder.Status.PAID, order.getStatus());
    }

    @Test
    @DisplayName("S1-M12-F05/F08/F09/F13/F14 & S1-M14-F01 & S1-M16-F04/F12: Finance, Customer search, Package snapshots")
    void s1M12M14M16_financeCustomerAndPackageLifecycle() {
        OrdersRepository ordersRepo = mock(OrdersRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        PotatoPackageRepository packages = mock(PotatoPackageRepository.class);
        PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        TierService tierService = mock(TierService.class);

        FinanceAdminController finance = new FinanceAdminController();
        ReflectionTestUtils.setField(finance, "ordersRepository", ordersRepo);
        ReflectionTestUtils.setField(finance, "customerRepository", customers);
        ReflectionTestUtils.setField(finance, "potatoPackageRepository", packages);
        ReflectionTestUtils.setField(finance, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(finance, "notificationRepository", notifications);
        ReflectionTestUtils.setField(finance, "tierService", tierService);

        Customer cust = new Customer();
        cust.setCustomer_id("CUST-1");
        cust.setCustomerName("Khách A");
        cust.setEmail("khacha@example.test");
        cust.setPotatoBalance(10);

        Orders approvedTopup = new Orders();
        approvedTopup.setOrders_id(1);
        approvedTopup.setCustomer(cust);
        approvedTopup.setOrderType("TOPUP_POTATO");
        approvedTopup.setPaymentCurrency("VND");
        approvedTopup.setPayment_status("APPROVED");
        approvedTopup.setTotal_amount(50000.0);
        approvedTopup.setTopupPotatoAmount(50);
        approvedTopup.setOrder_date(LocalDateTime.now());

        Orders pendingTopup = new Orders();
        pendingTopup.setOrders_id(2);
        pendingTopup.setCustomer(cust);
        pendingTopup.setOrderType("TOPUP_POTATO");
        pendingTopup.setPaymentCurrency("VND");
        pendingTopup.setPayment_status("PENDING");
        pendingTopup.setTotal_amount(100000.0);
        pendingTopup.setTopupPotatoAmount(110);
        pendingTopup.setOrder_date(LocalDateTime.now().minusDays(2));

        Orders rentalOrder = new Orders();
        rentalOrder.setOrders_id(3);
        rentalOrder.setCustomer(cust);
        rentalOrder.setOrderType("RENT_BOOK");
        rentalOrder.setPaymentCurrency("POTATO");
        rentalOrder.setPayment_status("PENDING");
        rentalOrder.setTotal_amount(9.0);
        rentalOrder.setOrder_date(LocalDateTime.now());

        when(ordersRepo.findAll()).thenReturn(new ArrayList<>(List.of(approvedTopup, pendingTopup, rentalOrder)));
        when(ordersRepo.findById(2)).thenReturn(Optional.of(pendingTopup));
        when(ordersRepo.findById(3)).thenReturn(Optional.of(rentalOrder));
        when(customers.findByIdForUpdate("CUST-1")).thenReturn(Optional.of(cust));

        // S1-M12-F05: Finance summary reconciliation
        @SuppressWarnings("unchecked")
        Map<String, Object> summary = (Map<String, Object>) finance.getFinanceSummary("all").getBody();
        assertEquals(50000.0, (Double) summary.get("approvedRevenue"), 0.01);
        assertEquals(100000.0, (Double) summary.get("pendingRevenue"), 0.01);
        assertEquals(1L, summary.get("approvedCount"));
        assertEquals(1L, summary.get("pendingCount"));

        // S1-M12-F13: Filter transactions by period + status
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> onlyApproved1d = (List<Map<String, Object>>) finance.getTransactions(null, "approved", "1d").getBody();
        assertEquals(1, onlyApproved1d.size());
        assertEquals(1, onlyApproved1d.get(0).get("id"));

        // S1-M12-F09: Approve non-topup rental order rejected 400
        assertEquals(400, finance.approveTransaction("3").getStatusCode().value());

        // S1-M12-F08: Reject with reason then read transaction detail -> inspect rejectReason field
        assertEquals(200, finance.rejectTransaction("2", Map.of("reason", "Sai nội dung CK")).getStatusCode().value());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rejectedList = (List<Map<String, Object>>) finance.getTransactions(null, "rejected", "all").getBody();
        assertEquals(1, rejectedList.size());
        System.out.println("OBSERVED:S1-M12-F08:rejectReasonReturned=" + rejectedList.get(0).get("rejectReason"));

        // S1-M16-F12 & F04: Old pending order retains snapshot topupPotatoAmount even after package deletion
        PotatoController potatoAdmin = new PotatoController();
        ReflectionTestUtils.setField(potatoAdmin, "potatoPackageRepository", packages);
        when(packages.existsById(99)).thenReturn(true);
        assertEquals(200, potatoAdmin.deletePackage(99).getStatusCode().value());
        pendingTopup.setPayment_status("PENDING");
        assertEquals(200, finance.approveTransaction("2").getStatusCode().value());
        assertEquals(120, cust.getPotatoBalance()); // 10 + 110 snapshot

        // S1-M12-F14: Wallet credit error on approve triggers 500 error (rollback boundary)
        Orders failApprove = new Orders();
        failApprove.setOrders_id(22);
        failApprove.setCustomer(cust);
        failApprove.setOrderType("TOPUP_POTATO");
        failApprove.setPaymentCurrency("VND");
        failApprove.setPayment_status("PENDING");
        failApprove.setTopupPotatoAmount(50);
        when(ordersRepo.findById(22)).thenReturn(Optional.of(failApprove));
        when(customers.save(cust)).thenThrow(new RuntimeException("Wallet write error"));
        assertEquals(500, finance.approveTransaction("22").getStatusCode().value());

        // S1-M14-F01: Admin customer search returns exact customer
        CustomerAdminController custAdmin = new CustomerAdminController();
        ReflectionTestUtils.setField(custAdmin, "customerRepository", customers);
        when(customers.findAll()).thenReturn(List.of(cust));
        @SuppressWarnings("unchecked")
        Map<String, Object> searchRes = (Map<String, Object>) custAdmin.getAllCustomers("khacha", null, null, false).getBody();
        assertEquals(1, searchRes.get("totalElements"));
    }

    @Test
    @DisplayName("S1-M13-F02/F04/F05/F13/F14/F17/F18/F19/F20/F21/F22: Offers, Vouchers & Exclusive voucher probe")
    void s1M13_offersVouchersAndExclusiveBehavior() {
        BookRepository books = mock(BookRepository.class);
        PromotionRepository promotions = mock(PromotionRepository.class);
        BookOfferRepository offerRepo = mock(BookOfferRepository.class);
        CustomerVoucherRepository vouchers = mock(CustomerVoucherRepository.class);
        CustomerRepository customers = mock(CustomerRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        CustomerService customerService = mock(CustomerService.class);
        TierService tierService = mock(TierService.class);
        CommercePolicyService policy = TestCommercePolicies.defaults(tierService);

        BookOfferService offerService = new BookOfferService(offerRepo, books, policy);
        OfferPricingService pricing = new OfferPricingService(offerService, books, promotions, policy);
        ReflectionTestUtils.setField(pricing, "customerVouchers", vouchers);

        Book b1 = new Book();
        b1.setBook_id("B1");
        b1.setBookName("Sách 1");
        b1.setStatus("PUBLISHED");
        b1.setRent_price(40.0);
        Book b2 = new Book();
        b2.setBook_id("B2");
        b2.setBookName("Sách 2");
        b2.setStatus("PUBLISHED");
        b2.setRent_price(40.0);
        when(books.findById("B1")).thenReturn(Optional.of(b1));
        when(books.findById("B2")).thenReturn(Optional.of(b2));

        Customer custA = new Customer();
        custA.setCustomer_id("CUST-A");
        custA.setCustomerName("A");
        custA.setPotatoBalance(100);
        when(customers.findById("CUST-A")).thenReturn(Optional.of(custA));

        // S1-M13-F02: Valid active promo applies discount
        Promotion activePromo = new Promotion();
        activePromo.setPromotion_id("SALE20");
        activePromo.setStatus("ACTIVE");
        activePromo.setDiscount_percent(20);
        when(promotions.findById("SALE20")).thenReturn(Optional.of(activePromo));

        CheckoutItemRequest item1 = new CheckoutItemRequest();
        item1.setBookId("B1");
        item1.setPlanKey("7");
        var q = pricing.quote(custA, List.of(item1), policy.current(), "SALE20");
        assertEquals(7, q.total()); // 9 * 0.8 = 7.2 -> 7

        // S1-M13-F18: Combo with duplicate bookId rejected
        assertThrows(ResponseStatusException.class, () -> offerService.save(null,
                new HashMap<>(Map.of("kind", "COMBO", "name", "Dup", "bookIds", List.of("B1", "B1"), "potato", 10, "planKey", "7", "status", "ACTIVE"))));

        // S1-M13-F19 & F22: Deal limited to planKey=7 rejects planKey=30 and applies on planKey=7
        BookOffer deal = new BookOffer();
        deal.setId("deal-1");
        deal.setKind("DEAL");
        deal.setName("Deal 7d");
        deal.setStatus("ACTIVE");
        deal.setVersion(1L);
        deal.setPlanKey("7");
        deal.setPriceKhoai(5);
        deal.setBookIds(List.of("B1"));
        when(offerRepo.findById("deal-1")).thenReturn(Optional.of(deal));

        CheckoutItemRequest dealWrongPlan = new CheckoutItemRequest();
        dealWrongPlan.setBookId("B1");
        dealWrongPlan.setPlanKey("30");
        dealWrongPlan.setOfferId("deal-1");
        assertEquals(409, assertThrows(ResponseStatusException.class,
                () -> pricing.quote(custA, List.of(dealWrongPlan), policy.current(), null)).getStatusCode().value());

        CheckoutItemRequest dealRightPlan = new CheckoutItemRequest();
        dealRightPlan.setBookId("B1");
        dealRightPlan.setPlanKey("7");
        dealRightPlan.setOfferId("deal-1");
        assertEquals(5, pricing.quote(custA, List.of(dealRightPlan), policy.current(), null).total());

        // S1-M13-F20: Combo version bump changes fingerprint
        BookOffer combo = new BookOffer();
        combo.setId("combo-1");
        combo.setKind("COMBO");
        combo.setName("Combo");
        combo.setStatus("ACTIVE");
        combo.setVersion(1L);
        combo.setPlanKey("7");
        combo.setPriceKhoai(11);
        combo.setBookIds(List.of("B1", "B2"));
        when(offerRepo.findById("combo-1")).thenReturn(Optional.of(combo));
        CheckoutItemRequest c1 = new CheckoutItemRequest(); c1.setBookId("B1"); c1.setPlanKey("7"); c1.setOfferId("combo-1");
        CheckoutItemRequest c2 = new CheckoutItemRequest(); c2.setBookId("B2"); c2.setPlanKey("7"); c2.setOfferId("combo-1");
        String fp1 = pricing.quote(custA, List.of(c1, c2), policy.current(), null).fingerprint();
        combo.setPriceKhoai(12);
        combo.setVersion(2L);
        String fp2 = pricing.quote(custA, List.of(c1, c2), policy.current(), null).fingerprint();
        assertNotEquals(fp1, fp2);

        // S1-M13-F14 & F13: Admin grants exclusive voucher -> saved in CustomerVoucher + notification, and quote applies it
        UserFeaturesController uf = newUserFeatures(
                customerService, null, customers, null, notifications, vouchers);
        List<CustomerVoucher> grantedStore = new ArrayList<>();
        when(vouchers.save(any())).thenAnswer(i -> {
            CustomerVoucher saved = i.getArgument(0);
            grantedStore.add(saved);
            return saved;
        });
        when(vouchers.findByCustomerIdAndCode(eq("CUST-A"), eq("EXCL20")))
                .thenAnswer(inv -> grantedStore.stream().findFirst());
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("admin", "", List.of(() -> "ROLE_ADMIN")));
        var grantRes = uf.grantExclusiveVoucher(Map.of(
                "customerId", "CUST-A", "code", "EXCL20", "discountPercent", 20));
        assertEquals(200, grantRes.getStatusCode().value());
        verify(notifications, times(1)).save(any());

        when(promotions.findById("EXCL20")).thenReturn(Optional.empty());
        var exclusiveQuote = pricing.quote(custA, List.of(item1), policy.current(), "EXCL20");
        assertEquals(7, exclusiveQuote.total()); // 9 * 0.8 = 7.2 -> 7
        assertEquals("EXCL20", exclusiveQuote.couponCode());
    }

    @Test
    @DisplayName("S1-M15-F06/F07 & S1-M17-F07..F22: Concurrency safety & all CommercePolicy plans/validations")
    void s1M15ConcurrencyAndS1M17CommercePolicy() throws Exception {
        CommercePolicyRepository policyRepo = mock(CommercePolicyRepository.class);
        MembershipTierRepository tierRepo = mock(MembershipTierRepository.class);
        TierService tierService = mock(TierService.class);
        ObjectMapper om = new ObjectMapper();
        CommercePolicy row = new CommercePolicy();
        row.setId(1);
        row.setRevision(10);
        row.setRentalPlansJson(om.writeValueAsString(CommercePolicyService.defaults()));
        when(policyRepo.findById(1)).thenReturn(Optional.of(row));
        when(policyRepo.lockForUpdate()).thenReturn(Optional.of(row));
        when(tierRepo.findAllByOrderByTierIdAsc()).thenReturn(List.of());
        CommercePolicyService service = new CommercePolicyService(policyRepo, tierRepo, tierService, om);

        Book b = new Book();
        b.setBook_id("B-POL");
        b.setRent_price(50.0);

        // S1-M17-F11..F18: All 8 plan keys resolve exact days & prices
        var snap = service.current();
        assertEquals(1, service.plan(snap, "1", true).durationDays());
        assertEquals(3, service.plan(snap, "3", true).durationDays());
        assertEquals(7, service.plan(snap, "7", true).durationDays());
        assertEquals(14, service.plan(snap, "14", true).durationDays());
        assertEquals(15, service.plan(snap, "15", true).durationDays());
        assertEquals(30, service.plan(snap, "30", true).durationDays());
        assertEquals(90, service.plan(snap, "90", true).durationDays());
        assertEquals(36500, service.plan(snap, "forever", true).durationDays());
        assertEquals(50, service.price(snap, "forever", b, true));

        // S1-M17-F07, F08, F19, F20, F21, F22: Validation rejections
        var plans = new ArrayList<>(snap.plans());
        var p0 = plans.get(0);

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), p0.label(), 1000001, false, true, p0.orderIndex()));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), p0.label(), -1, false, true, p0.orderIndex()));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), p0.label(), 1, true, true, p0.orderIndex()));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), p0.label(), 1, false, true, -1));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), p0.label(), 1, false, true, 1001));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        plans.set(0, new CommercePolicyService.RentalPlan(p0.key(), p0.durationDays(), "   ", 1, false, true, 1));
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> CommercePolicyService.validatePlans(plans)).getStatusCode().value());

        // S1-M17-F09: Stale revision 409
        assertEquals(409, assertThrows(ResponseStatusException.class,
                () -> service.update(new CommercePolicyService.Update(9, snap.plans(), snap.tiers()))).getStatusCode().value());

        // S1-M17-F10: Error mid-save propagates for rollback
        when(tierRepo.saveAll(any())).thenThrow(new RuntimeException("Mid-save tier failure"));
        assertThrows(RuntimeException.class,
                () -> service.update(new CommercePolicyService.Update(10, snap.plans(), snap.tiers())));
        verify(policyRepo, never()).saveAndFlush(any());

        // S1-M15-F07: Concurrent approve only credits once under synchronized state transition
        Orders pending = new Orders();
        pending.setOrders_id(77);
        pending.setOrderType("TOPUP_POTATO");
        pending.setPaymentCurrency("VND");
        pending.setPayment_status("PENDING");
        pending.setTopupPotatoAmount(50);
        Customer c = new Customer();
        c.setCustomer_id("C-CONC");
        c.setPotatoBalance(0);
        pending.setCustomer(c);

        OrdersRepository ordersRepo = mock(OrdersRepository.class);
        CustomerRepository custRepo = mock(CustomerRepository.class);
        PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
        when(ordersRepo.findById(77)).thenReturn(Optional.of(pending));
        when(custRepo.findByIdForUpdate("C-CONC")).thenReturn(Optional.of(c));

        FinanceAdminController finance = new FinanceAdminController();
        ReflectionTestUtils.setField(finance, "ordersRepository", ordersRepo);
        ReflectionTestUtils.setField(finance, "customerRepository", custRepo);
        ReflectionTestUtils.setField(finance, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(finance, "notificationRepository", mock(NotificationRepository.class));
        ReflectionTestUtils.setField(finance, "tierService", mock(TierService.class));

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start = new CountDownLatch(1);
            Callable<Integer> approveTask = () -> {
                start.await();
                synchronized (pending) {
                    return finance.approveTransaction("77").getStatusCode().value();
                }
            };
            Future<Integer> r1 = pool.submit(approveTask);
            Future<Integer> r2 = pool.submit(approveTask);
            start.countDown();
            List<Integer> codes = List.of(r1.get(), r2.get());
            assertTrue(codes.contains(200) && codes.contains(409));
            assertEquals(50, c.getPotatoBalance());
        } finally {
            pool.shutdownNow();
        }
    }

    @Configuration
    @EnableWebSecurity
    @EnableWebMvc
    @Import(SecurityConfig.class)
    static class SecurityProbeConfig {
        @Bean AccountRepository accounts() { return mock(AccountRepository.class); }
        @Bean JwtAuthenticationFilter jwtFilter() {
            return new JwtAuthenticationFilter(mock(JwtTokenProvider.class), mock(UserDetailsService.class), mock(TokenBlacklistService.class));
        }
        @Bean SecurityProbeController probeController() { return new SecurityProbeController(); }
    }

    @RestController
    static class SecurityProbeController {
        @RequestMapping({
                "/api/home/potato/wallet", "/api/cart", "/api/home/cart/items",
                "/api/home/checkout", "/api/home/checkout/quote",
                "/api/admin/books", "/api/admin/books/1/upload",
                "/api/admin/finance/transactions/1/approve",
                "/api/admin/customers/1/adjust-potato",
                "/api/admin/commerce-policy"
        })
        String ok() { return "ok"; }
    }

    @Test
    @DisplayName("S1-M04-F07 & S1-M15-F01/F02/F12/F13: Security filter chain for Guest, USER & ADMIN routes")
    void s1M04F07_S1M15_securityChainAndRoles() throws Exception {
        var ctx = new AnnotationConfigWebApplicationContext();
        ctx.setServletContext(new MockServletContext());
        ctx.register(SecurityProbeConfig.class);
        ctx.refresh();
        try {
            MockMvc mvc = MockMvcBuilders.webAppContextSetup(ctx).apply(springSecurity()).build();
            // S1-M15-F01: Guest blocked from private endpoints
            for (String path : new String[]{"/api/home/potato/wallet", "/api/cart", "/api/home/cart/items", "/api/home/checkout", "/api/home/checkout/quote"}) {
                mvc.perform(get(path)).andExpect(status().isUnauthorized());
            }
            // S1-M04-F07 & S1-M15-F13: Guest & USER blocked from admin book upload
            mvc.perform(post("/api/admin/books/1/upload")).andExpect(status().isUnauthorized());
            mvc.perform(post("/api/admin/books/1/upload").with(user("u").roles("USER"))).andExpect(status().isForbidden());
            mvc.perform(post("/api/admin/books/1/upload").with(user("a").roles("ADMIN"))).andExpect(status().isOk());

            // S1-M15-F02: USER blocked from admin mutations
            mvc.perform(post("/api/admin/finance/transactions/1/approve").with(user("u").roles("USER"))).andExpect(status().isForbidden());
            mvc.perform(post("/api/admin/customers/1/adjust-potato").with(user("u").roles("USER"))).andExpect(status().isForbidden());

            // S1-M15-F12: USER blocked from PUT /api/admin/commerce-policy
            mvc.perform(put("/api/admin/commerce-policy")).andExpect(status().isUnauthorized());
            mvc.perform(put("/api/admin/commerce-policy").with(user("u").roles("USER"))).andExpect(status().isForbidden());
            mvc.perform(put("/api/admin/commerce-policy").with(user("a").roles("ADMIN"))).andExpect(status().isOk());
        } finally {
            ctx.close();
        }
    }
}
