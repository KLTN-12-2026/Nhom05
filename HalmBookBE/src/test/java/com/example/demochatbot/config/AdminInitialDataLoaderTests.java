package com.example.demochatbot.config;

import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.Account;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AdminInitialDataLoaderTests {
    private final AdminInitialDataLoader loader = new AdminInitialDataLoader();
    private final AccountRepository accounts = mock(AccountRepository.class);
    private final CustomerRepository customers = mock(CustomerRepository.class);
    private final OrdersRepository orders = mock(OrdersRepository.class);
    private final AccessRecordRepository access = mock(AccessRecordRepository.class);
    private final PotatoTransactionRepository ledger = mock(PotatoTransactionRepository.class);
    private final PasswordEncoder passwords = mock(PasswordEncoder.class);

    @BeforeEach void setup() {
        ReflectionTestUtils.setField(loader, "accountRepository", accounts);
        ReflectionTestUtils.setField(loader, "customerRepository", customers);
        ReflectionTestUtils.setField(loader, "ordersRepository", orders);
        ReflectionTestUtils.setField(loader, "accessRecordRepository", access);
        ReflectionTestUtils.setField(loader, "potatoTransactionRepository", ledger);
        ReflectionTestUtils.setField(loader, "supportTicketRepository", mock(SupportTicketRepository.class));
        ReflectionTestUtils.setField(loader, "bookRepository", mock(BookRepository.class));
        ReflectionTestUtils.setField(loader, "passwordEncoder", passwords);
        Account admin = new Account(); admin.setUsername("Admin"); admin.setRole(Role.ADMIN);
        when(accounts.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(customers.count()).thenReturn(2L);
        when(accounts.save(any(Account.class))).thenAnswer(call -> call.getArgument(0));
        when(passwords.encode(anyString())).thenReturn("test-only-encoded-password");
    }

    @Test void cleanedDatabaseWithTwoCustomersDoesNotRepopulateOnRestart() throws Exception {
        loader.run();
        verify(accounts, never()).save(any());
        verify(customers, never()).save(any());
        verify(customers, never()).count();
        verifyNoInteractions(orders, access, ledger);
    }

    @Test void sampleCustomersRequireExplicitOptIn() throws Exception {
        ReflectionTestUtils.setField(loader, "demoSeedEnabled", true);
        when(customers.findById(anyString())).thenReturn(Optional.empty());
        when(customers.findAll()).thenReturn(List.of());
        when(orders.findAll()).thenReturn(List.of());
        when(access.count()).thenReturn(100L);
        loader.run();
        verify(accounts, times(5)).save(any());
        verify(customers, times(5)).save(any());
    }

    @Test void noAdminIsCreatedImplicitlyOrOverAnExistingIdentity() throws Exception {
        var bootstrap = new AdminBootstrap(accounts, customers, passwords);
        loader.run();
        bootstrap.run();
        ReflectionTestUtils.setField(bootstrap, "password", "for-tests-only");
        when(accounts.existsByRole(Role.ADMIN)).thenReturn(true);
        bootstrap.run();
        when(accounts.existsByRole(Role.ADMIN)).thenReturn(false);
        assertThrows(IllegalStateException.class, bootstrap::run);
        when(accounts.findByUsername("admin")).thenReturn(Optional.empty());
        when(customers.existsById("CUST-ADMIN-01")).thenReturn(true);
        assertThrows(IllegalStateException.class, bootstrap::run);
        verify(accounts, never()).save(any());
        verify(customers, never()).save(any());
    }

    @Test void explicitBootstrapCreatesAnEmptyWalletAndHashesThePassword() {
        when(accounts.findByUsername("admin")).thenReturn(Optional.empty());
        var bootstrap = new AdminBootstrap(accounts, customers, passwords);
        ReflectionTestUtils.setField(bootstrap, "password", "for-tests-only");
        bootstrap.run();
        ArgumentCaptor<Account> account = ArgumentCaptor.forClass(Account.class);
        verify(accounts).save(account.capture());
        assertEquals("admin", account.getValue().getUsername());
        assertEquals(Role.ADMIN, account.getValue().getRole());
        ArgumentCaptor<Customer> customer = ArgumentCaptor.forClass(Customer.class);
        verify(customers).save(customer.capture());
        assertSame(account.getValue(), customer.getValue().getAccount());
        assertEquals(0, customer.getValue().getPotatoBalance());
        assertEquals("test-only-encoded-password", account.getValue().getPassword());
        verifyNoInteractions(orders, access, ledger);
    }
}
