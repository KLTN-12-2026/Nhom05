package com.example.demochatbot.controller;

import com.example.demochatbot.dto.ChatRequest;
import com.example.demochatbot.service.ai.ChatService;
import com.example.demochatbot.service.ai.ChatUsageLimits;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Controller xử lý hội thoại với Linh vật Khoai Nhỏ HALM (Mascot AI)
 * Hỗ trợ lưu trữ lịch sử chat vào MySQL và truy vấn dữ liệu đa bảng (Sách, Gói Khoai, Đánh giá, Hạng thành viên)
 */
@RestController
@RequestMapping("/api/chat")
@CrossOrigin(origins = "*")
public class ChatController {

    private final ChatService chatService;
    private final ChatUsageLimits limits;

    public ChatController(ChatService chatService) {
        this(chatService, 2000, 5, 15);
    }

    @Autowired
    public ChatController(ChatService chatService,
            @Value("${AI_MAX_MESSAGE_CHARS:2000}") int maxChars,
            @Value("${AI_GUEST_PER_MINUTE:5}") int guestPerMinute,
            @Value("${AI_ACCOUNT_PER_MINUTE:15}") int accountPerMinute) {
        this.chatService = chatService;
        this.limits = new ChatUsageLimits(maxChars, guestPerMinute, accountPerMinute);
    }

    /**
     * API 1: Gửi tin nhắn và nhận câu trả lời thông minh từ Khoai Nhỏ AI
     * Endpoint: POST /api/chat
     */
    @PostMapping
    public ResponseEntity<Map<String, String>> chat(
            @RequestBody ChatRequest chatRequest,
            Authentication authentication) {

        if (chatRequest == null || chatRequest.message() == null || chatRequest.message().isBlank()) {
            Map<String, String> err = new HashMap<>();
            err.put("reply", "Vui lòng nhập nội dung câu hỏi!");
            return ResponseEntity.badRequest().body(err);
        }

        String accountId = authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equals(authentication.getName()) ? authentication.getName() : null;
        // Conversation IDs are client-controlled. Rotating one must not reset a guest's quota.
        String address = RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs
                ? attrs.getRequest().getRemoteAddr() : "unknown";
        limits.check(chatRequest.message(), accountId, address);
        String aiResponse = chatService.chat(chatRequest, accountId == null ? "guest_session" : accountId);

        Map<String, String> response = new HashMap<>();
        response.put("reply", aiResponse);
        response.put("aiStatus", chatService.aiStatus());

        return ResponseEntity.ok(response);
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, String>> status() {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("aiStatus", chatService.aiStatus()));
    }

    /**
     * API 2: Lấy lịch sử hội thoại đã lưu trong Database của độc giả
     * Endpoint: GET /api/chat/history
     */
    @GetMapping("/history")
    public ResponseEntity<List<Map<String, Object>>> getChatHistory(Authentication authentication) {
        String accountId = (authentication != null && authentication.isAuthenticated() && authentication.getName() != null && !authentication.getName().equals("anonymousUser"))
                ? authentication.getName()
                : null;

        if (accountId == null) {
            return ResponseEntity.ok(List.of());
        }

        List<Map<String, Object>> history = chatService.getChatHistory(accountId);
        return ResponseEntity.ok(history);
    }

    @DeleteMapping("/history")
    public ResponseEntity<Void> clearChatHistory(Authentication authentication,
            @RequestParam(value = "conversationId", required = false) String conversationId) {
        String accountId = authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equals(authentication.getName()) ? authentication.getName() : "guest_session";
        chatService.clearChatHistory(accountId, conversationId);
        return ResponseEntity.noContent().build();
    }
}
