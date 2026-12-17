package com.example.demochatbot.controller;

import com.example.demochatbot.model.Orders;
import com.example.demochatbot.repository.OrdersRepository;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class FinanceChartTests {
    private Map<?, ?> summary(List<String> methods) {
        var orders = methods.stream().map(method -> {
            var order = new Orders();
            order.setOrderType("TOPUP");
            order.setPayment_method(method);
            order.setPayment_status("APPROVED");
            order.setTotal_amount(1000);
            return order;
        }).toList();
        var repository = mock(OrdersRepository.class);
        when(repository.findAll()).thenReturn(orders);
        var controller = new FinanceAdminController();
        ReflectionTestUtils.setField(controller, "ordersRepository", repository);
        var response = controller.getFinanceSummary("7d");
        assertTrue(response.getStatusCode().is2xxSuccessful());
        return (Map<?, ?>) response.getBody();
    }

    private void checkPeriods(Map<?, ?> summary, double... expected) {
        var configs = (Map<?, ?>) summary.get("periodConfigs");
        for (String period : List.of("1d", "7d", "30d", "all")) {
            var config = (Map<?, ?>) configs.get(period);
            var methods = (Map<?, ?>) config.get("chart2");
            assertArrayEquals(expected, (double[]) methods.get("data"), 1e-9, period);
        }
    }

    @Test void preservesFractionalSharesForEveryMethodWithoutChangingRevenue() {
        var result = summary(List.of("MOMO", "ZALOPAY", "ZALOPAY", "BANK", "BANK", "BANK", "BANK"));
        checkPeriods(result, 100.0 / 7, 200.0 / 7, 400.0 / 7);
        assertEquals(7000.0, result.get("approvedRevenue"));
        assertEquals(7L, result.get("approvedCount"));
    }

    @Test void handlesEmptyAndSingleMethodCharts() {
        checkPeriods(summary(List.of()), 0, 0, 0);
        checkPeriods(summary(List.of("MOMO")), 100, 0, 0);
    }
}
