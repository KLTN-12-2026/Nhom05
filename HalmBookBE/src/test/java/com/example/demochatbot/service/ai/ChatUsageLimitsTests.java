package com.example.demochatbot.service.ai;

import com.example.demochatbot.config.GlobalExceptionHandler;
import com.example.demochatbot.controller.ChatController;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ChatUsageLimitsTests {
    @Test void longMessagesDoNotConsumeQuotaAndUnicodeIsCountedByCodePoint() {
        var limits = new ChatUsageLimits(2, 1, 2);
        var error = assertThrows(AiChatException.class, () -> limits.check("🥔🥔🥔", null, "a"));
        assertEquals("AI_MESSAGE_TOO_LONG", error.errorCode());
        limits.check("🥔🥔", null, "a");
        assertThrows(AiChatException.class, () -> limits.check("a", null, "a"));
        limits.check("a", null, "b");
    }

    @Test void slidingWindowExpiresIndividualRequestsAndKeepsReaderLimitsIndependent() {
        var clock = new AtomicLong();
        var limits = new ChatUsageLimits(100, 1, 2, clock::get);
        limits.check("a", null, "ip");
        limits.check("a", "account", "ip");
        clock.set(Duration.ofSeconds(9).toNanos());
        limits.check("b", "account", "ip");
        var blocked = assertThrows(AiChatException.class, () -> limits.check("c", "account", "different"));
        assertEquals(51, blocked.retryAfterSeconds());
        limits.check("a", "other", "ip");
        clock.set(Duration.ofMinutes(1).toNanos());
        limits.check("a", null, "ip");
        limits.check("a", "account", "ip");
        assertEquals(9, assertThrows(AiChatException.class,
                () -> limits.check("a", "account", "ip")).retryAfterSeconds());
    }

    @Test void parallelRequestsDoNotExceedTheLimit() {
        var limits = new ChatUsageLimits(10, 5, 15, () -> 0);
        long success = IntStream.range(0, 100).parallel().filter(i -> {
            try { limits.check("a", null, "guest"); return true; }
            catch (AiChatException ex) { assertEquals(429, ex.status().value()); return false; }
        }).count();
        assertEquals(5L, success);
    }

    @Test void rejectsBeforeCallingAiEvenIfGuestRotatesConversationOrSuppliesForwardedAddress() throws Exception {
        var service = mock(ChatService.class);
        when(service.chat(any(), anyString())).thenReturn("ok");
        var mvc = MockMvcBuilders.standaloneSetup(new ChatController(service, 4, 1, 2))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(post("/api/chat").contentType("application/json").content("{\"message\":\"12345\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("AI_MESSAGE_TOO_LONG"));
        verifyNoInteractions(service);
        mvc.perform(post("/api/chat").contentType("application/json")
                .content("{\"message\":\"Hi\",\"conversationId\":\"one\"}")).andExpect(status().isOk());
        mvc.perform(post("/api/chat").contentType("application/json").header("X-Forwarded-For", "192.0.2.9")
                .content("{\"message\":\"Hi\",\"conversationId\":\"two\"}"))
                .andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.error").value("AI_RATE_LIMITED")).andExpect(jsonPath("$.reply").isNotEmpty());
        mvc.perform(post("/api/chat").with(req -> {req.setRemoteAddr("192.0.2.2"); return req;})
                .contentType("application/json").content("{\"message\":\"Hi\"}")).andExpect(status().isOk());
        var reader = new UsernamePasswordAuthenticationToken("reader", null, List.of());
        for (int i = 0; i < 3; i++) {
            mvc.perform(post("/api/chat").principal(reader).contentType("application/json")
                    .content("{\"message\":\"Hi\"}")).andExpect(i == 2 ? status().isTooManyRequests() : status().isOk());
        }
        verify(service, times(2)).chat(any(), eq("guest_session"));
        verify(service, times(2)).chat(any(), eq("reader"));
        verify(service, times(4)).aiStatus();
        verifyNoMoreInteractions(service);
    }
}
