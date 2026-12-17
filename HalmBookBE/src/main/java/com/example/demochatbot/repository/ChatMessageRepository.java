package com.example.demochatbot.repository;

import com.example.demochatbot.model.Chat_Message;
import com.example.demochatbot.model.Chat_Session;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChatMessageRepository extends JpaRepository<Chat_Message, Integer> {

    @Query("SELECT COUNT(m) FROM Chat_Message m WHERE m.chat_session.customer.customer_id = :customerId AND UPPER(m.sender) = 'USER' AND m.sent_at >= :start AND m.sent_at < :end")
    long countUserMessages(@Param("customerId") String customerId, @Param("start") java.time.LocalDateTime start, @Param("end") java.time.LocalDateTime end);

    @Query("SELECT m FROM Chat_Message m WHERE m.chat_session = :session ORDER BY m.sent_at ASC, m.chatMessage_id ASC")
    List<Chat_Message> findBySessionOrderBySentAtAsc(@Param("session") Chat_Session session);

    @Query("SELECT m FROM Chat_Message m WHERE m.chat_session.customer.customer_id = :customerId ORDER BY m.sent_at ASC, m.chatMessage_id ASC")
    List<Chat_Message> findByCustomerIdOrderBySentAtAsc(@Param("customerId") String customerId);

    @Query("""
            SELECT m FROM Chat_Message m
            WHERE m.chat_session.customer.customer_id = :customerId
              AND UPPER(m.sender) IN ('USER', 'BOT')
            ORDER BY m.sent_at DESC, m.chatMessage_id DESC
            """)
    List<Chat_Message> findRecentForChat(@Param("customerId") String customerId,
                                          org.springframework.data.domain.Pageable page);

    @Modifying
    @Query("DELETE FROM Chat_Message m WHERE m.chat_session IN (SELECT s FROM Chat_Session s WHERE s.customer.customer_id = :customerId)")
    void deleteByCustomerId(@Param("customerId") String customerId);
}
