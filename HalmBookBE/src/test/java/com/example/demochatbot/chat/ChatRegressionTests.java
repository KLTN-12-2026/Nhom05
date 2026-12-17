package com.example.demochatbot.chat;

import com.example.demochatbot.controller.*;
import com.example.demochatbot.dto.ChatRequest;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.ai.*;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.support.SupportChatHistory;
import org.junit.jupiter.api.*;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.memory.MessageWindowChatMemory;
import org.springframework.ai.chat.messages.*;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import org.mockito.ArgumentCaptor;
import com.example.demochatbot.config.GlobalExceptionHandler;
import com.openai.errors.InternalServerException;
import com.openai.errors.OpenAIServiceException;
import com.openai.core.http.Headers;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ChatRegressionTests {
    private final Customer customer = new Customer();
    private final CustomerService customers = mock(CustomerService.class);
    private final ChatHistoryStore history = mock(ChatHistoryStore.class);
    private final BookRepository books = mock(BookRepository.class);
    private final ChatClient.Builder builder = mock(ChatClient.Builder.class, RETURNS_SELF);
    private final ChatClient client = mock(ChatClient.class);
    private final ChatClient.ChatClientRequestSpec prompt = mock(ChatClient.ChatClientRequestSpec.class, RETURNS_SELF);
    private final ChatClient.CallResponseSpec response = mock(ChatClient.CallResponseSpec.class);
    private ChatService ai;

    @BeforeEach void setup() {
        customer.setCustomer_id("reader-1");
        customer.setEmail("reader@example.test");
        when(customers.getCurrentAccountId()).thenReturn(7);
        when(customers.findCustomerById(7)).thenReturn(customer);
        when(builder.build()).thenReturn(client);
        when(client.prompt()).thenReturn(prompt);
        when(prompt.call()).thenReturn(response);
        when(response.content()).thenReturn("Xin chào bạn đọc");
        var answers = new MascotAnswers(new MascotCatalogCache(), mock(PotatoPackageRepository.class),
                mock(com.example.demochatbot.service.tier.TierService.class), books,
                mock(MissionRepository.class), mock(AccessRecordRepository.class));
        ai = new ChatService(builder, OpenAiChatOptions.builder().build(), books, answers,
                mock(EvaluateRepository.class), mock(CustomerRepository.class),
                customers, history, MessageWindowChatMemory.builder().maxMessages(20).build());
    }

    @Test void screenshotIntroductionAndUsageHelpStayLocalForBothKindsOfReader() {
        for (String question : List.of("Xin chào m giới thiệu về bản thân đi", "M là ai?", "Bạn tên gì?",
                "Chào Khoai Nhỏ, giới thiệu về bản thân nhé!", "Tự giới thiệu bản thân", "Bạn có thể làm được gì?")) {
            assertTrue(ai.chat(new ChatRequest(question), "guest_session").contains("Khoai Nhỏ"));
        }
        String question = "Hướng dẫn sử dụng HALM BOOK";
        String reply = ai.chat(new ChatRequest(question), customer.getEmail());
        assertTrue(reply.contains("Tủ sách"));
        verify(history).saveTurn(customer, question, reply);
        verifyNoInteractions(client, books);
        assertEquals("READY", ai.aiStatus());
    }

    @Test void catalogAnswersAreScopedAndBoundedWithoutInvokingGemini() {
        var book = new Book();
        book.setBookName("Nhà Giả Kim");
        book.setAuthor("Paulo Coelho");
        var page = org.springframework.data.domain.PageRequest.of(0, 5);
        when(books.lookupPublishedForChat("AUTHOR", "Paulo Coelho", page)).thenReturn(List.of(book));
        when(books.lookupPublishedForChat("ALL", "Nhà Giả Kim", page)).thenReturn(List.of(book));
        when(books.lookupPublishedForChat("CATEGORY", "Tiểu thuyết", page)).thenReturn(List.of(book));
        when(books.lookupPublishedForChat("TITLE", "Nhà Giả Kim", page)).thenReturn(List.of(book));
        for (var q : List.of("Tìm sách của tác giả Paulo Coelho?", "Tìm sách “Nhà Giả Kim”",
                "Sách thuộc thể loại Tiểu thuyết", "Tra cứu sách tên Nhà Giả Kim")) {
            assertTrue(ai.chat(new ChatRequest(q), "guest_session").contains("Nhà Giả Kim — Paulo Coelho"), q);
        }
        assertTrue(ai.chat(new ChatRequest("Tìm sách xyz123"), "guest_session").contains("chưa tìm thấy"));
        verifyNoInteractions(client, history);
    }

    @Test void modelStillHandlesCompoundQuestionsAndDoesNotRunUnrequestedSearches() {
        for (String q : List.of("Xin chào m giới thiệu về bản thân và so sánh hai cuốn sách",
                "Tìm sách Nhà Giả Kim và tóm tắt cho tôi", "Tìm sách phù hợp với tôi", "Tìm sách dưới 30 Khoai")) {
            assertEquals("Xin chào bạn đọc", ai.chat(new ChatRequest(q), "guest_session"));
        }
        verifyNoInteractions(books);
    }

    @Test void realCatalogFallbackPersistsOneTurnWithoutMarkingProviderOnline() {
        var book = new Book();
        book.setBookName("Nhà Giả Kim");
        when(books.lookupPublishedForChat(eq("AUTHOR"), eq("Paulo Coelho"), any())).thenReturn(List.of(book));
        when(response.content()).thenThrow(unavailable()).thenReturn("Hoạt động trở lại");
        String q = "Gợi ý sách của tác giả Paulo Coelho";
        String reply = ai.chat(new ChatRequest(q), customer.getEmail());
        assertTrue(reply.contains("AI đang gián đoạn") && reply.contains("Nhà Giả Kim"));
        verify(history).saveTurn(customer, q, reply);
        assertEquals("LIMITED", ai.aiStatus());
        ai.chat(new ChatRequest("Xin chào"), "guest_session");
        assertEquals("LIMITED", ai.aiStatus());
        assertEquals("Hoạt động trở lại", ai.chat(new ChatRequest("Phân tích cuốn đó"), "guest_session"));
        assertEquals("ONLINE", ai.aiStatus());
    }

    @Test void interruptedIoTimeoutAndOfflineStatusAreReportedWithoutLeakingDetails() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new ChatController(ai)).setControllerAdvice(new GlobalExceptionHandler()).build();
        var statusRequest = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/chat/status");
        mvc.perform(statusRequest).andExpect(status().isOk()).andExpect(jsonPath("$.aiStatus").value("READY"))
                .andExpect(header().string("Cache-Control", "no-store"));
        verifyNoInteractions(client);
        when(response.content()).thenThrow(new com.openai.errors.OpenAIIoException("private data",
                new java.io.InterruptedIOException("timeout")));
        mvc.perform(post("/api/chat").contentType("application/json").content("{\"message\":\"test prompt\"}"))
                .andExpect(status().isGatewayTimeout()).andExpect(jsonPath("$.error").value("AI_TIMEOUT"))
                .andExpect(jsonPath("$.aiStatus").value("LIMITED")).andExpect(header().string("Retry-After", "10"))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("private data"))));
        mvc.perform(statusRequest).andExpect(jsonPath("$.aiStatus").value("LIMITED"));
        mvc.perform(post("/api/chat").contentType("application/json").content("{\"message\":\"Xin chào\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.aiStatus").value("LIMITED"));
        verify(response, times(1)).content();
        verifyNoInteractions(history);
        assertEquals("AI_CONNECTION_ERROR", AiChatException.from(new java.net.UnknownHostException()).errorCode());
        assertEquals("AI_CONNECTION_ERROR", AiChatException.from(new javax.net.ssl.SSLHandshakeException("TLS")).errorCode());
        assertNotEquals("AI_TIMEOUT", AiChatException.from(new java.io.InterruptedIOException("interrupted")).errorCode());
    }

    @Test void localAnswerUsesFreshBalanceAndSavesOnlyOneTurnPerMessage() {
        var request = new ChatRequest("  Tôi còn bao nhiêu KHOAI? ");
        customer.setPotatoBalance(35);
        String first = ai.chat(request, customer.getEmail());
        customer.setPotatoBalance(17);
        String second = ai.chat(request, customer.getEmail());
        assertTrue(first.contains("35 Khoai"));
        assertTrue(second.contains("17 Khoai"));
        verify(history).saveTurn(customer, request.message(), first);
        verify(history).saveTurn(customer, request.message(), second);
        verifyNoMoreInteractions(history);
        verifyNoInteractions(client);
    }

    @Test void accountsSharingAClientConversationIdDoNotShareAnswers() {
        var second = new Customer();
        second.setCustomer_id("reader-2");
        second.setPotatoBalance(100);
        customer.setPotatoBalance(19);
        when(customers.getCurrentAccountId()).thenReturn(7, 8);
        when(customers.findCustomerById(8)).thenReturn(second);
        var question = new ChatRequest("Số dư Khoai hiện tại của tôi?", UUID.randomUUID().toString());
        String firstReply = ai.chat(question, customer.getEmail());
        String secondReply = ai.chat(question, "other@example.test");
        assertTrue(firstReply.contains("19 Khoai"));
        assertTrue(secondReply.contains("100 Khoai"));
        verify(history).saveTurn(customer, question.message(), firstReply);
        verify(history).saveTurn(second, question.message(), secondReply);
        verifyNoInteractions(client);
    }

    @Test void failedLocalWriteIsNotReportedAsSuccess() {
        doThrow(new IllegalStateException("DB unavailable")).when(history).saveTurn(any(), anyString(), anyString());
        assertThrows(IllegalStateException.class, () -> ai.chat(new ChatRequest("Xin chào"), customer.getEmail()));
        verifyNoInteractions(client);
    }

    @Test void guestLocalTurnsAreIsolatedBoundedAndCleared() {
        String a = UUID.randomUUID().toString(), b = UUID.randomUUID().toString();
        for (int i = 0; i < 6; i++) {
            String reply = ai.chat(new ChatRequest("Số dư ví của tôi?", a), "guest_session");
            assertTrue(reply.contains("đăng nhập"));
        }
        verifyNoInteractions(client, customers, history);
        ai.chat(new ChatRequest("Tư vấn đọc sách", b), "guest_session");
        ai.chat(new ChatRequest("Tư vấn đọc sách", a), "guest_session");
        ai.chat(new ChatRequest("Phân tích cuốn đó", a), "guest_session");
        ai.clearChatHistory("guest_session", a);
        ai.chat(new ChatRequest("Bắt đầu lại", a), "guest_session");
        ArgumentCaptor<List<Message>> context = ArgumentCaptor.captor();
        verify(prompt, times(4)).messages(context.capture());
        assertEquals(List.of(0, 8, 10, 0), context.getAllValues().stream().map(List::size).toList());
        assertTrue(context.getAllValues().get(1).getLast().getText().contains("đăng nhập"));
        verifyNoInteractions(history);
    }

    @Test void compoundPromptUsesGeminiAndFullHistoryRemainsAvailable() {
        var request = new ChatRequest("Chào Khoai Nhỏ, so sánh hai cuốn sách này giúp tôi!");
        assertEquals("Xin chào bạn đọc", ai.chat(request, customer.getEmail()));
        verify(history).recent(customer, 10);
        verify(history, never()).read(any());
        when(history.read(customer)).thenReturn(Collections.nCopies(32, new Chat_Message()));
        assertEquals(32, ai.getChatHistory(customer.getEmail()).size());
    }

    @Test void modelContextIsLimitedInTheQueryAndReversedToChronologicalOrder() {
        var messages = mock(ChatMessageRepository.class);
        var store = new ChatHistoryStore(mock(ChatSessionRepository.class), messages);
        Chat_Message oldest = new Chat_Message(), newest = new Chat_Message();
        oldest.setSender("USER");
        newest.setSender("BOT");
        when(messages.findRecentForChat(customer.getCustomer_id(), org.springframework.data.domain.PageRequest.of(0, 8)))
                .thenReturn(List.of(newest, oldest));
        assertEquals(List.of(oldest, newest), store.recent(customer, 8));
        verify(messages, never()).findByCustomerIdOrderBySentAtAsc(anyString());
    }

    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }

    @Test void aiUsesPersistedHistoryAndSavesOneCompleteTurn() {
        Chat_Message previous = new Chat_Message();
        previous.setSender("USER");
        previous.setContent("Tôi thích truyện trinh thám");
        when(history.recent(customer, 8)).thenReturn(List.of(previous));
        assertEquals("Xin chào bạn đọc", ai.chat(new ChatRequest("Gợi ý sách"), "reader@example.test"));
        ArgumentCaptor<List<Message>> context = ArgumentCaptor.captor();
        verify(prompt).messages(context.capture());
        assertEquals("Tôi thích truyện trinh thám", context.getValue().getFirst().getText());
        verify(history).saveTurn(customer, "Gợi ý sách", "Xin chào bạn đọc");
    }

    @Test void failedDatabaseWriteIsNotReportedAsASuccessfulAiReply() {
        doThrow(new IllegalStateException("DB unavailable")).when(history).saveTurn(any(), anyString(), anyString());
        assertThrows(IllegalStateException.class, () -> ai.chat(new ChatRequest("Gợi ý sách"), "reader@example.test"));
        verify(response, times(1)).content();
    }

    private InternalServerException unavailable() {
        return InternalServerException.builder().statusCode(503).headers(Headers.builder().build()).build();
    }

    @Test void provider503DoesNotSaveAnErrorAsAnAssistantReply() {
        when(response.content()).thenThrow(unavailable());
        AiChatException error = assertThrows(AiChatException.class,
                () -> ai.chat(new ChatRequest("Gợi ý sách"), "reader@example.test"));
        assertEquals(503, error.status().value());
        assertEquals("AI_UNAVAILABLE", error.errorCode());
        verify(history, never()).saveTurn(any(), anyString(), anyString());
    }

    @Test void guestProviderFailureDoesNotPolluteContextOnRetry() {
        String conversation = UUID.randomUUID().toString();
        when(response.content()).thenThrow(unavailable()).thenReturn("Đã hoạt động lại");
        assertThrows(AiChatException.class, () -> ai.chat(new ChatRequest("Gợi ý sách", conversation), "guest_session"));
        assertEquals("Đã hoạt động lại", ai.chat(new ChatRequest("Gợi ý sách", conversation), "guest_session"));
        ArgumentCaptor<List<Message>> context = ArgumentCaptor.captor();
        verify(prompt, times(2)).messages(context.capture());
        assertTrue(context.getAllValues().stream().allMatch(List::isEmpty));
        verifyNoInteractions(history);
    }

    @Test void provider503ReachesClientsAsRetryableHttp503() throws Exception {
        when(response.content()).thenThrow(unavailable());
        MockMvcBuilders.standaloneSetup(new ChatController(ai)).setControllerAdvice(new GlobalExceptionHandler()).build()
                .perform(post("/api/chat").contentType("application/json").content("{\"message\":\"Recommend a book\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "20"))
                .andExpect(jsonPath("$.error").value("AI_UNAVAILABLE"))
                .andExpect(jsonPath("$.retryable").value(true))
                .andExpect(jsonPath("$.reply").isNotEmpty());
    }

    @Test void upstreamCredentialFailureDoesNotExpireTheReadersLogin() {
        OpenAIServiceException provider = mock(OpenAIServiceException.class);
        when(provider.statusCode()).thenReturn(401);
        AiChatException error = AiChatException.from(provider);
        assertEquals(503, error.status().value());
        assertEquals("AI_CONFIGURATION_ERROR", error.errorCode());
        assertEquals(0, error.retryAfterSeconds());
    }

    @Test void wrappedRateLimitAndTimeoutUseDifferentErrorCodes() {
        OpenAIServiceException provider = mock(OpenAIServiceException.class);
        when(provider.statusCode()).thenReturn(429);
        AiChatException quota = AiChatException.from(new RuntimeException("wrapped", provider));
        assertEquals(429, quota.status().value());
        assertEquals("AI_RATE_LIMITED", quota.errorCode());
        AiChatException timeout = AiChatException.from(new RuntimeException(new java.net.SocketTimeoutException()));
        assertEquals(504, timeout.status().value());
        assertEquals("AI_TIMEOUT", timeout.errorCode());
    }

    @Test void emptyReplyFailsWithoutCreatingHistory() {
        when(response.content()).thenReturn(" ");
        assertThrows(AiChatException.class, () -> ai.chat(new ChatRequest("Gợi ý sách"), "reader@example.test"));
        verify(history, never()).saveTurn(any(), anyString(), anyString());
    }

    @Test void guestsHaveSeparateContextsAndClearForgetsConversation() {
        String first = UUID.randomUUID().toString(), second = UUID.randomUUID().toString();
        ai.chat(new ChatRequest("Bí mật của A", first), "guest_session");
        ai.chat(new ChatRequest("Chào từ B", second), "guest_session");
        ai.chat(new ChatRequest("Nhớ gì không?", first), "guest_session");
        ai.clearChatHistory("guest_session", first);
        ai.chat(new ChatRequest("Bắt đầu lại", first), "guest_session");
        ArgumentCaptor<List<Message>> context = ArgumentCaptor.captor();
        verify(prompt, times(4)).messages(context.capture());
        assertTrue(context.getAllValues().get(1).isEmpty());
        assertEquals("Bí mật của A", context.getAllValues().get(2).getFirst().getText());
        assertTrue(context.getAllValues().get(3).isEmpty());
        verifyNoInteractions(history);
    }

    @Test void missingGuestIdsNeverShareContext() {
        ai.chat(new ChatRequest("A"), "guest_session");
        ai.chat(new ChatRequest("B"), "guest_session");
        ArgumentCaptor<List<Message>> context = ArgumentCaptor.captor();
        verify(prompt, times(2)).messages(context.capture());
        assertTrue(context.getAllValues().stream().allMatch(List::isEmpty));
    }

    @Test void sameContentIsPreservedButRetryOfSameSupportRequestIsIdempotent() {
        SupportTicketRepository repository = mock(SupportTicketRepository.class);
        UserSupportController controller = new UserSupportController();
        ReflectionTestUtils.setField(controller, "supportTicketRepository", repository);
        ReflectionTestUtils.setField(controller, "customerService", customers);
        SupportTicket ticket = new SupportTicket();
        ticket.setTicketId(1L);
        ticket.setCustomer(customer);
        ticket.setSenderName("Reader");
        ticket.setMessage("Xin hỗ trợ");
        ticket.setCreatedAt(LocalDateTime.now());
        when(repository.findByIdForUpdate(1L)).thenReturn(Optional.of(ticket));
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                "reader@example.test", "", List.of()));
        assertEquals(200, controller.addUserMessage(1L, Map.of("message", "Xin hỗ trợ", "requestId", "one")).getStatusCode().value());
        assertEquals(200, controller.addUserMessage(1L, Map.of("message", "Xin hỗ trợ", "requestId", "two")).getStatusCode().value());
        assertEquals(200, controller.addUserMessage(1L, Map.of("message", "Xin hỗ trợ", "requestId", "two")).getStatusCode().value());
        assertEquals(3, SupportChatHistory.read(ticket, "").size());
        verify(repository, times(2)).save(ticket);
    }

    @Test void corruptSupportTranscriptCannotBeSilentlyOverwritten() {
        SupportTicket ticket = new SupportTicket();
        ticket.setMessage("legacy message");
        ticket.setChatHistory("{broken");
        assertThrows(IllegalStateException.class, () -> SupportChatHistory.read(ticket, ""));
        assertEquals("{broken", ticket.getChatHistory());
    }

    @Test void adminReplyRetryDoesNotDuplicateMessageOrNotification() {
        SupportTicketRepository repository = mock(SupportTicketRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        SupportTicketAdminController controller = new SupportTicketAdminController();
        ReflectionTestUtils.setField(controller, "supportTicketRepository", repository);
        ReflectionTestUtils.setField(controller, "notificationRepository", notifications);
        SupportTicket ticket = new SupportTicket();
        ticket.setTicketId(2L);
        ticket.setCustomer(customer);
        ticket.setMessage("Cần giúp");
        when(repository.findByIdForUpdate(2L)).thenReturn(Optional.of(ticket));
        Map<String, String> body = Map.of("reply", "Đã kiểm tra", "requestId", "admin-one");
        assertEquals(200, controller.replyTicket(2L, body).getStatusCode().value());
        assertEquals(200, controller.replyTicket(2L, body).getStatusCode().value());
        assertEquals(2, SupportChatHistory.read(ticket, "").size());
        verify(repository, times(1)).save(ticket);
        verify(notifications, times(1)).save(any());
    }

    @Test void storedAiMessagesAreNotDeduplicatedByContent() {
        ChatSessionRepository sessions = mock(ChatSessionRepository.class);
        ChatMessageRepository messages = mock(ChatMessageRepository.class);
        when(sessions.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        ChatHistoryStore store = new ChatHistoryStore(sessions, messages);
        store.saveTurn(customer, "Chào", "Chào");
        store.saveTurn(customer, "Chào", "Chào");
        ArgumentCaptor<Chat_Message> saved = ArgumentCaptor.forClass(Chat_Message.class);
        verify(messages, times(4)).save(saved.capture());
        assertEquals(List.of("USER", "BOT", "USER", "BOT"), saved.getAllValues().stream().map(Chat_Message::getSender).toList());
    }

    private OpenAIServiceException upstreamStatus(int statusCode) {
        OpenAIServiceException provider = mock(OpenAIServiceException.class);
        when(provider.statusCode()).thenReturn(statusCode);
        return provider;
    }

    private ChatService fallbackService(List<String> fallbacks, LongSupplier ticker) {
        var answers = new MascotAnswers(new MascotCatalogCache(), mock(PotatoPackageRepository.class),
                mock(com.example.demochatbot.service.tier.TierService.class), books,
                mock(MissionRepository.class), mock(AccessRecordRepository.class));
        return new ChatService(builder, OpenAiChatOptions.builder().model("gemini-3.1-flash-lite").build(),
                books, answers, mock(EvaluateRepository.class), mock(CustomerRepository.class),
                customers, history, MessageWindowChatMemory.builder().maxMessages(20).build(),
                fallbacks, ticker);
    }

    @Test void rateLimitedPrimarySwitchesToHealthyFallbackAndSkipsDuringCooldown() {
        var clock = new AtomicLong(1_000_000_000L);
        var fallbackAi = fallbackService(List.of("gemini-3-flash-preview", "gemini-3.5-flash-lite"), clock::get);
        var rateLimited = upstreamStatus(429);

        when(response.content())
                .thenThrow(rateLimited)
                .thenReturn("Trả lời từ model dự phòng")
                .thenReturn("Tiếp tục dùng model dự phòng")
                .thenReturn("Quay lại model chính sau cooldown");

        assertEquals("Trả lời từ model dự phòng", fallbackAi.chat(new ChatRequest("Gợi ý sách"), "guest_session"));
        assertEquals("ONLINE", fallbackAi.aiStatus());

        clock.addAndGet(Duration.ofMinutes(2).toNanos());
        assertEquals("Tiếp tục dùng model dự phòng", fallbackAi.chat(new ChatRequest("Gợi ý thêm"), "guest_session"));

        clock.addAndGet(Duration.ofMinutes(14).toNanos());
        assertEquals("Quay lại model chính sau cooldown", fallbackAi.chat(new ChatRequest("Gợi ý tiếp"), "guest_session"));

        ArgumentCaptor<OpenAiChatOptions.Builder> optionsCaptor = ArgumentCaptor.forClass(OpenAiChatOptions.Builder.class);
        verify(prompt, times(4)).options(optionsCaptor.capture());
        assertEquals(
                List.of("gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3-flash-preview", "gemini-3.1-flash-lite"),
                optionsCaptor.getAllValues().stream().map(b -> b.build().getModel()).toList());
    }

    @Test void timeoutOrAuthErrorsDoNotReplayAcrossFallbackModels() {
        var fallbackAi = fallbackService(List.of("gemini-3-flash-preview"), System::nanoTime);
        var authFailed = upstreamStatus(401);

        when(response.content())
                .thenThrow(new com.openai.errors.OpenAIIoException("slow", new java.io.InterruptedIOException("timeout")))
                .thenThrow(authFailed);

        assertEquals("AI_TIMEOUT", assertThrows(AiChatException.class,
                () -> fallbackAi.chat(new ChatRequest("Gợi ý sách"), "guest_session")).errorCode());
        assertEquals("AI_CONFIGURATION_ERROR", assertThrows(AiChatException.class,
                () -> fallbackAi.chat(new ChatRequest("Gợi ý sách"), "guest_session")).errorCode());
        verify(response, times(2)).content();
    }

    @Test void allModelsRateLimitedSurfacesLimitErrorWithoutSavingHistory() {
        var fallbackAi = fallbackService(List.of("gemini-3-flash-preview"), System::nanoTime);
        var rateLimited = upstreamStatus(429);

        when(response.content()).thenThrow(rateLimited);

        AiChatException error = assertThrows(AiChatException.class,
                () -> fallbackAi.chat(new ChatRequest("Gợi ý sách"), customer.getEmail()));
        assertEquals("AI_RATE_LIMITED", error.errorCode());
        assertEquals("LIMITED", fallbackAi.aiStatus());
        verify(response, times(2)).content();
        verify(history, never()).saveTurn(any(), anyString(), anyString());
    }
}
