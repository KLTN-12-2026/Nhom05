package com.example.demochatbot.service.ai;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/** Rolling one-minute limits per BE process. Only accepted request times and caller keys are retained. */
public final class ChatUsageLimits {
    private static final long WINDOW = Duration.ofMinutes(1).toNanos();
    private static final int MAX_CALLERS = 10_000;
    private final int maxChars;
    private final int guestPerMinute;
    private final int accountPerMinute;
    private final LongSupplier ticker;
    private final Map<String, ArrayDeque<Long>> requests = new HashMap<>();
    private long lastCleanup;

    public ChatUsageLimits(int maxChars, int guestPerMinute, int accountPerMinute) {
        this(maxChars, guestPerMinute, accountPerMinute, System::nanoTime);
    }

    ChatUsageLimits(int maxChars, int guestPerMinute, int accountPerMinute, LongSupplier ticker) {
        if (maxChars < 1 || maxChars > 16_000 || guestPerMinute < 1 || accountPerMinute < 1) {
            throw new IllegalArgumentException("Invalid chat limits. Use 1–16000 characters and positive request limits.");
        }
        this.maxChars = maxChars;
        this.guestPerMinute = guestPerMinute;
        this.accountPerMinute = accountPerMinute;
        this.ticker = ticker;
        this.lastCleanup = ticker.getAsLong();
    }

    public void check(String message, String account, String remoteAddress) {
        if (message.codePointCount(0, message.length()) > maxChars) {
            throw AiChatException.messageTooLong(maxChars);
        }
        if (account == null) {
            acquire("guest:" + remoteAddress, guestPerMinute);
        } else {
            acquire("account:" + account, accountPerMinute);
        }
    }

    private synchronized void acquire(String key, int limit) {
        long now = ticker.getAsLong();
        if (now - lastCleanup >= WINDOW) {
            requests.values().removeIf(times -> now - times.getLast() >= WINDOW);
            lastCleanup = now;
        }
        ArrayDeque<Long> times = requests.get(key);
        if (times == null) {
            if (requests.size() >= MAX_CALLERS) throw AiChatException.localRateLimit(60);
            times = new ArrayDeque<>();
            requests.put(key, times);
        }
        while (!times.isEmpty() && now - times.getFirst() >= WINDOW) times.removeFirst();
        if (times.size() >= limit) {
            long remaining = WINDOW - (now - times.getFirst());
            throw AiChatException.localRateLimit((int) Math.ceilDiv(remaining, 1_000_000_000L));
        }
        times.addLast(now);
    }
}
