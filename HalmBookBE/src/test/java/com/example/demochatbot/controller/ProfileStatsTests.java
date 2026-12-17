package com.example.demochatbot.controller;

import com.example.demochatbot.model.Customer;
import com.example.demochatbot.model.CustomerVoucher;
import com.example.demochatbot.repository.AccessRecordRepository;
import com.example.demochatbot.repository.CustomerRepository;
import com.example.demochatbot.repository.CustomerVoucherRepository;
import com.example.demochatbot.service.customer.CustomerService;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.junit.jupiter.api.extension.ExtendWith;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ProfileStatsTests {
    @Mock CustomerService session;
    @Mock CustomerRepository customers;
    @Mock AccessRecordRepository rights;
    @Mock CustomerVoucherRepository vouchers;
    @InjectMocks UserFeaturesController controller;

    @Test void usesCurrentCustomerAndCountsOnlyAvailableVouchers() {
        var customer = new Customer();
        customer.setCustomer_id("reader");
        customer.setPotatoBalance(25);
        when(session.getCurrentAccountId()).thenReturn(42);
        when(customers.findCustomerById(42)).thenReturn(customer);
        when(rights.countReadableTitles(eq(customer), any())).thenReturn(3L);
        var used = new CustomerVoucher();
        used.setIsUsed(true);
        var expired = new CustomerVoucher();
        expired.setEndDate(LocalDateTime.now().minusDays(1));
        when(vouchers.findByCustomerId("reader")).thenReturn(List.of(new CustomerVoucher(), used, expired));
        var response = controller.getProfileStats();
        assertEquals("private, no-store", response.getHeaders().getCacheControl());
        assertEquals(Map.of("potatoBalance", 25, "activeBooks", 3L, "availableVouchers", 1L), response.getBody());
    }

    @Test void anonymousDoesNotUseAnyCachedOrDefaultCustomer() {
        assertEquals(401, controller.getProfileStats().getStatusCode().value());
        verifyNoInteractions(customers, rights, vouchers);
    }
}
