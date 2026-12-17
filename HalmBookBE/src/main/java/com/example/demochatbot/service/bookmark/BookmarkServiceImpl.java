package com.example.demochatbot.service.bookmark;

import com.example.demochatbot.dto.ReadingNoteBookmarkDto;
import com.example.demochatbot.dto.ReadingNoteBookmarkRequest;
import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Customer;
import com.example.demochatbot.model.ReadingNoteBookmark;
import com.example.demochatbot.repository.BookRepository;
import com.example.demochatbot.repository.AccessRecordRepository;
import com.example.demochatbot.service.book.BookService;
import com.example.demochatbot.service.evaluate.BookContentStore;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import com.example.demochatbot.repository.CustomerRepository;
import com.example.demochatbot.repository.ReadingNoteBookmarkRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

@Service
public class BookmarkServiceImpl implements BookmarkService {

    @Autowired
    private ReadingNoteBookmarkRepository bookmarkRepository;

    @Autowired
    private CustomerRepository customerRepository;

    @Autowired
    private BookRepository bookRepository;

    @Autowired
    private AccessRecordRepository accessRecordRepository;
    @Autowired
    private BookContentStore contentStore;
    @Autowired
    private BookService bookService;

    private record Access(boolean full, boolean expired, Long expiresInMs) {}

    private Access access(Customer customer, String bookId) {
        var record = accessRecordRepository.findByCustomerIdAndBookId(customer.getCustomer_id(), bookId).orElse(null);
        if (record == null) return new Access(false, false, null);
        LocalDateTime end = record.getEnd_date();
        LocalDateTime now = LocalDateTime.now();
        boolean expired = "EXPIRED".equalsIgnoreCase(record.getStatus()) || (end != null && !end.isAfter(now));
        boolean full = !expired && "ACTIVE".equalsIgnoreCase(record.getStatus());
        return new Access(full, expired, full && end != null ? Duration.between(now, end).toMillis() : null);
    }

    @Override
    @Transactional(readOnly = true)
    public Notebook readNotebook(int accountId, String bookId, boolean preview) {
        Customer customer = customerRepository.findCustomerById(accountId);
        if (customer == null || bookId == null || bookId.isBlank()) {
            return new Notebook(List.of(), 0, false, false, null);
        }
        var rows = bookmarkRepository.findByCustomerAndBook(customer.getCustomer_id(), bookId);
        Access access = access(customer, bookId);
        boolean limited = preview || !access.full();
        NotePreview excerpt = limited && !rows.isEmpty()
                ? NotePreview.of(rows.get(0).getBook(), contentStore, bookService) : null;
        List<ReadingNoteBookmarkDto> visible = new ArrayList<>();
        for (ReadingNoteBookmark row : rows) {
            int page = row.getPageNumber();
            if (excerpt != null) {
                page = excerpt.page(page, row.getHighlightText());
                if (page == 0) continue;
            }
            var dto = ReadingNoteBookmarkDto.fromEntity(row);
            dto.setPageNumber(page);
            visible.add(dto);
        }
        return new Notebook(visible, rows.size() - visible.size(), access.full(), access.expired(), access.expiresInMs());
    }

    private void requireWritable(Customer customer, Book book, int page, String quote) {
        if (page < 1) throw new IllegalArgumentException("Số trang không hợp lệ.");
        if (access(customer, book.getBook_id()).full()) return;
        if (page > BookContentStore.TRIAL_PAGE_LIMIT || NotePreview.of(book, contentStore, bookService).page(page, quote) == 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Ghi chú nằm ngoài phần đọc thử. Vui lòng thuê hoặc gia hạn sách.");
        }
    }

    @Override
    @Transactional
    public ReadingNoteBookmarkDto createBookmark(int accountId, ReadingNoteBookmarkRequest request) {
        Customer customer = customerRepository.findCustomerById(accountId);
        if (customer == null) {
            throw new RuntimeException("Vui lòng đăng nhập để lưu ghi chú sách!");
        }

        if (request == null || request.getBookId() == null || request.getBookId().isBlank()) {
            throw new IllegalArgumentException("Mã sách không hợp lệ!");
        }

        Book book = bookRepository.findById(request.getBookId())
                .orElseThrow(() -> new RuntimeException("Không tìm thấy cuốn sách với mã: " + request.getBookId()));

        String highlight = request.getSelectedText() != null ? request.getSelectedText() : request.getHighlightText();
        if ((highlight == null || highlight.trim().isEmpty()) && (request.getPersonalNote() == null || request.getPersonalNote().trim().isEmpty())) {
            throw new IllegalArgumentException("Nội dung trích dẫn hoặc ghi chú không được để trống!");
        }

        requireWritable(customer, book, request.getPageNumber(), highlight);
        ReadingNoteBookmark bookmark = new ReadingNoteBookmark();
        bookmark.setCustomer(customer);
        bookmark.setBook(book);
        bookmark.setPageNumber(Math.max(1, request.getPageNumber()));
        bookmark.setHighlightText(highlight != null ? highlight.trim() : "");
        bookmark.setPersonalNote(request.getPersonalNote() != null ? request.getPersonalNote().trim() : "");
        bookmark.setCreatedAt(LocalDateTime.now());

        ReadingNoteBookmark saved = bookmarkRepository.save(bookmark);
        return ReadingNoteBookmarkDto.fromEntity(saved);
    }

    @Override
    @Transactional
    public boolean deleteBookmark(int accountId, int noteId) {
        Customer customer = customerRepository.findCustomerById(accountId);
        if (customer == null) {
            throw new RuntimeException("Vui lòng đăng nhập!");
        }

        return bookmarkRepository.findById(noteId).map(b -> {
            if (b.getCustomer() != null && b.getCustomer().getCustomer_id().equals(customer.getCustomer_id())) {
                requireWritable(customer, b.getBook(), b.getPageNumber(), b.getHighlightText());
                bookmarkRepository.delete(b);
                return true;
            }
            return false;
        }).orElse(false);
    }
}
