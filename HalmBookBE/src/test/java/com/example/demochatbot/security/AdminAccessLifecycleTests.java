package com.example.demochatbot.security;

import com.example.demochatbot.config.JwtAuthenticationFilter;
import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.controller.*;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.account.CustomUserDetails;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import com.example.demochatbot.service.book.BookService;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.order.OrderService;
import com.example.demochatbot.service.order.OrderServiceImpl;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.test.util.ReflectionTestUtils;
import java.time.LocalDateTime;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AdminAccessLifecycleTests {
    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }

    @Test void legacyRentalServesItsOriginalAndMissingBooksNeverServeTheSample() throws Exception {
        HomeController home = new HomeController();
        CustomerService customer = mock(CustomerService.class);
        OrderService orders = mock(OrderService.class);
        BookService books = mock(BookService.class);
        ReflectionTestUtils.setField(home, "customerService", customer);
        ReflectionTestUtils.setField(home, "orderService", orders);
        ReflectionTestUtils.setField(home, "bookService", books);
        assertEquals(401, home.getBookContent("PS005").getStatusCode().value());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("reader", "", List.of()));
        when(customer.getCurrentAccountId()).thenReturn(1);
        when(orders.checkBookAccess(eq(1), anyString())).thenReturn(true);
        for (String id : List.of("PS005", "missing")) {
            Book book = new Book(); book.setBook_id(id); book.setFileFormat("EPUB");
            book.setPdf_url("/api/books/" + id + "/content");
            when(books.findBookById(id)).thenReturn(book);
        }
        var response = home.getBookContent("PS005");
        assertEquals(200, response.getStatusCode().value());
        assertEquals("application/epub+zip", response.getHeaders().getContentType().toString());
        var original = assertInstanceOf(org.springframework.core.io.Resource.class, response.getBody());
        assertEquals("PS005.epub", original.getFilename());
        try (var stream = original.getInputStream()) {
            assertArrayEquals(new byte[] {'P', 'K', 3, 4}, stream.readNBytes(4));
        }
        assertEquals(404, home.getBookContent("missing").getStatusCode().value());
    }

    @Test void adminLockBlocksTheExistingJwtAndUnlockAllowsANewRequest() throws Exception {
        Account account = new Account(); account.setUsername("reader"); account.setStatus("ACTIVE");
        Customer customer = new Customer(); customer.setAccount(account);
        CustomerRepository customers = mock(CustomerRepository.class);
        when(customers.findById("customer")).thenReturn(Optional.of(customer));
        CustomerAdminController admin = new CustomerAdminController();
        ReflectionTestUtils.setField(admin, "customerRepository", customers);
        ReflectionTestUtils.setField(admin, "accountRepository", mock(AccountRepository.class));
        JwtTokenProvider tokens = mock(JwtTokenProvider.class);
        when(tokens.validateToken("existing")).thenReturn(true);
        when(tokens.getEmailFromJWT("existing")).thenReturn("reader");
        UserDetailsService users = mock(UserDetailsService.class);
        when(users.loadUserByUsername("reader")).thenAnswer(call -> new CustomUserDetails(account));
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(tokens, users, mock(TokenBlacklistService.class));

        assertEquals(200, admin.toggleLockCustomer("customer").getStatusCode().value());
        assertEquals("LOCKED", account.getStatus());
        MockHttpServletResponse locked = new MockHttpServletResponse();
        AtomicBoolean reached = new AtomicBoolean();
        filter.doFilter(request("existing"), locked, (req, res) -> reached.set(true));
        assertEquals(423, locked.getStatus()); assertTrue(locked.getContentAsString().contains("ACCOUNT_LOCKED"));
        assertFalse(reached.get()); assertNull(SecurityContextHolder.getContext().getAuthentication());

        admin.toggleLockCustomer("customer");
        filter.doFilter(request("existing"), new MockHttpServletResponse(), (req, res) -> reached.set(true));
        assertTrue(reached.get()); assertEquals("ACTIVE", account.getStatus());
    }

    private MockHttpServletRequest request(String token) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
        request.addHeader("Authorization", "Bearer " + token); return request;
    }

    @Test void readingRoutesRejectAnonymousAndUnownedBooksBeforeLoadingFiles() {
        HomeController home = new HomeController();
        CustomerService current = mock(CustomerService.class);
        OrderService orders = mock(OrderService.class);
        BookService books = mock(BookService.class);
        ReflectionTestUtils.setField(home, "customerService", current);
        ReflectionTestUtils.setField(home, "orderService", orders);
        ReflectionTestUtils.setField(home, "bookService", books);
        assertEquals(401, home.getBookReadUrl("book").getStatusCode().value());
        assertEquals(401, home.getBookContent("book").getStatusCode().value());
        verifyNoInteractions(current, orders, books);

        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("reader", "", List.of()));
        when(current.getCurrentAccountId()).thenReturn(1);
        assertEquals(403, home.getBookReadUrl("book").getStatusCode().value());
        assertEquals(403, home.getBookContent("book").getStatusCode().value());
        verifyNoInteractions(books);
    }

    @Test void localContentIsServedOnlyWhileItsReadingPermissionIsActive() throws Exception {
        Path directory = Path.of("uploads", "pdfs");
        Files.createDirectories(directory);
        Path file = Files.createTempFile(directory, "access-test-", ".pdf");
        try {
            Files.writeString(file, "%PDF-1.4 synthetic access fixture");
            Book book = new Book(); book.setBook_id("book"); book.setPdfPublicId("local:pdfs/" + file.getFileName());
            CustomerService current = mock(CustomerService.class); when(current.getCurrentAccountId()).thenReturn(1);
            OrderService orders = mock(OrderService.class); when(orders.checkBookAccess(1, "book")).thenReturn(true);
            BookService books = mock(BookService.class); when(books.findBookById("book")).thenReturn(book);
            HomeController home = new HomeController();
            ReflectionTestUtils.setField(home, "customerService", current);
            ReflectionTestUtils.setField(home, "orderService", orders);
            ReflectionTestUtils.setField(home, "bookService", books);
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("reader", "", List.of()));
            var allowed = home.getBookContent("book");
            assertEquals(200, allowed.getStatusCode().value());
            assertTrue(allowed.getHeaders().getCacheControl().contains("no-store"));
            assertEquals(Files.readString(file), ((org.springframework.core.io.Resource) allowed.getBody()).getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
            when(orders.checkBookAccess(1, "book")).thenReturn(false);
            assertEquals(403, home.getBookContent("book").getStatusCode().value());
            verify(books, times(1)).findBookById("book");
        } finally { Files.deleteIfExists(file); }
    }

    @Test void missingContentReturnsNotFoundInsteadOfTheBundledSamplePdf() {
        Book book = new Book(); book.setBook_id("missing"); book.setFileFormat("EPUB");
        BookService books = mock(BookService.class); when(books.findBookById("missing")).thenReturn(book);
        CustomerService current = mock(CustomerService.class); when(current.getCurrentAccountId()).thenReturn(1);
        OrderService orders = mock(OrderService.class); when(orders.checkBookAccess(1, "missing")).thenReturn(true);
        HomeController home = new HomeController();
        ReflectionTestUtils.setField(home, "customerService", current);
        ReflectionTestUtils.setField(home, "orderService", orders);
        ReflectionTestUtils.setField(home, "bookService", books);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("reader", "", List.of()));
        assertEquals(404, home.getBookContent("missing").getStatusCode().value());
    }

    @Test void revokeStopsDownloadsAndKeepsItsStatusAfterExpiry() {
        Customer owner = new Customer(); owner.setCustomer_id("owner");
        Book book = new Book(); book.setBook_id("book"); book.setBookName("Fixture");
        Access_Record record = new Access_Record(); record.setAccess_record_id(7); record.setCustomer(owner);
        record.setBook(book); record.setStatus("ACTIVE"); record.setEnd_date(LocalDateTime.now().plusDays(7));
        CustomerRepository customers = mock(CustomerRepository.class);
        when(customers.findCustomerById(1)).thenReturn(owner);
        when(customers.findByIdForUpdate("owner")).thenReturn(Optional.of(owner));
        AccessRecordRepository access = mock(AccessRecordRepository.class);
        when(access.findByCustomerIdAndBookId("owner", "book")).thenReturn(Optional.of(record));
        when(access.findByCustomerOrderByLastReadAtDesc(owner)).thenReturn(List.of(record));
        when(access.findByIdForUpdate(7)).thenReturn(Optional.of(record));
        OrderServiceImpl orders = new OrderServiceImpl();
        com.example.demochatbot.support.TestReadingProgress.inject(orders);
        ReflectionTestUtils.setField(orders, "customerRepository", customers);
        ReflectionTestUtils.setField(orders, "accessRecordRepository", access);
        CustomerService current = mock(CustomerService.class); when(current.getCurrentAccountId()).thenReturn(1);
        HomeController home = new HomeController();
        ReflectionTestUtils.setField(home, "customerService", current);
        ReflectionTestUtils.setField(home, "orderService", orders);
        BookService books = mock(BookService.class); book.setFileFormat("PDF");
        when(books.findBookById("book")).thenReturn(book);
        when(books.findBookDetailById("book")).thenReturn(com.example.demochatbot.dto.BookDto.fromEntity(book));
        ReflectionTestUtils.setField(home, "bookService", books);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("reader", "", List.of()));
        var before = home.getBookReadUrl("book");
        assertEquals(200, before.getStatusCode().value());
        assertEquals("/api/home/books/book/content", ((Map<?, ?>) before.getBody()).get("readUrl"));
        assertTrue(before.getHeaders().getCacheControl().contains("no-store"));
        verify(books, never()).getBookReadUrl(anyString());

        BookRentalAdminController admin = new BookRentalAdminController();
        ReflectionTestUtils.setField(admin, "accessRecordRepository", access);
        ReflectionTestUtils.setField(admin, "customerRepository", customers);
        NotificationRepository notifications = mock(NotificationRepository.class);
        ReflectionTestUtils.setField(admin, "notificationRepository", notifications);
        assertEquals(200, admin.revokeRental(7).getStatusCode().value());
        assertEquals("REVOKED", record.getStatus());
        assertEquals(403, home.getBookReadUrl("book").getStatusCode().value());
        assertEquals(403, home.getBookContent("book").getStatusCode().value());
        assertEquals(409, admin.revokeRental(7).getStatusCode().value());
        verify(notifications, times(1)).save(any());
        record.setEnd_date(LocalDateTime.now().minusDays(1));
        assertFalse(orders.checkBookAccess(1, "book"));
        assertEquals("REVOKED", orders.getCustomerBookshelf(1).getFirst().getStatus());
        assertEquals("REVOKED", record.getStatus());
    }

    @Test void accessDetailDoesNotRewriteRevokedRecordsAsExpired() {
        Customer owner = new Customer(); owner.setCustomer_id("owner");
        Access_Record record = new Access_Record(); record.setStatus("REVOKED"); record.setEnd_date(LocalDateTime.now().minusDays(1));
        CustomerService current = mock(CustomerService.class); when(current.getCurrentAccountId()).thenReturn(1);
        CustomerRepository customers = mock(CustomerRepository.class); when(customers.findCustomerById(1)).thenReturn(owner);
        AccessRecordRepository access = mock(AccessRecordRepository.class);
        when(access.findByCustomerIdAndBookId("owner", "book")).thenReturn(Optional.of(record));
        UserFeaturesController controller = new UserFeaturesController(current, mock(OrderService.class), null, customers, access, null, null, null, null, null, null, null, null, null, null);
        com.example.demochatbot.support.TestReadingProgress.inject(controller);
        var response = controller.getBookAccessDetail("book");
        Map<?, ?> data = (Map<?, ?>) response.getBody();
        assertEquals(false, data.get("hasAccess")); assertEquals("REVOKED", data.get("status"));
        assertTrue(response.getHeaders().getCacheControl().contains("no-store"));
        verify(access, never()).save(any());
    }

    @Test void disabledAccountIsRejectedAndAdminCanReadBookAndAuthResponseHidesSecrets() throws Exception {
        Account disabled = new Account(); disabled.setUsername("reader"); disabled.setStatus("DISABLED");
        disabled.setPassword("$2a$10$secret"); disabled.setOtpCode("123456"); disabled.setOtpExpiration(LocalDateTime.now().plusMinutes(5));
        JwtTokenProvider tokens = mock(JwtTokenProvider.class);
        when(tokens.validateToken("tok")).thenReturn(true);
        when(tokens.getEmailFromJWT("tok")).thenReturn("reader");
        UserDetailsService users = mock(UserDetailsService.class);
        when(users.loadUserByUsername("reader")).thenReturn(new CustomUserDetails(disabled));
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(tokens, users, mock(TokenBlacklistService.class));

        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean reached = new AtomicBoolean();
        filter.doFilter(request("tok"), res, (r, s) -> reached.set(true));
        assertEquals(403, res.getStatus());
        assertTrue(res.getContentAsString().contains("ACCOUNT_DISABLED"));
        assertFalse(reached.get());

        String json = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(
                new com.example.demochatbot.dto.AuthResponse("jwt", disabled, null, "USER"));
        assertFalse(json.contains("$2a$10$secret"));
        assertFalse(json.contains("123456"));
        assertFalse(json.contains("otpExpiration"));

        HomeController home = new HomeController();
        CustomerService current = mock(CustomerService.class);
        OrderService orders = mock(OrderService.class);
        BookService books = mock(BookService.class);
        Book book = new Book(); book.setBook_id("B1"); book.setFileFormat("PDF");
        when(books.findBookDetailById("B1")).thenReturn(com.example.demochatbot.dto.BookDto.fromEntity(book));
        when(books.findBookById("B1")).thenReturn(book);
        ReflectionTestUtils.setField(home, "customerService", current);
        ReflectionTestUtils.setField(home, "orderService", orders);
        ReflectionTestUtils.setField(home, "bookService", books);
        ReflectionTestUtils.setField(home, "contentStore", new com.example.demochatbot.service.evaluate.BookContentStore());
        ReflectionTestUtils.setField(home, "coverageCatalog", mock(com.example.demochatbot.service.evaluate.CoverageCatalog.class));

        assertEquals(401, home.likeEvaluate(1).getStatusCode().value());

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("admin", "", List.of(() -> "ROLE_ADMIN")));
        assertEquals(200, home.getBookReadUrl("B1").getStatusCode().value());
    }
}
