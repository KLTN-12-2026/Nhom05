package com.example.demochatbot.config;

import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.Account;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.repository.AccountRepository;
import com.example.demochatbot.repository.CustomerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;

@Component
@RequiredArgsConstructor
public class AdminBootstrap implements CommandLineRunner {
    private final AccountRepository accounts;
    private final CustomerRepository customers;
    private final PasswordEncoder encoder;

    @Value("${HALM_BOOTSTRAP_ADMIN_PASSWORD:}")
    private String password;

    @Override
    @Transactional
    public void run(String... args) {
        if (password == null || password.isBlank() || accounts.existsByRole(Role.ADMIN)) return;
        if (accounts.findByUsername("admin").isPresent() || customers.existsById("CUST-ADMIN-01")) {
            throw new IllegalStateException("Admin bootstrap identity is already in use.");
        }
        if (password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new IllegalStateException("Admin bootstrap requires at least 12 characters and at most 72 UTF-8 bytes.");
        }
        Account admin = new Account();
        admin.setUsername("admin");
        admin.setPassword(encoder.encode(password));
        admin.setRole(Role.ADMIN);
        admin.setStatus("ACTIVE");
        Customer profile = new Customer();
        profile.setCustomer_id("CUST-ADMIN-01");
        profile.setCustomerName("Tổng Quản Trị Viên");
        profile.setEmail("admin@halmbook.invalid");
        profile.setAccount(accounts.save(admin));
        customers.save(profile);
    }
}
