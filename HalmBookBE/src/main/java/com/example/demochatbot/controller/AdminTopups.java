package com.example.demochatbot.controller;

import com.example.demochatbot.model.Orders;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/** Read-only reporting rules shared by finance, dashboard and analytics. */
final class AdminTopups {
    private AdminTopups() {}

    private static final Set<String> SUCCESS = Set.of("APPROVED", "COMPLETED", "PAID", "SUCCESS");
    private static final Set<String> REJECTED = Set.of("REJECTED", "FAILED", "CANCELLED", "EXPIRED");

    static boolean isRequest(Orders order) {
        String type = order.getOrderType();
        return ("TOPUP_POTATO".equalsIgnoreCase(type) || "TOPUP".equalsIgnoreCase(type))
                && "VND".equalsIgnoreCase(order.getPaymentCurrency())
                && Double.isFinite(order.getTotal_amount()) && order.getTotal_amount() >= 0;
    }

    private static String status(Orders order) {
        return Objects.toString(order.getPayment_status(), "").trim().toUpperCase(Locale.ROOT);
    }

    static boolean isPaid(Orders order) {
        return SUCCESS.contains(status(order));
    }

    static String displayStatus(Orders order) {
        if (isPaid(order)) return "approved";
        return REJECTED.contains(status(order)) ? "rejected" : "pending";
    }

    static long potatoes(Orders order) {
        Integer amount = order.getTopupPotatoAmount();
        return amount != null ? amount : Math.round(order.getTotal_amount() / 1000.0);
    }
}
