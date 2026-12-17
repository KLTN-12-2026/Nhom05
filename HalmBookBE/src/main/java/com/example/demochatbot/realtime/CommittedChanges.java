package com.example.demochatbot.realtime;

import com.example.demochatbot.model.*;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.spi.*;
import org.hibernate.persister.entity.EntityPersister;
import org.hibernate.proxy.HibernateProxy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.Set;

import static com.example.demochatbot.realtime.RealtimeHub.Topic.*;

/**
 * Follow committed entity changes, including the RabbitMQ consumer and repository-level transactions.
 * Hibernate invokes the failure callbacks on rollback. Bulk SQL bypasses entity callbacks.
 */
@Component
public class CommittedChanges implements SmartInitializingSingleton, PostCommitInsertEventListener,
        PostCommitUpdateEventListener, PostCommitDeleteEventListener {
    private static final Logger log = LoggerFactory.getLogger(CommittedChanges.class);
    private static final Set<Class<?>> TRACKED = Set.of(Banner.class, SiteSetting.class, Book.class,
            Category.class, Evaluate.class, MembershipTier.class, CommercePolicy.class, PotatoPackage.class,
            Promotion.class, BookOffer.class, Mission.class, Customer.class, Account.class, Orders.class,
            PotatoTransaction.class, Access_Record.class, BookGift.class, CustomerVoucher.class,
            Notification.class, SupportTicket.class, UserMissionClaim.class, MissionActivity.class);
    private final EntityManagerFactory factory;
    private final RealtimeHub hub;

    public CommittedChanges(EntityManagerFactory factory, RealtimeHub hub) {
        this.factory = factory;
        this.hub = hub;
    }

    @Override public void afterSingletonsInstantiated() {
        var registry = factory.unwrap(SessionFactoryImplementor.class).getEventListenerRegistry();
        registry.appendListeners(EventType.POST_COMMIT_INSERT, this);
        registry.appendListeners(EventType.POST_COMMIT_UPDATE, this);
        registry.appendListeners(EventType.POST_COMMIT_DELETE, this);
    }

    @TransactionalEventListener
    public void profileEdited(ProfileEdited event) {
        hub.customer(event.customerId(), PROFILE);
        hub.admins(CUSTOMERS);
    }

    @Override public boolean requiresPostCommitHandling(EntityPersister persister) {
        return TRACKED.contains(persister.getMappedClass());
    }

    @Override public void onPostInsert(PostInsertEvent event) { route(event.getEntity(), null); }
    @Override public void onPostDelete(PostDeleteEvent event) { route(event.getEntity(), null); }
    @Override public void onPostUpdate(PostUpdateEvent event) { route(event.getEntity(), event); }
    @Override public void onPostInsertCommitFailed(PostInsertEvent event) {}
    @Override public void onPostUpdateCommitFailed(PostUpdateEvent event) {}
    @Override public void onPostDeleteCommitFailed(PostDeleteEvent event) {}

    private static boolean changed(PostUpdateEvent event, String... fields) {
        if (event == null || event.getDirtyProperties() == null) return true;
        String[] names = event.getPersister().getPropertyNames();
        for (int index : event.getDirtyProperties()) {
            for (String field : fields) if (field.equals(names[index])) return true;
        }
        return false;
    }

    private static String id(Customer customer) {
        if (customer == null) return null;
        var lazy = HibernateProxy.extractLazyInitializer(customer);
        return lazy == null ? customer.getCustomer_id() : (String) lazy.getInternalIdentifier();
    }

    void route(Object entity, PostUpdateEvent update) {
        try {
            switch (entity) {
                case Banner b -> {
                    if ("WEB".equals(b.getPlatform())) hub.everyone(BANNERS);
                }
                case SiteSetting s -> hub.everyone(SETTINGS);
                case Book b -> hub.everyone(CATALOG);
                case Category c -> hub.everyone(CATALOG);
                case Evaluate e -> hub.everyone(CATALOG);
                case CommercePolicy p -> hub.everyone(POLICY);
                case MembershipTier t -> hub.everyone(POLICY);
                case PotatoPackage p -> hub.everyone(PACKAGES);
                case Promotion p -> hub.everyone(PROMOTIONS);
                case BookOffer o -> hub.everyone(OFFERS);
                case Mission m -> hub.everyone(MISSIONS);
                case Account a -> {
                    if (changed(update, "status", "role")) {
                        hub.account(a.getAccount_id());
                        hub.admins(CUSTOMERS);
                    }
                }
                case Customer c -> {
                    hub.customer(id(c), PROFILE);
                    hub.admins(CUSTOMERS, ANALYTICS);
                }
                case Orders o -> {
                    hub.customer(id(o.getCustomer()), WALLET);
                    hub.admins(FINANCE, ANALYTICS);
                }
                case PotatoTransaction t -> {
                    hub.customer(id(t.getCustomer()), WALLET, PROFILE);
                    hub.admins(FINANCE, ANALYTICS);
                }
                case Access_Record a -> {
                    // Saving a page must never restart the reader.
                    if (changed(update, "status", "end_date", "start_date", "renewCount")) {
                        hub.customer(id(a.getCustomer()), ACCESS);
                        hub.admins(RENTALS, ANALYTICS);
                    }
                }
                case BookGift g -> {
                    hub.customer(id(g.getSender()), WALLET);
                    hub.customer(id(g.getReceiver()), ACCESS);
                }
                case CustomerVoucher v -> hub.customer(id(v.getCustomer()), VOUCHERS);
                case Notification n -> hub.customer(n.getCustomerId(), NOTIFICATIONS);
                case SupportTicket t -> {
                    hub.admins(SUPPORT);
                    hub.customer(id(t.getCustomer()), SUPPORT);
                }
                case UserMissionClaim c -> {
                    hub.customer(c.getCustomerId(), MISSIONS);
                    hub.admins(MISSIONS);
                }
                case MissionActivity a -> hub.customer(a.getCustomerId(), MISSIONS);
                default -> { }
            }
        } catch (RuntimeException ex) {
            log.warn("Could not enqueue realtime change for {}", entity.getClass().getSimpleName(), ex);
        }
    }
}
