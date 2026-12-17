package com.example.demochatbot.service.ai;

import com.example.demochatbot.dto.ChatRequest;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.customer.CustomerService;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.memory.ChatMemory;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class ChatService {
    private static final Logger log = LoggerFactory.getLogger(ChatService.class);
    private static final long RATE_LIMIT_COOLDOWN_NANOS = Duration.ofMinutes(15).toNanos();
    private static final long UNAVAILABLE_COOLDOWN_NANOS = Duration.ofMinutes(2).toNanos();
    private static final long MISSING_MODEL_COOLDOWN_NANOS = Duration.ofHours(1).toNanos();

    private record ProviderState(String status, long checkedAt) {}
    private volatile ProviderState provider;

    /** Report recent real generations only. Checking the badge must never consume Gemini quota. */
    public String aiStatus() {
        var last = provider;
        if (last == null || ticker.getAsLong() - last.checkedAt() >= Duration.ofMinutes(2).toNanos()) {
            return "READY";
        }
        return last.status();
    }

    private static final String SYSTEM_PROMPT = """
            Bạn là Khoai Nhỏ 🥔, linh vật yêu sách của HALM BOOK. Xưng mình, gọi bạn đọc là bạn.
            Trả lời bằng tiếng Việt, ấm áp, dí dỏm, ngắn gọn và rõ ý.
            Dùng công cụ để tra sách, giá, đánh giá, hạng, gói nạp và tài khoản. Không bịa dữ liệu.
            Chỉ tra tài khoản đang đăng nhập. Không yêu cầu mật khẩu, OTP hoặc xác nhận đã thanh toán.
            Nạp Khoai theo hướng dẫn VietQR trong công cụ gói nạp. Phải chờ Admin duyệt. MoMo đang đóng.
            """;
    private static final Pattern DETAILED = Pattern.compile(
            "\\b(phan tich|so sanh|chi tiet|tom tat|giai thich|ke hoach|lo trinh|danh gia|ly do)\\b");
    private static final Pattern FOLLOW_UP = Pattern.compile(
            "\\b(tiep theo|noi tiep|vua roi|o tren|danh sach tren|cuon do|quyen do|cuon ay|cuon thu|con cuon)\\b");

    private final ChatClient chatClient;
    private final OpenAiChatOptions options;
    private final BookRepository bookRepository;
    private final MascotAnswers answers;
    private final EvaluateRepository evaluateRepository;
    private final CustomerRepository customerRepository;
    private final CustomerService customerService;
    private final ChatHistoryStore historyStore;
    private final Object[] conversationLocks = java.util.stream.IntStream.range(0, 64).mapToObj(i -> new Object()).toArray();
    private final ChatMemory chatMemory;
    private final List<String> modelCandidates;
    private final Map<String, Long> modelCooldowns = new ConcurrentHashMap<>();
    private final LongSupplier ticker;

    public ChatService(
            ChatClient.Builder builder,
            OpenAiChatOptions options,
            BookRepository bookRepository,
            MascotAnswers answers,
            EvaluateRepository evaluateRepository,
            CustomerRepository customerRepository,
            CustomerService customerService,
            ChatHistoryStore historyStore,
            ChatMemory chatMemory) {
        this(builder, options, bookRepository, answers, evaluateRepository,
                customerRepository, customerService, historyStore, chatMemory, List.of(), System::nanoTime);
    }

    @Autowired
    public ChatService(
            ChatClient.Builder builder,
            OpenAiChatOptions options,
            BookRepository bookRepository,
            MascotAnswers answers,
            EvaluateRepository evaluateRepository,
            CustomerRepository customerRepository,
            CustomerService customerService,
            ChatHistoryStore historyStore,
            ChatMemory chatMemory,
            @Value("${halm.ai.fallback-models:}") List<String> fallbackModels) {
        this(builder, options, bookRepository, answers, evaluateRepository,
                customerRepository, customerService, historyStore, chatMemory, fallbackModels, System::nanoTime);
    }

    public ChatService(
            ChatClient.Builder builder,
            OpenAiChatOptions options,
            BookRepository bookRepository,
            MascotAnswers answers,
            EvaluateRepository evaluateRepository,
            CustomerRepository customerRepository,
            CustomerService customerService,
            ChatHistoryStore historyStore,
            ChatMemory chatMemory,
            List<String> fallbackModels,
            LongSupplier ticker) {

        this.options = options;
        this.bookRepository = bookRepository;
        this.answers = answers;
        this.evaluateRepository = evaluateRepository;
        this.customerRepository = customerRepository;
        this.customerService = customerService;
        this.historyStore = historyStore;
        this.chatMemory = chatMemory;
        this.ticker = Objects.requireNonNull(ticker);
        this.modelCandidates = buildModelCandidates(options != null ? options.getModel() : null, fallbackModels);
        // Derive tool schemas once for this client. Each invocation still queries the current reader.
        this.chatClient = builder.defaultTools(this).build();
    }

    private static List<String> buildModelCandidates(String primary, List<String> fallbackModels) {
        Set<String> ordered = new LinkedHashSet<>();
        if (primary != null && !primary.isBlank()) {
            ordered.add(primary.strip());
        }
        if (fallbackModels != null) {
            for (String entry : fallbackModels) {
                if (entry == null) continue;
                for (String token : entry.split(",")) {
                    String trimmed = token.strip();
                    if (!trimmed.isEmpty()) ordered.add(trimmed);
                }
            }
        }
        return List.copyOf(ordered);
    }

    // =========================================================================
    // SPRING AI TOOLS: CUNG CẤP KHẢ NĂNG TRUY VẤN DATABASE CHO GEMINI AI
    // =========================================================================

    @Tool(description = "Tra tối đa 5 sách HALM BOOK theo tên, tác giả hoặc thể loại.")
    public String searchBooksInDatabase(String keyword) {
        try {
            var books = bookRepository.searchBooksForChat(keyword == null ? "" : keyword.trim(),
                    org.springframework.data.domain.PageRequest.of(0, 5));

            if (books.isEmpty()) {
                return "Không tìm thấy tác phẩm nào khớp với từ khóa: '" + keyword + "'.";
            }

            return books.stream().limit(5)
                    .map(b -> {
                        String author = (b.getAuthor() != null && !b.getAuthor().isBlank()) ? b.getAuthor() : "Đang cập nhật";
                        double price = b.getRent_price() != null ? b.getRent_price() : 0.0;
                        int pages = b.getTotalPages() != null ? b.getTotalPages() : 0;
                        int readCount = b.getReadCount() != null ? b.getReadCount() : 0;
                        String format = b.getFileFormat() != null ? b.getFileFormat() : "Ebook";

                        return String.format(
                                "• %s | \"%s\" – %s | Giá gốc %.0f Khoai | %s | %d trang | %d lượt đọc",
                                b.getBook_id(), b.getBookName(), author, price, format, pages, readCount
                        );
                    })
                    .collect(Collectors.joining("\n"));

        } catch (Exception e) {
            return "Khoai Nhỏ chưa tra được sách lúc này.";
        }
    }

    @Tool(description = "Tra gói nạp, giá, khuyến mãi và cách nạp Khoai.")
    public String getPotatoPackagesAndPromotions() {
        return answers.packages();
    }

    @Tool(description = "Tra điểm sao và nhận xét của độc giả theo tên sách.")
    public String getBookEvaluationAndRating(String bookTitleOrKeyword) {
        try {
            var books = bookRepository.findByBookNameContainingIgnoreCase(bookTitleOrKeyword);
            if (books.isEmpty()) {
                return "Không tìm thấy cuốn sách nào khớp với: '" + bookTitleOrKeyword + "' để tra cứu đánh giá.";
            }

            Book book = books.get(0);
            List<Evaluate> evaluates = evaluateRepository.findByBook(book);

            if (evaluates.isEmpty()) {
                return String.format("Tác phẩm \"%s\" của tác giả %s hiện chưa có bình luận nào. Bạn có thể là người đầu tiên trải nghiệm và để lại đánh giá 5 sao!",
                        book.getBookName(), book.getAuthor());
            }

            double avgRating = evaluates.stream()
                    .filter(e -> e.getStar() > 0)
                    .mapToInt(Evaluate::getStar)
                    .average()
                    .orElse(5.0);

            StringBuilder sb = new StringBuilder();
            sb.append(String.format("Tác phẩm: \"%s\" (Tác giả: %s)\n", book.getBookName(), book.getAuthor()));
            sb.append(String.format("• Đánh giá trung bình: %.1f/5.0 ⭐ (Dựa trên %d lượt đánh giá của bạn đọc)\n", avgRating, evaluates.size()));
            sb.append("• Một số nhận xét tiêu biểu từ độc giả:\n");

            evaluates.stream().limit(3).forEach(e -> {
                String reviewer = e.getCustomer() != null ? e.getCustomer().getCustomerName() : "Độc giả ẩn danh";
                sb.append(String.format("  - %s (%d⭐): \"%s\"\n", reviewer, e.getStar(), e.getContent()));
            });

            return sb.toString();
        } catch (Exception e) {
            return "Lỗi khi tra cứu đánh giá sách: " + e.getMessage();
        }
    }

    @Tool(description = "Tra điều kiện và quyền lợi các hạng thành viên.")
    public String getMembershipTierDetails() {
        return answers.tiers();
    }

    @Tool(description = "Tra số dư Khoai, hạng và chuỗi điểm danh của bạn đọc hiện tại.")
    public String getMyReaderAccountInfo() {
        try {
            int accountId = customerService.getCurrentAccountId();
            if (accountId <= 0) {
                return "Bạn hiện đang trò chuyện với tư cách Khách Vãng Lai. Hãy đăng nhập tài khoản để Khoai Nhỏ kiểm tra số dư ví và thứ hạng của bạn nhé!";
            }

            Customer customer = customerRepository.findCustomerById(accountId);
            if (customer == null) {
                return "Không tìm thấy hồ sơ bạn đọc.";
            }

            String tierName = customer.getMembershipTier() != null ? customer.getMembershipTier().getTierName() : "Thợ Cày 🥉";
            int potato = customer.getPotatoBalance() != null ? customer.getPotatoBalance() : 0;
            int streak = MascotAnswers.streak(customer);

            return String.format(
                    "Thông tin bạn đọc của bạn:\n• Họ tên: %s\n• Hạng thành viên hiện tại: %s\n• Số dư Ví Khoai Tây: %,d 🥔\n• Chuỗi ngày điểm danh liên tiếp: %d ngày 🔥",
                    customer.getCustomerName(), tierName, potato, streak
            );
        } catch (Exception e) {
            return "Vui lòng đăng nhập để xem thông tin cá nhân của bạn.";
        }
    }

    // =========================================================================
    // XỬ LÝ TRÒ CHUYỆN & LƯU LỊCH SỬ CHAT VÀO DATABASE
    // =========================================================================

    public String chat(ChatRequest chatRequest, String accountId) {
        if (accountId == null || accountId.isBlank()) {
            throw new IllegalArgumentException("accountId không được để trống");
        }

        String conversationId = conversationId(accountId, chatRequest.conversationId());
        synchronized (lockFor(conversationId)) {
            return chatTurn(chatRequest, accountId, conversationId);
        }
    }

    private String chatTurn(ChatRequest chatRequest, String accountId, String conversationId) {
        Customer customer = resolveCustomer(accountId);
        String question = chatRequest.message();
        String reply = answers.direct(question, customer).orElseGet(() -> {
            try {
                return askGemini(question, customer, conversationId);
            } catch (AiChatException failure) {
                // Only persist a genuine, relevant catalog result. Never store the provider error.
                return answers.catalogFallback(question).orElseThrow(() -> failure);
            }
        });
        // Both paths commit a complete turn. A failed write must reach the caller.
        if (customer != null) {
            historyStore.saveTurn(customer, question, reply);
        } else {
            chatMemory.add(conversationId, List.of(new UserMessage(question), new AssistantMessage(reply)));
        }
        return reply;
    }

    private String askGemini(String question, Customer customer, String conversationId) {
        String normalized = MascotAnswers.normalize(question);
        boolean detailed = DETAILED.matcher(normalized).find();
        int limit = detailed || FOLLOW_UP.matcher(normalized).find() ? 10 : 8;
        List<Message> context = new ArrayList<>(limit);
        if (customer != null) {
            for (Chat_Message message : historyStore.recent(customer, limit)) {
                context.add("USER".equalsIgnoreCase(message.getSender())
                        ? new UserMessage(message.getContent())
                        : new AssistantMessage(MascotAnswers.forContext(message.getContent())));
            }
        } else {
            List<Message> previous = chatMemory.get(conversationId);
            for (Message message : previous.subList(Math.max(0, previous.size() - limit), previous.size())) {
                context.add(message instanceof AssistantMessage
                        ? new AssistantMessage(MascotAnswers.forContext(message.getText())) : message);
            }
        }
        List<String> candidates = candidateModelsForTurn();
        AiChatException lastFailure = null;
        for (String modelName : candidates) {
            long started = ticker.getAsLong();
            try {
                var requestOptions = options.mutate().maxTokens(detailed ? 1024 : 512);
                if (modelName != null) {
                    requestOptions.model(modelName);
                }
                String aiResponse = chatClient.prompt()
                        .system(SYSTEM_PROMPT)
                        .messages(context)
                        .user(question)
                        .options(requestOptions)
                        .call()
                        .content();

                if (aiResponse == null || aiResponse.isBlank()) {
                    throw new IllegalStateException("AI returned an empty response");
                }
                if (modelName != null) {
                    modelCooldowns.remove(modelName);
                }
                provider = new ProviderState("ONLINE", ticker.getAsLong());
                return aiResponse;
            } catch (Exception e) {
                AiChatException failure = AiChatException.from(e);
                lastFailure = failure;
                long cooldownNanos = cooldownForUpstreamStatus(failure.upstreamStatus());
                log.warn("AI request failed: model={}, code={}, upstreamStatus={}, elapsedMs={}, causes={}",
                        modelName != null ? modelName : "default",
                        failure.errorCode(), failure.upstreamStatus(),
                        Duration.ofNanos(ticker.getAsLong() - started).toMillis(), failure.causeTypes());
                if (cooldownNanos > 0L && modelName != null) {
                    modelCooldowns.put(modelName, ticker.getAsLong() + cooldownNanos);
                    continue;
                }
                break;
            }
        }
        if (lastFailure.upstreamStatus() != 400) provider = new ProviderState("LIMITED", ticker.getAsLong());
        throw lastFailure;
    }

    private List<String> candidateModelsForTurn() {
        if (modelCandidates.isEmpty()) {
            return Collections.singletonList(null);
        }
        long now = ticker.getAsLong();
        List<String> active = new ArrayList<>(modelCandidates.size());
        String earliestRecoveryModel = null;
        long closestRemaining = Long.MAX_VALUE;
        for (String candidate : modelCandidates) {
            Long cooldownUntil = modelCooldowns.get(candidate);
            if (cooldownUntil == null) {
                active.add(candidate);
            } else if (now - cooldownUntil >= 0L) {
                modelCooldowns.remove(candidate, cooldownUntil);
                active.add(candidate);
            } else {
                long remaining = cooldownUntil - now;
                if (remaining < closestRemaining) {
                    closestRemaining = remaining;
                    earliestRecoveryModel = candidate;
                }
            }
        }
        if (!active.isEmpty()) {
            return active;
        }
        return earliestRecoveryModel != null ? List.of(earliestRecoveryModel) : modelCandidates;
    }

    private static long cooldownForUpstreamStatus(int upstreamStatus) {
        return switch (upstreamStatus) {
            case 429 -> RATE_LIMIT_COOLDOWN_NANOS;
            case 404 -> MISSING_MODEL_COOLDOWN_NANOS;
            case 503 -> UNAVAILABLE_COOLDOWN_NANOS;
            default -> 0L;
        };
    }

    public List<Map<String, Object>> getChatHistory(String accountId) {
        Customer customer = resolveCustomer(accountId);
        if (customer == null) return Collections.emptyList();
        return historyStore.read(customer).stream().map(m -> {
            Map<String, Object> row = new HashMap<>();
            row.put("id", m.getChatMessage_id());
            row.put("sender", "USER".equalsIgnoreCase(m.getSender()) ? "user" : "bot");
            row.put("content", m.getContent());
            row.put("sentAt", m.getSent_at());
            return row;
        }).toList();
    }

    public void clearChatHistory(String accountId, String guestConversationId) {
        String key = conversationId(accountId, guestConversationId);
        synchronized (lockFor(key)) {
            Customer customer = resolveCustomer(accountId);
            if (customer != null) historyStore.clear(customer);
            chatMemory.clear(key);
        }
    }

    private Object lockFor(String conversationId) {
        return conversationLocks[Math.floorMod(conversationId.hashCode(), conversationLocks.length)];
    }

    private String conversationId(String accountId, String guestConversationId) {
        if (!"guest_session".equals(accountId)) return "account:" + accountId;
        // A missing/invalid guest identifier must never fall back to shared memory.
        try { return "guest:" + UUID.fromString(guestConversationId); }
        catch (Exception e) { return "guest:" + UUID.randomUUID(); }
    }

    private Customer resolveCustomer(String accountId) {
        if (accountId == null || "guest_session".equals(accountId)) return null;
        int accId;
        try { accId = customerService.getCurrentAccountId(); }
        catch (RuntimeException e) { return customerRepository.findByEmail(accountId).orElse(null); }
        return customerService.findCustomerById(accId);
    }
}
