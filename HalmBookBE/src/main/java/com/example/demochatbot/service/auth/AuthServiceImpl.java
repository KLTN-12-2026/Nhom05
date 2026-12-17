package com.example.demochatbot.service.auth;

import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.dto.AuthResponse;
import com.example.demochatbot.dto.RegisterRequest;
import com.example.demochatbot.enums.Role;
import com.example.demochatbot.model.Account;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.model.Notification;
import com.example.demochatbot.model.PotatoTransaction;
import com.example.demochatbot.repository.AccountRepository;
import com.example.demochatbot.repository.CustomerRepository;
import com.example.demochatbot.repository.NotificationRepository;
import com.example.demochatbot.repository.PotatoTransactionRepository;
import jakarta.transaction.Transactional;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDateTime;


@Service
public class AuthServiceImpl implements AuthService {

    public static final int REGISTRATION_BONUS_KHOAI = 20;

    @Autowired
    private JwtTokenProvider tokenProvider;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private CustomerRepository customerRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private SocialTokenVerifier socialTokenVerifier;

    @Autowired(required = false)
    private PotatoTransactionRepository potatoTransactionRepository;

    @Autowired(required = false)
    private NotificationRepository notificationRepository;

    private String genarateNextCustomerId() {
        String lastId = customerRepository.findLastCustomer();
        int newNumber = 1;
        if (lastId != null && !lastId.isEmpty()) {
            try {
                String digits = lastId.replaceAll("\\D+", "");
                if (!digits.isEmpty()) {
                    newNumber = Integer.parseInt(digits) + 1;
                }
            } catch (NumberFormatException e) {
                System.out.printf("Loi dinh dang id khach hang !" + lastId);
            }
        }
        String candidate = String.format("id#C%05d", newNumber);
        while (customerRepository.existsById(candidate)) {
            newNumber++;
            candidate = String.format("id#C%05d", newNumber);
        }
        return candidate;
    }

    private String generateUniqueUsername(String baseCandidate) {
        String clean = (baseCandidate != null) ? baseCandidate.replaceAll("[^a-zA-Z0-9_.-]", "") : "";
        if (clean.isBlank()) {
            clean = "user";
        }
        String uniqueUsername = clean;
        int counter = 1;
        while (accountRepository.findByUsername(uniqueUsername).isPresent()) {
            uniqueUsername = clean + "_" + counter;
            counter++;
        }
        return uniqueUsername;
    }

    private void applyRegistrationBonus(Customer customer) {
        int currentBalance = customer.getPotatoBalance() != null ? customer.getPotatoBalance() : 0;
        int currentEarned = customer.getTotalPotatoEarned() != null ? customer.getTotalPotatoEarned() : 0;
        customer.setPotatoBalance(Math.addExact(currentBalance, REGISTRATION_BONUS_KHOAI));
        customer.setTotalPotatoEarned(Math.addExact(currentEarned, REGISTRATION_BONUS_KHOAI));
    }

    private void recordRegistrationBonus(Customer savedCustomer) {
        if (savedCustomer == null) return;
        if (potatoTransactionRepository != null) {
            PotatoTransaction tx = new PotatoTransaction();
            tx.setCustomer(savedCustomer);
            tx.setAmount(REGISTRATION_BONUS_KHOAI);
            tx.setBalanceAfter(savedCustomer.getPotatoBalance() != null ? savedCustomer.getPotatoBalance() : REGISTRATION_BONUS_KHOAI);
            tx.setType("REWARD");
            tx.setDescription("Quà chào mừng đăng ký tài khoản mới HALM BOOK (+" + REGISTRATION_BONUS_KHOAI + " Khoai)");
            tx.setCreatedAt(LocalDateTime.now());
            potatoTransactionRepository.save(tx);
        }
        if (notificationRepository != null && savedCustomer.getCustomer_id() != null) {
            notificationRepository.save(Notification.builder()
                    .customerId(savedCustomer.getCustomer_id())
                    .type("REWARD")
                    .title("Quà chào mừng thành viên mới")
                    .message("Chúc mừng bạn đã đăng ký thành công! HALM BOOK tặng bạn +" + REGISTRATION_BONUS_KHOAI + " Khoai vào ví.")
                    .link("/canhan?tab=wallet")
                    .isRead(false)
                    .createdAt(LocalDateTime.now())
                    .build());
        }
    }

    @Transactional
    public void register(RegisterRequest request) {
        if (accountRepository.findByUsername(request.getUsername()).isPresent()) {
            throw new RuntimeException("Ten tai khoan da duoc su dung !");
        }
        if (request.getEmail() != null && !request.getEmail().trim().isEmpty()) {
            if (customerRepository.findByEmail(request.getEmail().trim()).isPresent()) {
                throw new RuntimeException("Email đã được sử dụng bởi tài khoản khác !");
            }
        }
        Account account = new Account();

        account.setUsername(request.getUsername());
        account.setPassword(passwordEncoder.encode(request.getPassword()));
        account.setProvider("HALMBook");
        account.setRole(Role.USER);

        Account savedAccount = accountRepository.save(account);

        Customer customer = new Customer();
        customer.setCustomer_id(genarateNextCustomerId());
        String customerName = (request.getCustomerName() != null && !request.getCustomerName().trim().isEmpty())
                ? request.getCustomerName().trim()
                : savedAccount.getUsername();
        customer.setCustomerName(customerName);
        customer.setEmail(request.getEmail());
        customer.setPhoneNumber(request.getPhoneNumber());
        customer.setAddress(request.getAddress());
        customer.setAccount(savedAccount);
        applyRegistrationBonus(customer);

        Customer savedCustomer = customerRepository.save(customer);
        recordRegistrationBonus(savedCustomer);
    }

    @Override
    @Transactional
    public AuthResponse processGoogleLogin(String accessToken) {
        return socialSession(socialTokenVerifier.google(accessToken, false));
    }

    @Transactional
    public AuthResponse processGoogleIdToken(String idToken) {
        return socialSession(socialTokenVerifier.google(idToken, true));
    }

    @Override
    @Transactional
    public AuthResponse processFacebookLogin(String accessToken) {
        return socialSession(socialTokenVerifier.facebook(accessToken, null, null));
    }

    @Transactional
    public AuthResponse processFacebookLimitedLogin(String authenticationToken, String nonce) {
        return socialSession(socialTokenVerifier.facebook(null, authenticationToken, nonce));
    }

    private AuthResponse socialSession(SocialTokenVerifier.Profile profile) {
        Customer customer = customerRepository.findByEmail(profile.email()).orElse(null);
        // Preserve a Facebook account originally created when email permission was declined.
        if (customer == null && "FACEBOOK".equals(profile.provider())) {
            customer = customerRepository.findByEmail(profile.subject() + "@facebook.halmbook.com").orElse(null);
        }
        Account account;
        boolean isNewCustomer = (customer == null);
        if (isNewCustomer) {
            account = new Account();
            account.setUsername(generateUniqueUsername(profile.email().split("@")[0]));
            account.setProvider(profile.provider());
            account.setRole(Role.USER);
            account.setStatus("ACTIVE");
            account.setPassword(passwordEncoder.encode(java.util.UUID.randomUUID().toString()));
            account = accountRepository.save(account);
            customer = new Customer();
            customer.setCustomer_id(genarateNextCustomerId());
            customer.setCustomerName(profile.name().isBlank() ? account.getUsername() : profile.name());
            customer.setEmail(profile.email());
            customer.setAccount(account);
            applyRegistrationBonus(customer);
        } else {
            account = customer.getAccount();
            if (account == null) throw new IllegalStateException("Customer is missing account association");
        }
        if ("LOCKED".equalsIgnoreCase(account.getStatus())) {
            throw new SocialAuthException(403, "ACCOUNT_LOCKED", "Tài khoản hiện đang bị khóa, vui lòng liên hệ hỗ trợ.");
        }
        if (!profile.picture().isBlank()) customer.setAvatar(profile.picture());
        Customer savedCustomer = customerRepository.save(customer);
        if (isNewCustomer) {
            recordRegistrationBonus(savedCustomer);
        }
        String jwtToken = tokenProvider.generateToken(account.getUsername(), String.valueOf(account.getRole()));
        return new AuthResponse(jwtToken, account, savedCustomer != null ? savedCustomer : customer, String.valueOf(account.getRole()));
    }
}
