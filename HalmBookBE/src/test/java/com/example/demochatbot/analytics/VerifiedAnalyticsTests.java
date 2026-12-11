package com.example.demochatbot.analytics;

import com.example.demochatbot.controller.AnalyticsAdminController;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.mission.MissionService;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import java.time.LocalDateTime;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class VerifiedAnalyticsTests {
    private record Fixture(AnalyticsAdminController controller, OrdersRepository orders, BookRepository books, CustomerRepository customers) {}
    private Fixture fixture() {
        var controller = new AnalyticsAdminController(); var orders = mock(OrdersRepository.class);
        var books = mock(BookRepository.class); var customers = mock(CustomerRepository.class); var access = mock(AccessRecordRepository.class);
        when(orders.findAll()).thenReturn(List.of()); when(books.findAll()).thenReturn(List.of()); when(customers.findAll()).thenReturn(List.of()); when(access.findAll()).thenReturn(List.of());
        ReflectionTestUtils.setField(controller, "ordersRepository", orders); ReflectionTestUtils.setField(controller, "bookRepository", books);
        ReflectionTestUtils.setField(controller, "customerRepository", customers); ReflectionTestUtils.setField(controller, "accessRecordRepository", access);
        return new Fixture(controller, orders, books, customers);
    }
    private Orders order(String status, String currency, String type, double amount) {
        Orders order = new Orders(); order.setPayment_status(status); order.setPaymentCurrency(currency); order.setOrderType(type); order.setTotal_amount(amount); order.setOrder_date(LocalDateTime.now(MissionService.ZONE)); return order;
    }
    @SuppressWarnings("unchecked") private Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @Test void emptyDatabaseNeverCreatesSampleRevenuePackagesRatingsOrMeasurements() {
        var f = fixture(); var dashboard = map(f.controller().getDashboardOverview("quarter").getBody());
        assertEquals(0.0, map(dashboard.get("stats")).get("totalRevenue")); assertEquals(0L, map(dashboard.get("stats")).get("totalReads"));
        var revenue = map(map(dashboard.get("charts")).get("revenueChart"));
        assertTrue(((List<?>) revenue.get("revenue")).stream().allMatch(n -> ((Number) n).doubleValue() == 0)); assertEquals(List.of(), revenue.get("cost"));
        assertEquals(List.of(), dashboard.get("lowestRatedBooks")); assertEquals(false, map(dashboard.get("availability")).get("qualityAlerts"));
        var report = map(f.controller().getAnalyticsOverview("month").getBody()); assertEquals("Coming soon", map(report.get("summaryCards")).get("retentionRate"));
        assertEquals("Coming soon", map(report.get("summaryCards")).get("avgReadingTime")); assertEquals(List.of(), report.get("lowRatedBooks"));
    }
    @Test void onlyConfirmedVndTopupsCountAsRevenueAndExportsUseTheSameRealBuckets() {
        var f = fixture(); when(f.orders().findAll()).thenReturn(List.of(
            order("APPROVED", "VND", "TOPUP_POTATO", 50000), order("PAID", "VND", "TOPUP_POTATO", 100000),
            order("PENDING", "VND", "TOPUP_POTATO", 900000), order("REJECTED", "VND", "TOPUP_POTATO", 800000),
            order("PAID", "POTATO", "RENT_BOOK", 9), order("PAID", "VND", "RENT_BOOK", 700000)));
        var dashboard = map(f.controller().getDashboardOverview("1d").getBody()); assertEquals(150000.0, map(dashboard.get("stats")).get("totalRevenue"));
        assertTrue(((List<?>) dashboard.get("recentTransactions")).stream().anyMatch(row -> "pending".equals(map(row).get("status"))));
        assertTrue(((List<?>) dashboard.get("recentTransactions")).stream().anyMatch(row -> "rejected".equals(map(row).get("status"))));
        assertEquals(List.of(0.15), map(map(dashboard.get("charts")).get("revenueChart")).get("revenue"));
        var overview = map(f.controller().getAnalyticsOverview("7d").getBody());
        var series = (List<?>) map(map(overview.get("charts")).get("revenueChart")).get("revenueData");
        assertEquals(0.15, series.stream().mapToDouble(n -> ((Number) n).doubleValue()).sum(), 0.000001);
        var packages = map(map(overview.get("charts")).get("packageChart"));
        assertEquals(1L, ((List<?>) packages.get("starterData")).stream().mapToLong(n -> ((Number) n).longValue()).sum());
        assertEquals(1L, ((List<?>) packages.get("vipData")).stream().mapToLong(n -> ((Number) n).longValue()).sum());
    }
    @Test void emptyReadingCountsAndLargeWalletsNeverInventReadsOrVipMembership() {
        var f = fixture(); Customer customer = new Customer(); customer.setCustomer_id("reader"); customer.setCustomerName("Reader"); customer.setPotatoBalance(100000);
        Book book = new Book(); book.setBook_id("b1"); book.setBookName("Book"); book.setReadCount(0);
        when(f.customers().findAll()).thenReturn(List.of(customer)); when(f.books().findAll()).thenReturn(List.of(book));
        var response = map(f.controller().getDashboardOverview("1d").getBody()); assertEquals(0L, map(response.get("stats")).get("vipUsers"));
        assertEquals(0L, map(((List<?>) response.get("topReaders")).getFirst()).get("booksReadCount"));
        assertEquals(0L, map(((List<?>) response.get("topBooks")).getFirst()).get("reads"));
        assertNull(map(response.get("stats")).get("offlineDownloads"));
    }
}
