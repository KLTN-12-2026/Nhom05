package com.example.demochatbot.controller;

import com.example.demochatbot.model.Orders;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.mission.MissionService;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AdminFinancePeriodTests {
    private final LocalDate today = LocalDate.now(MissionService.ZONE);
    private final OrdersRepository orders = mock(OrdersRepository.class);
    private final FinanceAdminController finance = new FinanceAdminController();

    AdminFinancePeriodTests() {
        ReflectionTestUtils.setField(finance, "ordersRepository", orders);
    }

    private Orders order(int daysAgo, String status, double vnd, Integer potatoes) {
        Orders o = new Orders();
        o.setOrderType("TOPUP_POTATO");
        o.setPaymentCurrency("VND");
        o.setPayment_status(status);
        o.setPayment_method("BANK");
        o.setTotal_amount(vnd);
        o.setTopupPotatoAmount(potatoes);
        o.setOrder_date(today.minusDays(daysAgo).atTime(12, 0));
        return o;
    }

    private Map<?, ?> summary(String period) {
        var response = finance.getFinanceSummary(period);
        assertTrue(response.getStatusCode().is2xxSuccessful());
        return (Map<?, ?>) response.getBody();
    }

    private Map<?, ?> chart(Map<?, ?> summary, String period, int index) {
        Map<?, ?> configs = (Map<?, ?>) summary.get("periodConfigs");
        return (Map<?, ?>) ((Map<?, ?>) configs.get(period)).get("chart" + index);
    }

    private List<?> list(String period, String status) {
        return (List<?>) finance.getTransactions(null, status, period).getBody();
    }

    @Test void approvedReportsAndRowsIncludeBonusAndOnlyFallbackForMissingAmount() {
        var receipt = order(0, "PAID", 200_000, 220);
        var legacy = order(1, "COMPLETED", 10_000, null);
        legacy.setOrderType("topup");
        when(orders.findAll()).thenReturn(List.of(legacy, receipt, order(2, "SUCCESS", 30_000, 0)));
        assertEquals(230L, summary("7d").get("totalPotatoes"));
        assertEquals(List.of(220L, 10L, 0L), list("7d", "approved").stream()
                .map(r -> ((Map<?, ?>) r).get("potatoes")).toList());
        verify(orders, never()).save(any());
    }

    @Test void fullThirtyDaysIncludingBothOldestDaysAndTodaysLastMinute() {
        var last = order(0, "APPROVED", 20_000, null);
        last.setOrder_date(today.atTime(LocalTime.MAX));
        var first = order(29, "SUCCESS", 10_000, null);
        first.setOrder_date(today.minusDays(29).atStartOfDay());
        first.setPayment_method("MOMO");
        var second = order(28, "PAID", 15_000, null);
        second.setPayment_method("ZALOPAY");
        when(orders.findAll()).thenReturn(List.of(last, first, second, order(30, "PAID", 1_000_000, null),
                order(6, "COMPLETED", 5_000, null), order(7, "FAILED", 10_000, null),
                order(-1, "PAID", 30_000, null)));
        var result = summary("30d");
        assertEquals(50_000.0, result.get("approvedRevenue"));
        assertEquals(4L, result.get("approvedCount"));
        assertEquals(5, result.get("totalTxsCount"));
        assertEquals(5, list("30d", null).size());
        assertEquals(25_000.0, summary("7d").get("approvedRevenue"));
        assertEquals(20_000.0, summary("1d").get("approvedRevenue"));
        assertArrayEquals(new double[]{0.025, 0, 0, 0.005, 0.02}, (double[]) chart(result, "30d", 1).get("data"), 1e-10);
        assertArrayEquals(new double[]{20, 20, 60}, (double[]) chart(result, "30d", 2).get("data"), 1e-10);
        assertArrayEquals(new int[]{2, 0, 0, 2, 1}, (int[]) chart(result, "30d", 3).get("data"));
        double[] hours = (double[]) chart(result, "1d", 1).get("data");
        assertEquals(0.02, hours[hours.length - 1], 1e-10);
    }

    @Test void allTimeIncludesOldMonthsAndDoesNotInventDatesForLegacyRows() {
        var undated = order(0, "PAID", 8_000, null);
        undated.setOrder_date(null);
        var old = order(0, "APPROVED", 50_000, null);
        old.setOrder_date(today.minusYears(1).atStartOfDay());
        when(orders.findAll()).thenReturn(List.of(old, undated, order(0, "APPROVED", 12_000, null),
                order(80, "WAITING", 9_000, null)));
        var all = summary("all");
        double[] data = (double[]) chart(all, "all", 1).get("data");
        assertEquals(0.07, Arrays.stream(data).sum(), 1e-10);
        assertEquals(70_000.0, all.get("approvedRevenue"));
        assertEquals(9000.0, all.get("pendingRevenue"));
        assertEquals(12_000.0, summary("1d").get("approvedRevenue"));
        assertEquals(0L, summary("1d").get("pendingCount"));
        assertEquals(1, list("1d", "pending").size());
        assertEquals(1, list("1d", "approved").size());
        assertEquals(4, list("all", null).size());
    }

    @Test void dashboardAnalyticsAndFinanceRecognizeOnlyConfirmedVndTopups() {
        var nonCash = order(0, "PAID", 99, null);
        nonCash.setPaymentCurrency("POTATO");
        var rental = order(0, "PAID", 100_000, null);
        rental.setOrderType("RENT_BOOK");
        when(orders.findAll()).thenReturn(List.of(nonCash, rental, order(0, "APPROVED", -5, null),
                order(0, "PAID", Double.NaN, null), order(0, "PAID", 4_000, null),
                order(0, "success", 5_000, null), order(0, "APPROVED", 6_000, null),
                order(0, "completed", 7_000, null), order(0, "PENDING", 200_000, null),
                order(0, "EXPIRED", 300_000, null)));
        var analytics = new AnalyticsAdminController();
        ReflectionTestUtils.setField(analytics, "ordersRepository", orders);
        ReflectionTestUtils.setField(analytics, "accessRecordRepository", mock(AccessRecordRepository.class));
        ReflectionTestUtils.setField(analytics, "customerRepository", mock(CustomerRepository.class));
        ReflectionTestUtils.setField(analytics, "bookRepository", mock(BookRepository.class));
        Map<?, ?> dashboard = (Map<?, ?>) analytics.getDashboardOverview("1d").getBody();
        Map<?, ?> overview = (Map<?, ?>) analytics.getAnalyticsOverview("1d").getBody();
        assertEquals(22_000.0, ((Map<?, ?>) dashboard.get("stats")).get("totalRevenue"));
        var chart = (Map<?, ?>) ((Map<?, ?>) overview.get("charts")).get("revenueChart");
        assertEquals(List.of(0.022), chart.get("revenueData"));
        assertEquals(22_000.0, summary("all").get("approvedRevenue"));
        assertEquals(4, list("1d", "approved").size());
        assertEquals(1, list("1d", "rejected").size());
    }
}
