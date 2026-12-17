package com.example.demochatbot.service.ai;

import com.example.demochatbot.dto.TierDto;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.mission.MissionService;
import com.example.demochatbot.service.tier.TierService;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MascotAnswersTests {
    private final PotatoPackageRepository packages = mock(PotatoPackageRepository.class);
    private final TierService tiers = mock(TierService.class);
    private final BookRepository books = mock(BookRepository.class);
    private final MissionRepository missions = mock(MissionRepository.class);
    private final AccessRecordRepository access = mock(AccessRecordRepository.class);
    private final MascotAnswers answers = new MascotAnswers(new MascotCatalogCache(),
            packages, tiers, books, missions, access);

    @Test void guideIsSharedAcrossTheWalletCartAndPackageTool() {
        var pack = new PotatoPackage();
        pack.setPackageName("Gói đọc");
        pack.setPriceVnd(200000d);
        pack.setPotatoAmount(200);
        pack.setBonusPotato(20);
        when(packages.findByIsActiveTrueOrderByPriceVndAsc()).thenReturn(List.of(pack));
        String guide = answers.direct("Hướng dẫn nạp Khoai qua VietQR?", null).orElseThrow();
        assertTrue(guide.contains("Cá nhân → Ví Khoai Tây"));
        assertTrue(guide.contains("nội dung"));
        assertTrue(guide.contains("Sau khi chuyển thành công"));
        assertTrue(guide.indexOf("Tôi Đã Chuyển Khoản") > guide.indexOf("Sau khi chuyển thành công"));
        assertTrue(guide.indexOf("Admin đối soát") > guide.indexOf("Tôi Đã Chuyển Khoản"));
        assertTrue(guide.contains("MoMo") && guide.contains("chưa hỗ trợ"));
        assertEquals(guide, answers.direct("Nếu thiếu Khoai thì nạp thêm thế nào?", null).orElseThrow());
        assertEquals(guide, answers.direct("NAP KHOAI BANG MOMO DUOC KHONG?", null).orElseThrow());
        String reply = answers.direct("Các gói nạp Khoai hiện có ưu đãi gì?", null).orElseThrow();
        assertTrue(reply.contains("220 Khoai") && reply.contains("20 Khoai tặng thêm"));
        assertTrue(reply.endsWith(guide));
        String context = MascotAnswers.forContext(reply);
        assertTrue(context.contains("220 Khoai") && context.contains("chờ Admin duyệt"));
        assertTrue(context.length() < reply.length());
        assertEquals("Câu trả lời khác", MascotAnswers.forContext("Câu trả lời khác"));
        assertEquals(reply, answers.packages());
        verify(packages).findByIsActiveTrueOrderByPriceVndAsc();
    }

    @Test void noActivePackagesDoesNotInventARateOrCacheAnEmptyResult() {
        assertTrue(answers.packages().contains("chưa thấy gói"));
        assertFalse(answers.packages().contains("1.000"));
        verify(packages, times(2)).findByIsActiveTrueOrderByPriceVndAsc();
    }

    @Test void guestsMustSignInForAllPersonalData() {
        for (String question : List.of("Tôi hiện có bao nhiêu Khoai trong ví?", "Tôi đang ở hạng thành viên nào?",
                "Chuỗi Streak của tôi hiện được bao nhiêu ngày?", "Sách nào của tôi sắp hết hạn?",
                "Kiểm tra thời hạn sách tôi đang thuê?")) {
            assertTrue(answers.direct(question, null).orElseThrow().contains("đăng nhập"));
        }
        verifyNoInteractions(access, missions, tiers, packages, books);
    }

    @Test void expiryIsScopedToTheReaderAndNeverCached() {
        var a = new Customer();
        a.setCustomer_id("A");
        var b = new Customer();
        b.setCustomer_id("B");
        var book = new Book();
        book.setBookName("Riêng A");
        var rental = new Access_Record();
        rental.setBook(book);
        rental.setEnd_date(LocalDateTime.now().plusHours(2));
        when(access.upcomingRentals(eq("A"), any(), any(), eq(PageRequest.of(0, 11))))
                .thenReturn(List.of(rental)).thenReturn(List.of());
        String question = "Sách nào của tôi sắp hết hạn?";
        assertTrue(answers.direct(question, a).orElseThrow().contains("Riêng A"));
        assertFalse(answers.direct(question, b).orElseThrow().contains("Riêng A"));
        assertFalse(answers.direct(question, a).orElseThrow().contains("Riêng A"));
        verify(access).upcomingRentals(eq("B"), any(), any(), any());
    }

    @Test void streakMatchesMissionRulesAndOnlyActiveDailyMissionsAreShown() {
        var customer = new Customer();
        customer.setStreakDays(4);
        var today = LocalDate.now(MissionService.ZONE);
        customer.setLastStreakDate(today.minusDays(1));
        String question = "Chuỗi điểm danh của tôi";
        assertTrue(answers.direct(question, customer).orElseThrow().contains("4 ngày"));
        customer.setLastStreakDate(today.minusDays(2));
        assertTrue(answers.direct(question, customer).orElseThrow().contains("0 ngày"));
        when(missions.findAllByOrderByOrderIndexAscIdAsc()).thenReturn(List.of(
                Mission.builder().title("Điểm danh").rewardPotato(5).active(true).period("DAILY").build(),
                Mission.builder().title("Đã ẩn").active(false).period("DAILY").build(),
                Mission.builder().title("Cột mốc").active(true).period("MILESTONE").build()));
        String reply = answers.direct("Hôm nay có những nhiệm vụ nhận Khoai nào?", customer).orElseThrow();
        assertTrue(reply.contains("Điểm danh") && reply.contains("5 Khoai"));
        assertFalse(reply.contains("Đã ẩn") || reply.contains("Cột mốc"));
    }

    @Test void publicTierAndBookDataAreSharedButCompoundQuestionsAreNotIntercepted() {
        when(tiers.getAllTiers()).thenReturn(List.of(TierDto.builder().tierName("Hạng thử")
                .requirementsText("Đạt 10 cuốn").discountPercent(7).benefits(List.of("Ưu đãi")).build()));
        var book = new Book();
        book.setBookName("Sách thử");
        when(books.findTopTrendingBooks(PageRequest.of(0, 5))).thenReturn(List.of(book));
        for (Customer reader : new Customer[] {null, new Customer()}) {
            assertTrue(answers.direct("Các hạng thành viên có quyền lợi gì?", reader).orElseThrow().contains("7%"));
            assertTrue(answers.direct("Sách nào đang được đọc nhiều nhất?", reader).orElseThrow().contains("Sách thử"));
            assertTrue(answers.direct("Tôi có bao nhiêu Khoai và nên thuê sách nào?", reader).isEmpty());
        }
        verify(tiers).getAllTiers();
        verify(books).findTopTrendingBooks(PageRequest.of(0, 5));
    }
}
