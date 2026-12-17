package com.example.demochatbot.controller;

import com.example.demochatbot.dto.RentalPaymentLine;
import com.example.demochatbot.model.Access_Record;
import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.repository.AccessRecordRepository;
import com.example.demochatbot.repository.OrderItemRepository;
import com.example.demochatbot.repository.PotatoTransactionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BookRentalAdminPricingTests {
    private final BookRentalAdminController controller = new BookRentalAdminController();
    private final AccessRecordRepository access = mock(AccessRecordRepository.class);
    private final OrderItemRepository receipts = mock(OrderItemRepository.class);
    private final PotatoTransactionRepository wallet = mock(PotatoTransactionRepository.class);

    @BeforeEach
    void setup() {
        ReflectionTestUtils.setField(controller, "accessRecordRepository", access);
        ReflectionTestUtils.setField(controller, "orderItemRepository", receipts);
        ReflectionTestUtils.setField(controller, "potatoTransactionRepository", wallet);
    }

    private Access_Record record(String reader, String id, double currentPrice, String status) {
        Customer customer = new Customer();
        customer.setCustomer_id(reader);
        Book book = new Book();
        book.setBook_id(id);
        book.setRent_price(currentPrice);
        Access_Record ar = new Access_Record();
        ar.setBook(book);
        ar.setCustomer(customer);
        ar.setStatus(status);
        return ar;
    }

    private List<?> costs() {
        var rows = assertInstanceOf(List.class, controller.getRentals(null, null).getBody());
        return ((List<?>) rows).stream().map(row -> ((Map<?, ?>) row).get("costPotatoes")).toList();
    }

    @Test
    void twoNinePotatoRentalsStayAtEighteenAfterRepricing() {
        when(access.findAll()).thenReturn(new ArrayList<>(List.of(
                record("C1", "B1", 15, "ACTIVE"), record("C2", "B2", 20, "ACTIVE"))));
        when(receipts.findPaidRentalLines()).thenReturn(List.of(
                new RentalPaymentLine(1, "C1", "B1", 9, 9.0),
                new RentalPaymentLine(2, "C2", "B2", 9, 9.0)));
        when(receipts.sumPaidRentals()).thenReturn(18.0);
        assertEquals(List.of(9L, 9L), costs());
        var summary = assertInstanceOf(Map.class, controller.getRentalSummary().getBody());
        assertEquals(18L, summary.get("totalPotatoesSpent"));
        assertEquals(2L, summary.get("activeRentals"));
        verify(receipts).findPaidRentalLines();
    }

    @Test
    void netLinesRenewalsAndLegacyDiscountsStayWithTheRightReaderAndBook() {
        when(access.findAll()).thenReturn(new ArrayList<>(List.of(
                record("C1", "B1", 999, "EXPIRED"), record("C1", "B2", 90, "ACTIVE"),
                record("C2", "B1", 999, "REVOKED"), record("C2", "B2", 90, "ACTIVE"),
                record("C3", "B1", 999, "ACTIVE"), record("C1", "B3", 45, "ACTIVE"))));
        when(receipts.findPaidRentalLines()).thenReturn(List.of(
                new RentalPaymentLine(1, "C1", "B1", 13, 6.0),
                new RentalPaymentLine(1, "C1", "B2", 13, 7.0),
                new RentalPaymentLine(2, "C1", "B1", 5, 5.0),
                new RentalPaymentLine(3, "C2", "B1", 15, 9.0),
                new RentalPaymentLine(3, "C2", "B2", 15, 9.0),
                new RentalPaymentLine(4, "C1", "B3", 0, 0.0)));
        assertEquals(List.of(11L, 7L, 8L, 7L, 0L, 0L), costs());
        verify(receipts, never()).findLatestByCustomerAndBook(any(), any());
    }

    @Test
    void refundsAreDeductedOnceAndAccessStatusDoesNotImplyARefund() {
        when(access.findAll()).thenReturn(List.of(
                record("C1", "B1", 999, "REVOKED"), record("C1", "B2", 999, "REJECTED")));
        when(receipts.sumPaidRentals()).thenReturn(18.0);
        when(wallet.sumRentalRefunds()).thenReturn(9L);
        var summary = assertInstanceOf(Map.class, controller.getRentalSummary().getBody());
        assertEquals(9L, summary.get("totalPotatoesSpent"));
        assertEquals(2L, summary.get("revokedRentals"));
    }
}
