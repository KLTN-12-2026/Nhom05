package com.example.demochatbot.config;

import org.springframework.ai.chat.client.ChatClientBuilderCustomizer;
import org.springframework.ai.model.openai.autoconfigure.OpenAiChatProperties;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AiChatConfig {
    @Bean
    OpenAiChatOptions halmChatOptions(OpenAiChatProperties properties) {
        // Spring AI 2.0.1 toOptions() does not copy connection retry/timeout into request options.
        // Apply both explicitly, preserving the configured Gemini model and other chat options.
        return properties.toOptions().mutate()
                .timeout(properties.getTimeout())
                .maxRetries(properties.getMaxRetries())
                .build();
    }

    @Bean
    ChatClientBuilderCustomizer boundedAiRequests(OpenAiChatOptions options) {
        return builder -> builder.defaultOptions(options.mutate());
    }
}
