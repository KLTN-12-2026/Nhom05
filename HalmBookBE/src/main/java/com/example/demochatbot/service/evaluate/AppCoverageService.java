package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Customer;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
@RequiredArgsConstructor
public class AppCoverageService {
    private final JdbcTemplate jdbc;
    private final CoverageCatalog catalog;
    public record Batch(String contentVersion, int offsetVersion, List<List<Object>> spans) {}
    public record Status(String contentVersion, int offsetVersion, Integer total, int confirmed,
                         Double readingPercentage, boolean canEvaluate, List<List<Object>> acknowledged) {}
    private static final String KEY = " WHERE customer_id=? AND book_id=? AND content_version=? AND offset_version=1";

    private BitSet read(Customer customer, Book book, CoverageCatalog.Basis basis, boolean lock) {
        return jdbc.query("SELECT covered_bits FROM app_reading_coverage" + KEY + (lock ? " FOR UPDATE" : ""),
            rs -> rs.next() ? BitSet.valueOf(rs.getBytes(1)) : new BitSet(),
            customer.getCustomer_id(), book.getBook_id(), basis.version());
    }
    static Status status(CoverageCatalog.Basis basis, BitSet bits, List<List<Object>> ack) {
        int count = bits.cardinality();
        return new Status(basis.version(), 1, basis.total(), count, 100.0 * count / basis.total(),
            2L * count >= basis.total(), ack);
    }
    @Transactional(readOnly = true)
    public Status eligibility(Customer customer, Book book) {
        var basis = catalog.forBook(book);
        if (basis == null) return new Status(null, 1, null, 0, null, false, List.of());
        return status(basis, read(customer, book, basis, false), List.of());
    }

    static BitSet validate(Batch batch, CoverageCatalog.Basis basis) {
        if (batch == null || basis == null || batch.offsetVersion() != 1 || !basis.version().equals(batch.contentVersion()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Phiên bản nội dung chưa được hỗ trợ.");
        if (batch.spans() == null || batch.spans().isEmpty() || batch.spans().size() > 128)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Số lượng khoảng không hợp lệ.");
        BitSet additions = new BitSet();
        for (var pair : batch.spans()) {
            if (pair == null || pair.size() != 2 || !(pair.get(0) instanceof Integer start)
                    || !(pair.get(1) instanceof Integer end) || start < 0 || start >= end || end > basis.total())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Phạm vi ký tự không hợp lệ.");
            additions.set(start, end);
        }
        return additions;
    }

    @Transactional
    public Status sync(Customer customer, Book book, Batch batch) {
        var basis = catalog.forBook(book);
        var additions = validate(batch, basis);
        String user = customer.getCustomer_id(), id = book.getBook_id();
        // Khóa bản ghi quyền mới nhất như thứ tự mà trình đọc dùng để xét quyền.
        Boolean active = jdbc.query("""
            SELECT status='ACTIVE' AND (end_date IS NULL OR end_date > CURRENT_TIMESTAMP)
            FROM access_record WHERE customer_id=? AND book_id=?
            ORDER BY access_record_id DESC LIMIT 1 FOR UPDATE
            """, rs -> rs.next() && rs.getBoolean(1), user, id);
        if (!Boolean.TRUE.equals(active)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Quyền đọc không còn hiệu lực.");
        jdbc.update("""
            INSERT INTO app_reading_coverage(customer_id,book_id,content_version,offset_version,total_chars,covered_bits)
            VALUES (?,?,?,1,?,?) ON DUPLICATE KEY UPDATE total_chars=total_chars
            """, user, id, basis.version(), basis.total(), new byte[0]);
        var confirmed = read(customer, book, basis, true);
        confirmed.or(additions);
        jdbc.update("UPDATE app_reading_coverage SET covered_bits=?" + KEY, confirmed.toByteArray(), user, id, basis.version());
        return status(basis, confirmed, batch.spans());
    }
}
