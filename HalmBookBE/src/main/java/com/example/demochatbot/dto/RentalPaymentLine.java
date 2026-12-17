package com.example.demochatbot.dto;

/** One receipt line, ordered by item ID for deterministic allocation of legacy discounts. */
public record RentalPaymentLine(int orderId, String customerId, String bookId,
                                double paid, Double price) {}
