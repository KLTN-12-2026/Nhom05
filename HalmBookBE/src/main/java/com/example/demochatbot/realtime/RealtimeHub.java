package com.example.demochatbot.realtime;

import com.example.demochatbot.config.JwtTokenProvider;
import com.example.demochatbot.service.auth.TokenBlacklistService;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.EnumSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

@Component
public class RealtimeHub {
    // These names are the entire wire payload. Never serialize an entity, token or recipient.
    enum Topic {
        BANNERS, SETTINGS, CATALOG, POLICY, PACKAGES, OFFERS, PROMOTIONS, MISSIONS,
        ACCOUNT, PROFILE, WALLET, ACCESS, VOUCHERS, NOTIFICATIONS, SUPPORT,
        FINANCE, RENTALS, ANALYTICS, CUSTOMERS
    }

    record Viewer(Integer accountId, String customerId, boolean admin) {}
    private final Set<Connection> clients = ConcurrentHashMap.newKeySet();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("halm-sse").factory());
    private final JwtTokenProvider jwt;
    private final TokenBlacklistService blacklist;

    public RealtimeHub(JwtTokenProvider jwt, TokenBlacklistService blacklist) {
        this.jwt = jwt;
        this.blacklist = blacklist;
    }

    @PostConstruct
    void start() {
        timer.scheduleWithFixedDelay(this::flush, 100, 100, TimeUnit.MILLISECONDS);
    }

    @PreDestroy
    void stop() {
        timer.shutdownNow();
        clients.forEach(Connection::close);
    }

    SseEmitter connect(Viewer viewer, String token) throws IOException {
        SseEmitter emitter = new SseEmitter(TimeUnit.MINUTES.toMillis(30));
        Connection client = new Connection(viewer, token, emitter);
        emitter.onTimeout(client::close);
        emitter.onCompletion(() -> clients.remove(client));
        emitter.onError(error -> clients.remove(client));
        clients.add(client);
        try {
            emitter.send(SseEmitter.event().data("ready"));
            client.ready = true;
            return emitter;
        } catch (IOException | RuntimeException e) {
            clients.remove(client);
            throw e;
        }
    }

    void everyone(Topic... topics) { publish(viewer -> true, topics); }
    void admins(Topic... topics) { publish(Viewer::admin, topics); }
    void customer(String id, Topic... topics) {
        if (id != null && !id.isBlank()) publish(viewer -> id.equals(viewer.customerId()), topics);
    }
    void account(int id) { publish(viewer -> Integer.valueOf(id).equals(viewer.accountId()), Topic.ACCOUNT); }

    private void publish(Predicate<Viewer> audience, Topic... topics) {
        for (Connection client : clients) {
            if (audience.test(client.viewer)) client.enqueue(topics);
        }
    }

    void flush() {
        long now = System.nanoTime();
        clients.forEach(client -> client.flush(now));
    }

    // One bounded set per connection. Slow clients cannot block transaction threads or other viewers.
    private final class Connection {
        final Viewer viewer;
        final String token;
        final SseEmitter emitter;
        final EnumSet<Topic> pending = EnumSet.noneOf(Topic.class);
        volatile boolean ready;
        boolean writing;
        long lastWrite = System.nanoTime();

        Connection(Viewer viewer, String token, SseEmitter emitter) {
            this.viewer = viewer;
            this.token = token;
            this.emitter = emitter;
        }

        synchronized void enqueue(Topic[] topics) {
            for (Topic topic : topics) pending.add(topic);
        }

        synchronized void flush(long now) {
            if (!ready || writing || (pending.isEmpty() && now - lastWrite < TimeUnit.SECONDS.toNanos(15))) return;
            var batch = pending.clone();
            pending.clear();
            writing = true;
            lastWrite = now;
            Thread.startVirtualThread(() -> {
                try {
                    if (token != null && (blacklist.isBlacklisted(token) || !jwt.validateToken(token))) {
                        close();
                        return;
                    }
                    if (batch.isEmpty()) {
                        emitter.send(SseEmitter.event().comment("heartbeat"));
                    } else {
                        emitter.send(SseEmitter.event().data(String.join(",", batch.stream().map(Topic::name).toList())));
                        // Re-authenticate after a lock or role change, even if the client ignores the event.
                        if (batch.contains(Topic.ACCOUNT)) close();
                    }
                } catch (IOException | RuntimeException ignored) {
                    close();
                } finally {
                    synchronized (this) { writing = false; }
                }
            });
        }

        void close() {
            if (clients.remove(this)) emitter.complete();
        }
    }
}
