package com.example.demochatbot.config;

import com.example.demochatbot.service.ai.AiChatException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.openai.OpenAiChatModel;
import org.springframework.ai.openai.OpenAiChatOptions;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

/** Exercise the actual Spring AI/OkHttp transport with a loopback-only, synthetic provider. */
class MascotTransportTests {
    @Test void slowAndOverloadedRequestsAreNotSentTwice() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var calls = new AtomicInteger();
        var path = new AtomicReference<String>();
        server.createContext("/", exchange -> {
            try (exchange) {
                exchange.getRequestBody().readAllBytes();
                path.set(exchange.getRequestURI().getPath());
                int n = calls.incrementAndGet();
                if (n == 3) {
                    try { Thread.sleep(1800); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                    return;
                }
                byte[] body = (n == 1
                        ? """
                           {"id":"test","object":"chat.completion","created":1,"model":"fixture",
                            "choices":[{"index":0,"message":{"role":"assistant","content":"OK"},"finish_reason":"stop"}]}
                           """
                        : """
                           {"error":{"message":"overload","code":503}}
                           """).getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(n == 1 ? 200 : 503, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        server.start();
        try {
            var options = OpenAiChatOptions.builder().apiKey("fixture").model("fixture")
                    .baseUrl("http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta/openai")
                    .maxRetries(0).timeout(Duration.ofSeconds(6)).build();
            var model = OpenAiChatModel.builder().options(options).build();
            var client = ChatClient.builder(model).build();
            assertEquals("OK", client.prompt().user("hello").call().content());
            assertEquals("/v1beta/openai/chat/completions", path.get());
            var busy = assertThrows(Exception.class, () -> client.prompt().user("overload").call().content());
            assertEquals("AI_UNAVAILABLE", AiChatException.from(busy).errorCode());
            assertEquals(2, calls.get());
            var timeout = assertThrows(Exception.class, () -> client.prompt().user("slow")
                    .options(options.mutate().timeout(Duration.ofMillis(600))).call().content());
            assertEquals("AI_TIMEOUT", AiChatException.from(timeout).errorCode());
            assertEquals(3, calls.get());
        } finally {
            server.stop(0);
        }
    }
}
