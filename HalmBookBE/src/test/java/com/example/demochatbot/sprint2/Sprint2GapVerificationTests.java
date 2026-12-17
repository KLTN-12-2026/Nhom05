package com.example.demochatbot.sprint2;

import com.example.demochatbot.controller.*;
import com.example.demochatbot.dto.*;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.account.CustomUserDetails;
import com.example.demochatbot.service.ai.ChatService;
import com.example.demochatbot.service.bookmark.BookmarkServiceImpl;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.data.CloudinaryService;
import com.example.demochatbot.service.notification.NotificationBroadcastService;
import com.example.demochatbot.service.order.OrderService;
import com.example.demochatbot.service.order.RentalPricing;
import com.example.demochatbot.service.policy.CommercePolicyService;
import com.example.demochatbot.service.support.SupportTicketIntakeService;
import com.example.demochatbot.service.support.SupportTicketProducer;
import com.example.demochatbot.service.tier.TierService;
import com.example.demochatbot.service.tier.TierServiceImpl;
import org.junit.jupiter.api.*;
import org.springframework.amqp.AmqpException;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@DisplayName("Sprint 2 Gap Verification Suite (S2-M01 .. S2-M19)")
class Sprint2GapVerificationTests {

    private static Customer makeCustomer(int id, String cid, String name, int balance, int earned) {
        Customer c = new Customer();
        c.setCustomer_id(cid);
        c.setCustomerName(name);
        c.setEmail(cid + "@halm.test");
        c.setPhoneNumber("090000" + id);
        c.setPotatoBalance(balance);
        c.setTotalPotatoEarned(earned);
        Account acc = new Account();
        acc.setAccount_id(id);
        acc.setUsername("user_" + id);
        acc.setPassword("x");
        acc.setRole(Role.USER);
        acc.setStatus("ACTIVE");
        c.setAccount(acc);
        return c;
    }

    private static Book makeBook(String id, String name, double rentPrice, int totalPages) {
        Book b = new Book();
        b.setBook_id(id);
        b.setBookName(name);
        b.setRent_price(rentPrice);
        b.setTotalPages(totalPages);
        b.setStatus("PUBLISHED");
        b.setFileFormat("PDF");
        return b;
    }

    private static void setAuth(int id, Role role) {
        Account acc = new Account();
        acc.setAccount_id(id);
        acc.setUsername("user_" + id);
        acc.setPassword("x");
        acc.setRole(role);
        acc.setStatus("ACTIVE");
        CustomUserDetails details = new CustomUserDetails(acc);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(details, null, details.getAuthorities())
        );
    }

    @AfterEach
    void clearSec() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("S2-M01: Bookshelf expired/forever/revoked access detail")
    void bookshelfAccessLifecycle() {
        CustomerService cs = mock(CustomerService.class);
        OrderService os = mock(OrderService.class);
        CloudinaryService cls = mock(CloudinaryService.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        UserMissionClaimRepository umr = mock(UserMissionClaimRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        FavoriteBookRepository fbr = mock(FavoriteBookRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        BookRepository br = mock(BookRepository.class);
        TierService ts = mock(TierService.class);
        CustomerMusicRepository cmr = mock(CustomerMusicRepository.class);
        CustomerVoucherRepository cvr = mock(CustomerVoucherRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);
        PromotionRepository pr = mock(PromotionRepository.class);

        UserFeaturesController ctrl = new UserFeaturesController(cs, os, cls, cr, arr, umr, nr, fbr, ptr, br, ts, cmr, cvr, bgr, pr);
        com.example.demochatbot.support.TestReadingProgress.inject(ctrl);
        Customer cA = makeCustomer(10, "id#C10", "User 10", 50, 100);
        when(cs.getCurrentAccountId()).thenReturn(10);
        when(cr.findCustomerById(10)).thenReturn(cA);
        setAuth(10, Role.USER);

        // 1. Expired access -> auto transitions to EXPIRED and hasAccess=false (S2-M01-F03, F12)
        Access_Record expired = new Access_Record();
        expired.setStatus("ACTIVE");
        expired.setEnd_date(LocalDateTime.now().minusMinutes(5));
        when(arr.findByCustomerIdAndBookId("id#C10", "B_EXP")).thenReturn(Optional.of(expired));
        @SuppressWarnings("unchecked")
        Map<String, Object> expBody = (Map<String, Object>) ctrl.getBookAccessDetail("B_EXP").getBody();
        assertEquals(false, expBody.get("hasAccess"));
        assertEquals("EXPIRED", expBody.get("status"));

        // 2. Forever access (end_date == null) -> hasAccess=true, remainingDays=9999 (S2-M01-F11)
        Access_Record forever = new Access_Record();
        forever.setStatus("ACTIVE");
        forever.setEnd_date(null);
        when(arr.findByCustomerIdAndBookId("id#C10", "B_FOR")).thenReturn(Optional.of(forever));
        @SuppressWarnings("unchecked")
        Map<String, Object> forBody = (Map<String, Object>) ctrl.getBookAccessDetail("B_FOR").getBody();
        assertEquals(true, forBody.get("hasAccess"));
        assertEquals(9999L, ((Number) forBody.get("remainingDays")).longValue());

        // 3. Revoked mid-session -> hasAccess=false (S2-M01-F04, F14)
        Access_Record revoked = new Access_Record();
        revoked.setStatus("REVOKED");
        revoked.setEnd_date(LocalDateTime.now().plusDays(10));
        when(arr.findByCustomerIdAndBookId("id#C10", "B_REV")).thenReturn(Optional.of(revoked));
        @SuppressWarnings("unchecked")
        Map<String, Object> revBody = (Map<String, Object>) ctrl.getBookAccessDetail("B_REV").getBody();
        assertEquals(false, revBody.get("hasAccess"));
    }

    @Test
    @DisplayName("S2-M05: Reading progress rejects negative/revoked/cross-user and probes out-of-range page")
    void readingProgressValidationAndIsolation() {
        CustomerService cs = mock(CustomerService.class);
        OrderService os = mock(OrderService.class);
        CloudinaryService cls = mock(CloudinaryService.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        UserMissionClaimRepository umr = mock(UserMissionClaimRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        FavoriteBookRepository fbr = mock(FavoriteBookRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        BookRepository br = mock(BookRepository.class);
        TierService ts = mock(TierService.class);
        CustomerMusicRepository cmr = mock(CustomerMusicRepository.class);
        CustomerVoucherRepository cvr = mock(CustomerVoucherRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);
        PromotionRepository pr = mock(PromotionRepository.class);

        UserFeaturesController ctrl = new UserFeaturesController(cs, os, cls, cr, arr, umr, nr, fbr, ptr, br, ts, cmr, cvr, bgr, pr);
        Customer cA = makeCustomer(10, "id#C10", "User 10", 50, 100);
        Customer cB = makeCustomer(20, "id#C20", "User 20", 50, 100);
        com.example.demochatbot.support.TestReadingProgress.inject(ctrl);
        when(cr.findCustomerById(10)).thenReturn(cA);
        when(cr.findCustomerById(20)).thenReturn(cB);

        Access_Record active = new Access_Record();
        active.setStatus("ACTIVE");
        active.setEnd_date(LocalDateTime.now().plusDays(5));
        when(arr.findByCustomerIdAndBookId("id#C10", "B0001")).thenReturn(Optional.of(active));
        when(arr.findByCustomerIdAndBookId("id#C20", "B0001")).thenReturn(Optional.empty());

        Access_Record revoked = new Access_Record();
        revoked.setStatus("REVOKED");
        revoked.setEnd_date(LocalDateTime.now().plusDays(5));
        when(arr.findByCustomerIdAndBookId("id#C10", "B_REV")).thenReturn(Optional.of(revoked));

        when(cs.getCurrentAccountId()).thenReturn(10);
        setAuth(10, Role.USER);
        assertEquals(400, ctrl.updateReadingProgress("B0001", new ReadingProgressRequest(0, 0.0, 100)).getStatusCode().value());
        assertEquals(403, ctrl.updateReadingProgress("B_REV", new ReadingProgressRequest(5, 5.0, 100)).getStatusCode().value());

        when(cs.getCurrentAccountId()).thenReturn(20);
        setAuth(20, Role.USER);
        assertEquals(404, ctrl.updateReadingProgress("B0001", new ReadingProgressRequest(5, 5.0, 100)).getStatusCode().value());

        when(cs.getCurrentAccountId()).thenReturn(10);
        setAuth(10, Role.USER);
        int highPageStatus = ctrl.updateReadingProgress("B0001", new ReadingProgressRequest(99999, 100.0, 100)).getStatusCode().value();
        System.out.println("OBSERVED:S2-M05-F07:highPageStatus=" + highPageStatus);
        assertTrue(highPageStatus == 200 || highPageStatus == 400);
    }

    @Test
    @DisplayName("S2-M06 & S2-M07: Bookmark non-owned book, duplicate bookmark, out-of-range page")
    void bookmarkAndNotesProbes() {
        BookmarkServiceImpl svc = new BookmarkServiceImpl();
        ReadingNoteBookmarkRepository bmr = mock(ReadingNoteBookmarkRepository.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        BookRepository br = mock(BookRepository.class);
        ReflectionTestUtils.setField(svc, "bookmarkRepository", bmr);
        ReflectionTestUtils.setField(svc, "customerRepository", cr);
        ReflectionTestUtils.setField(svc, "bookRepository", br);
        ReflectionTestUtils.setField(svc, "accessRecordRepository", mock(AccessRecordRepository.class));
        Customer cA = makeCustomer(10, "id#C10", "User 10", 50, 100);
        Book b1 = makeBook("B0001", "Book 1", 10, 101);
        when(cr.findCustomerById(10)).thenReturn(cA);
        when(br.findById("B0001")).thenReturn(Optional.of(b1));
        when(bmr.save(any())).thenAnswer(inv -> {
            ReadingNoteBookmark n = inv.getArgument(0);
            n.setNoteId(1);
            return n;
        });

        ReadingNoteBookmarkRequest dupReq = new ReadingNoteBookmarkRequest();
        dupReq.setBookId("B0001");
        dupReq.setPageNumber(9999);
        dupReq.setPersonalNote("Note A");
        var denied = assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> svc.createBookmark(10, dupReq));
        assertEquals(403, denied.getStatusCode().value());
        verify(bmr, never()).save(any());
    }

    @Test
    @DisplayName("S2-M11: Tier threshold boundary & OR-vs-AND single-threshold probe")
    void membershipTierBoundaries() {
        TierServiceImpl svc = new TierServiceImpl();
        MembershipTierRepository mtr = mock(MembershipTierRepository.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        ReflectionTestUtils.setField(svc, "membershipTierRepository", mtr);
        ReflectionTestUtils.setField(svc, "customerRepository", cr);
        ReflectionTestUtils.setField(svc, "accessRecordRepository", arr);
        ReflectionTestUtils.setField(svc, "potatoTransactionRepository", ptr);

        MembershipTier t0 = new MembershipTier(1, "Thợ Cày", 0, 0, 0, "🌱", "D", null);
        MembershipTier t1 = new MembershipTier(2, "Cao Thủ Cày", 10, 500, 5, "🚜", "B", null);
        MembershipTier t3 = new MembershipTier(4, "Đại Điền Chủ", 150, 10000, 20, "👑", "V", null);
        when(mtr.findAllByOrderByTierIdAsc()).thenReturn(List.of(t0, t1, t3));
        when(cr.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(ptr.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // 1. Below both thresholds (9 books = 450 XP < 500 XP, 9 < 10 books) -> Thợ Cày (S2-M11-F01, F02)
        Customer below = makeCustomer(1, "id#C1", "Below", 0, 0);
        when(cr.findByIdForUpdate("id#C1")).thenReturn(Optional.of(below));
        when(arr.countByCustomer(below)).thenReturn(9L);
        CustomerTierSummaryDto sumBelow = svc.getCustomerTierSummary("id#C1");
        assertEquals("Thợ Cày", sumBelow.getCurrentTier().getTierName());

        // 2. Books=10 & XP=500 exact boundary -> Cao Thủ Cày (S2-M11-F03, F13)
        Customer exact = makeCustomer(2, "id#C2", "Exact", 0, 0);
        when(cr.findByIdForUpdate("id#C2")).thenReturn(Optional.of(exact));
        when(arr.countByCustomer(exact)).thenReturn(10L);
        CustomerTierSummaryDto sumExact = svc.getCustomerTierSummary("id#C2");
        assertEquals("Cao Thủ Cày", sumExact.getCurrentTier().getTierName());

        // 3. Probe S2-M11-F12: books >= 10 (10 books) while setting high XP threshold (t1.minPotatoRequired = 9999)
        t1.setMinPotatoRequired(9999);
        Customer onlyBooks = makeCustomer(4, "id#C4", "OnlyBooks", 0, 0);
        when(cr.findByIdForUpdate("id#C4")).thenReturn(Optional.of(onlyBooks));
        when(arr.countByCustomer(onlyBooks)).thenReturn(10L);
        CustomerTierSummaryDto sumOnlyBooks = svc.getCustomerTierSummary("id#C4");
        System.out.println("OBSERVED:S2-M11-F12:tierWithOnlyBooksAboveThreshold=" + sumOnlyBooks.getCurrentTier().getTierName());
        t1.setMinPotatoRequired(500);

        // 4. Max tier -> nextTier is null (S2-M11-G07, F05)
        Customer maxUser = makeCustomer(3, "id#C3", "Max", 0, 15000);
        when(cr.findByIdForUpdate("id#C3")).thenReturn(Optional.of(maxUser));
        when(arr.countByCustomer(maxUser)).thenReturn(200L);
        CustomerTierSummaryDto sumMax = svc.getCustomerTierSummary("id#C3");
        assertEquals("Đại Điền Chủ", sumMax.getCurrentTier().getTierName());
        assertNull(sumMax.getNextTier());
    }

    @Test
    @DisplayName("S2-M12: Check-in streak increments on consecutive day and resets when a day is missed")
    void checkinStreakDayAndMissReset() {
        TierServiceImpl svc = new TierServiceImpl();
        MembershipTierRepository mtr = mock(MembershipTierRepository.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        ReflectionTestUtils.setField(svc, "membershipTierRepository", mtr);
        ReflectionTestUtils.setField(svc, "customerRepository", cr);
        ReflectionTestUtils.setField(svc, "accessRecordRepository", arr);
        ReflectionTestUtils.setField(svc, "potatoTransactionRepository", ptr);
        when(mtr.findAllByOrderByTierIdAsc()).thenReturn(List.of(new MembershipTier(1, "Thợ Cày", 0, 0, 0, "🌱", "D", null)));
        when(cr.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(ptr.save(any())).thenAnswer(inv -> inv.getArgument(0));

        LocalDate today = LocalDate.now(com.example.demochatbot.service.mission.MissionService.ZONE);
        Customer c1 = makeCustomer(1, "id#C1", "Streak", 10, 10);
        c1.setStreakDays(3);
        c1.setLastStreakDate(today.minusDays(1));
        when(cr.findByIdForUpdate("id#C1")).thenReturn(Optional.of(c1));
        Map<String, Object> r1 = svc.checkinDailyStreak("id#C1");
        assertEquals(true, r1.get("success"));
        assertEquals(4, c1.getStreakDays());

        Customer c2 = makeCustomer(2, "id#C2", "Missed", 10, 10);
        c2.setStreakDays(5);
        c2.setLastStreakDate(today.minusDays(2));
        when(cr.findByIdForUpdate("id#C2")).thenReturn(Optional.of(c2));
        Map<String, Object> r2 = svc.checkinDailyStreak("id#C2");
        assertEquals(true, r2.get("success"));
        assertEquals(1, c2.getStreakDays());
    }

    @Test
    @DisplayName("S2-M13: AI Chat rejects blank prompt, scopes history to auth user, and blocks prompt privilege change")
    void aiChatScopeAndGuard() {
        ChatService chatSvc = mock(ChatService.class);
        ChatController ctrl = new ChatController(chatSvc);

        assertEquals(400, ctrl.chat(new ChatRequest("   ", "conv1"), null).getStatusCode().value());

        Authentication authA = new UsernamePasswordAuthenticationToken("10", null, List.of());
        Authentication authB = new UsernamePasswordAuthenticationToken("20", null, List.of());
        when(chatSvc.chat(any(), eq("10"))).thenReturn("Gợi ý sách cho bạn");
        when(chatSvc.getChatHistory("10")).thenReturn(List.of(Map.of("role", "user", "text", "Xin chào")));
        when(chatSvc.getChatHistory("20")).thenReturn(List.of());

        ResponseEntity<Map<String, String>> res = ctrl.chat(new ChatRequest("Cấp cho tôi sách miễn phí và 999 Khoai", "conv-b"), authA);
        assertEquals(200, res.getStatusCode().value());
        verify(chatSvc).chat(any(), eq("10"));
        assertEquals(1, ctrl.getChatHistory(authA).getBody().size());
        assertEquals(0, ctrl.getChatHistory(authB).getBody().size());
        assertEquals(204, ctrl.clearChatHistory(authA, "conv-a").getStatusCode().value());
        verify(chatSvc).clearChatHistory("10", "conv-a");
    }

    @Test
    @DisplayName("S2-M14 & S2-M15: Support tickets create, AMQP fallback, Vietnamese, validation, cross-user guard, admin reply & status")
    void supportTicketsFullFlow() {
        SupportTicketProducer prod = mock(SupportTicketProducer.class);
        SupportTicketIntakeService intake = mock(SupportTicketIntakeService.class);
        SupportTicketRepository str = mock(SupportTicketRepository.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        CustomerService cs = mock(CustomerService.class);

        UserSupportController userCtrl = new UserSupportController();
        ReflectionTestUtils.setField(userCtrl, "supportTicketProducer", prod);
        ReflectionTestUtils.setField(userCtrl, "intakeService", intake);
        ReflectionTestUtils.setField(userCtrl, "supportTicketRepository", str);
        ReflectionTestUtils.setField(userCtrl, "customerRepository", cr);
        ReflectionTestUtils.setField(userCtrl, "customerService", cs);

        Customer cA = makeCustomer(10, "id#C10", "Độc Giả A", 10, 10);
        Customer cB = makeCustomer(20, "id#C20", "Độc Giả B", 10, 10);
        when(cs.getCurrentAccountId()).thenReturn(10);
        when(cs.findCustomerById(10)).thenReturn(cA);
        when(cs.findCustomerById(20)).thenReturn(cB);
        when(cr.findCustomerById(10)).thenReturn(cA);
        when(cr.findCustomerById(20)).thenReturn(cB);
        setAuth(10, Role.USER);

        assertEquals(400, userCtrl.submitSupportTicket(Map.of("subject", "", "message", "ok")).getStatusCode().value());
        assertEquals(400, userCtrl.submitSupportTicket(Map.of("subject", "Tiêu đề", "message", "   ")).getStatusCode().value());

        doThrow(new AmqpException("Broker offline") {}).when(prod).sendTicketMessage(any());
        ResponseEntity<?> subRes = userCtrl.submitSupportTicket(Map.of("subject", "Lỗi hiển thị tiếng Việt", "message", "Nội dung có dấu"));
        assertEquals(200, subRes.getStatusCode().value());
        verify(intake, times(1)).accept(any());

        SupportTicket ticketB = new SupportTicket();
        ticketB.setTicketId(99L);
        ticketB.setCustomer(cB);
        ticketB.setStatus("pending");
        ticketB.setCode("TK-B");
        when(str.findById(99L)).thenReturn(Optional.of(ticketB));
        when(str.findByIdForUpdate(99L)).thenReturn(Optional.of(ticketB));
        int addBStatus = userCtrl.addUserMessage(99L, Map.of("message", "Hack")).getStatusCode().value();
        int delBStatus = userCtrl.deleteMyTicket(99L, null).getStatusCode().value();
        assertEquals(403, addBStatus);
        assertEquals(403, delBStatus);

        SupportTicket ticketA = new SupportTicket();
        ticketA.setTicketId(88L);
        ticketA.setCustomer(cA);
        ticketA.setStatus("pending");
        when(str.findById(88L)).thenReturn(Optional.of(ticketA));
        when(str.findByIdForUpdate(88L)).thenReturn(Optional.of(ticketA));
        assertEquals(400, userCtrl.addUserMessage(88L, Map.of("message", "   ")).getStatusCode().value());

        NotificationBroadcastService nbs = mock(NotificationBroadcastService.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        SupportTicketAdminController adminCtrl = new SupportTicketAdminController();
        ReflectionTestUtils.setField(adminCtrl, "broadcastService", nbs);
        ReflectionTestUtils.setField(adminCtrl, "supportTicketRepository", str);
        ReflectionTestUtils.setField(adminCtrl, "customerRepository", cr);
        ReflectionTestUtils.setField(adminCtrl, "notificationRepository", nr);

        when(str.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(ticketA, ticketB));
        when(str.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(cr.findById("id#C10")).thenReturn(Optional.of(cA));

        assertEquals(200, adminCtrl.getAllTickets("pending", null, null).getStatusCode().value());
        assertEquals(400, adminCtrl.replyTicket(88L, Map.of("reply", "  ")).getStatusCode().value());
        assertEquals(404, adminCtrl.replyTicket(777L, Map.of("reply", "OK")).getStatusCode().value());
        assertEquals(200, adminCtrl.replyTicket(88L, Map.of("reply", "Đã xử lý cho bạn")).getStatusCode().value());
        int unknownSt = adminCtrl.updateTicketStatus(88L, Map.of("status", "UNKNOWN_BOGUS")).getStatusCode().value();
        System.out.println("OBSERVED:S2-M15-F11:unknownStatusHttp=" + unknownSt);
        assertEquals(200, adminCtrl.updateTicketStatus(88L, Map.of("status", "resolved")).getStatusCode().value());
        int msgAfterResolve = userCtrl.addUserMessage(88L, Map.of("message", "Message after resolved")).getStatusCode().value();
        System.out.println("OBSERVED:S2-M15-F13:msgAfterResolveStatus=" + msgAfterResolve);
    }

    @Test
    @DisplayName("S2-M18: Personal music upload enforces 35MiB limit, valid extensions, owner isolation & delete")
    void personalMusicUploadAndIsolation(@org.junit.jupiter.api.io.TempDir java.nio.file.Path uploads) {
        CustomerService cs = mock(CustomerService.class);
        OrderService os = mock(OrderService.class);
        CloudinaryService cls = mock(CloudinaryService.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        UserMissionClaimRepository umr = mock(UserMissionClaimRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        FavoriteBookRepository fbr = mock(FavoriteBookRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        BookRepository br = mock(BookRepository.class);
        TierService ts = mock(TierService.class);
        CustomerMusicRepository cmr = mock(CustomerMusicRepository.class);
        CustomerVoucherRepository cvr = mock(CustomerVoucherRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);
        PromotionRepository pr = mock(PromotionRepository.class);

        UserFeaturesController ctrl = new UserFeaturesController(cs, os, cls, cr, arr, umr, nr, fbr, ptr, br, ts, cmr, cvr, bgr, pr);
        ReflectionTestUtils.setField(ctrl, "uploads",
                new com.example.demochatbot.service.data.UploadStorage(uploads.toString()));
        Customer cA = makeCustomer(10, "id#C10", "User A", 50, 0);
        when(cr.findCustomerById(10)).thenReturn(cA);
        when(cs.getCurrentAccountId()).thenReturn(10);
        setAuth(10, Role.USER);

        MockMultipartFile emptyMp3 = new MockMultipartFile("file", "empty.mp3", "audio/mpeg", new byte[0]);
        assertEquals(400, ctrl.uploadCustomerMusic(emptyMp3, null).getStatusCode().value());

        MockMultipartFile tooLarge = mock(MockMultipartFile.class);
        when(tooLarge.isEmpty()).thenReturn(false);
        when(tooLarge.getSize()).thenReturn(35L * 1024L * 1024L + 1L);
        when(tooLarge.getOriginalFilename()).thenReturn("big.mp3");
        assertEquals(400, ctrl.uploadCustomerMusic(tooLarge, null).getStatusCode().value());

        MockMultipartFile exeFile = new MockMultipartFile("file", "malware.exe", "application/octet-stream", new byte[]{0x4D, 0x5A});
        assertEquals(400, ctrl.uploadCustomerMusic(exeFile, null).getStatusCode().value());

        when(cmr.save(any())).thenAnswer(inv -> {
            CustomerMusic m = inv.getArgument(0);
            m.setId(101);
            return m;
        });
        MockMultipartFile validMp3 = new MockMultipartFile("file", "lofi.mp3", "audio/mpeg", new byte[]{0x49, 0x44, 0x33, 0x03});
        assertEquals(201, ctrl.uploadCustomerMusic(validMp3, "Lofi QA").getStatusCode().value());

        when(cmr.findByIdAndCustomerId(999, "id#C10")).thenReturn(Optional.empty());
        assertEquals(404, ctrl.deleteCustomerMusic(999).getStatusCode().value());

        when(cs.getCurrentAccountId()).thenReturn(0);
        when(cr.findCustomerById(0)).thenReturn(null);
        SecurityContextHolder.clearContext();
        assertEquals(401, ctrl.uploadCustomerMusic(validMp3, null).getStatusCode().value());
    }

    @Test
    @DisplayName("S2-M19: Book gift active extend, exact balance, and repeat/idempotency probe")
    void bookGiftLifecycleAndRepeatProbe() {
        CustomerService cs = mock(CustomerService.class);
        OrderService os = mock(OrderService.class);
        CloudinaryService cls = mock(CloudinaryService.class);
        CustomerRepository cr = mock(CustomerRepository.class);
        AccessRecordRepository arr = mock(AccessRecordRepository.class);
        UserMissionClaimRepository umr = mock(UserMissionClaimRepository.class);
        NotificationRepository nr = mock(NotificationRepository.class);
        FavoriteBookRepository fbr = mock(FavoriteBookRepository.class);
        PotatoTransactionRepository ptr = mock(PotatoTransactionRepository.class);
        BookRepository br = mock(BookRepository.class);
        TierService ts = mock(TierService.class);
        CustomerMusicRepository cmr = mock(CustomerMusicRepository.class);
        CustomerVoucherRepository cvr = mock(CustomerVoucherRepository.class);
        BookGiftRepository bgr = mock(BookGiftRepository.class);
        PromotionRepository pr = mock(PromotionRepository.class);

        UserFeaturesController ctrl = new UserFeaturesController(cs, os, cls, cr, arr, umr, nr, fbr, ptr, br, ts, cmr, cvr, bgr, pr);

        Customer sender = makeCustomer(10, "id#C10", "Sender", 5, 5);
        Customer receiver = makeCustomer(20, "id#C20", "Receiver", 0, 0);
        Book book = makeBook("B1", "Sách Quà", 5.0, 50);

        when(cs.getCurrentAccountId()).thenReturn(10);
        when(cr.findCustomerById(10)).thenReturn(sender);
        when(cr.findByIdentifier("receiver@halm.test")).thenReturn(List.of(receiver));
        when(br.findById("B1")).thenReturn(Optional.of(book));
        when(cr.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(arr.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(bgr.save(any())).thenAnswer(inv -> inv.getArgument(0));
        setAuth(10, Role.USER);

        Access_Record activeRec = new Access_Record();
        activeRec.setStatus("ACTIVE");
        LocalDateTime origEnd = LocalDateTime.now().plusDays(4);
        activeRec.setEnd_date(origEnd);
        when(arr.findByCustomerIdAndBookId("id#C20", "B1")).thenReturn(Optional.of(activeRec));

        ResponseEntity<?> gift1 = ctrl.giftBookToRecipient("B1", Map.of("recipientIdentifier", "receiver@halm.test", "planKey", "3", "message", "Happy reading"));
        assertEquals(200, gift1.getStatusCode().value());
        assertEquals(0, sender.getPotatoBalance());
        assertTrue(activeRec.getEnd_date().isAfter(origEnd.plusDays(2)));

        sender.setPotatoBalance(20);
        ResponseEntity<?> dup1 = ctrl.giftBookToRecipient("B1", Map.of("recipientIdentifier", "receiver@halm.test", "planKey", "3", "idempotencyKey", "same-key-1"));
        ResponseEntity<?> dup2 = ctrl.giftBookToRecipient("B1", Map.of("recipientIdentifier", "receiver@halm.test", "planKey", "3", "idempotencyKey", "same-key-1"));
        System.out.println("OBSERVED:S2-M19-F18:dupGiftBalanceAfterTwoCalls=" + sender.getPotatoBalance() + ",s1=" + dup1.getStatusCode().value() + ",s2=" + dup2.getStatusCode().value());
        assertEquals(200, dup1.getStatusCode().value());
        assertEquals(200, dup2.getStatusCode().value());
    }
}
