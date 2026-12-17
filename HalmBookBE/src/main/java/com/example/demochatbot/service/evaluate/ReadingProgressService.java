package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.model.*;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

/** Device percentages overlap, so take their maximum instead of adding them. */
@Service
@RequiredArgsConstructor
public class ReadingProgressService {
    public static final double REQUIRED_PERCENTAGE = 50.0;
    private final JdbcTemplate jdbc;
    private final BookContentStore content;
    private final AppCoverageService coverage;

    @org.springframework.beans.factory.annotation.Value("${halm.initialization.enabled:true}")
    private boolean initializationEnabled = true;

    @PostConstruct void initializeSchema() {
        if (!initializationEnabled) return;
        new ResourceDatabasePopulator(new ClassPathResource("reading-progress-schema.sql"))
            .execute(Objects.requireNonNull(jdbc.getDataSource()));
    }

    @Transactional(readOnly=true)
    public AppCoverageService.Status status(Customer customer, Book book) {
        String version=content.version(book);
        var nativeStatus=content.isEpub(book) ? coverage.eligibility(customer,book) : null;
        double webPercentage=jdbc.query("SELECT reading_percentage FROM book_reading_progress WHERE customer_id=? AND book_id=? AND content_version=?",
            rs -> rs.next() ? rs.getDouble(1) : 0.0,customer.getCustomer_id(),book.getBook_id(),version);
        double percentage=Math.max(webPercentage,nativeStatus != null && version.equals(nativeStatus.contentVersion()) && nativeStatus.readingPercentage()!=null ? nativeStatus.readingPercentage() : 0);
        return new AppCoverageService.Status(version,1,nativeStatus==null ? null : nativeStatus.total(),
            nativeStatus==null ? 0 : nativeStatus.confirmed(),percentage,percentage>=REQUIRED_PERCENTAGE,List.of());
    }

    @Transactional(readOnly=true)
    public int currentPage(Customer customer, Book book) {
        return jdbc.query("SELECT current_page FROM book_reading_progress WHERE customer_id=? AND book_id=? AND content_version=?",
            rs -> rs.next() ? rs.getInt(1) : 1,customer.getCustomer_id(),book.getBook_id(),content.version(book));
    }

    @Transactional
    public AppCoverageService.Status saveWebPages(Customer customer, Book book, String version, int page, Integer totalPages) {
        if (totalPages==null || totalPages<1 || page<1 || page>totalPages)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Số trang đọc không hợp lệ.");
        return saveWeb(customer,book,version,page,100.0*page/totalPages);
    }

    @Transactional
    public AppCoverageService.Status saveWeb(Customer customer, Book book, String version, int page, Double percentage) {
        if (version==null || !content.version(book).equals(version))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Nội dung sách đã thay đổi. Vui lòng mở lại sách.");
        if (percentage==null || !Double.isFinite(percentage) || percentage<0 || percentage>100 || page<1)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Tiến độ đọc không hợp lệ.");
        jdbc.update("""
            INSERT INTO book_reading_progress(customer_id,book_id,content_version,reading_percentage,current_page)
            VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE
            reading_percentage=GREATEST(reading_percentage,?),current_page=?,updated_at=CURRENT_TIMESTAMP
            """,customer.getCustomer_id(),book.getBook_id(),version,percentage,page,percentage,page);
        return status(customer,book);
    }

    public void requireReview(Customer customer,Book book) {
        if (!status(customer,book).canEvaluate())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Chưa đủ tiến độ đọc 50% để đánh giá.");
    }
}
