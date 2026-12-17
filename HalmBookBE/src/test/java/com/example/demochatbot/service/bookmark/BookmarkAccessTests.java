package com.example.demochatbot.service.bookmark;

import com.example.demochatbot.dto.ReadingNoteBookmarkRequest;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.book.BookService;
import com.example.demochatbot.service.evaluate.BookContentStore;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BookmarkAccessTests {
    final BookmarkServiceImpl service = new BookmarkServiceImpl();
    final ReadingNoteBookmarkRepository rows = mock(ReadingNoteBookmarkRepository.class);
    final AccessRecordRepository rights = mock(AccessRecordRepository.class);
    final CustomerRepository customers = mock(CustomerRepository.class);
    final BookRepository catalog = mock(BookRepository.class);
    final BookContentStore store = mock(BookContentStore.class);
    final BookService books = mock(BookService.class);
    final Book book = new Book();
    final Customer customer = new Customer();
    final Access_Record rental = new Access_Record();

    @BeforeEach void setup() throws Exception {
        ReflectionTestUtils.setField(service, "bookmarkRepository", rows);
        ReflectionTestUtils.setField(service, "customerRepository", customers);
        ReflectionTestUtils.setField(service, "bookRepository", catalog);
        ReflectionTestUtils.setField(service, "accessRecordRepository", rights);
        ReflectionTestUtils.setField(service, "contentStore", store);
        ReflectionTestUtils.setField(service, "bookService", books);
        customer.setCustomer_id("A");
        book.setBook_id("B1");
        when(customers.findCustomerById(11)).thenReturn(customer);
        when(catalog.findById("B1")).thenReturn(Optional.of(book));
        when(rows.save(any())).thenAnswer(call -> call.getArgument(0));
        try (var pdf = new PDDocument(); var bytes = new ByteArrayOutputStream()) {
            for (int i = 0; i < 6; i++) pdf.addPage(new PDPage());
            pdf.save(bytes);
            when(store.previewSource(book, books)).thenReturn(bytes.toByteArray());
        }
    }

    ReadingNoteBookmark row(int page, String quote) {
        var row = new ReadingNoteBookmark();
        row.setNoteId(page);
        row.setPageNumber(page);
        row.setBook(book);
        row.setCustomer(customer);
        row.setHighlightText(quote);
        return row;
    }

    ReadingNoteBookmarkRequest request(int page, String quote) {
        return new ReadingNoteBookmarkRequest("B1", page, quote, null, "My note");
    }

    @Test void expiryLocksWithoutErasingAndRenewalRestoresTheSameRows() {
        var late = row(25, "hidden");
        when(rows.findByCustomerAndBook("A", "B1")).thenReturn(List.of(row(3, "visible"), late));
        when(rows.findById(25)).thenReturn(Optional.of(late));
        when(rights.findByCustomerIdAndBookId("A", "B1")).thenReturn(Optional.of(rental));
        rental.setStatus("ACTIVE");
        rental.setEnd_date(LocalDateTime.now().minusSeconds(1));
        var limited = service.readNotebook(11, "B1", false);
        assertTrue(limited.expired());
        assertEquals(1, limited.preservedCount());
        assertEquals(3, limited.notes().getFirst().getPageNumber());
        assertFalse(limited.toString().contains("hidden"));
        assertThrows(ResponseStatusException.class, () -> service.deleteBookmark(11, 25));
        assertThrows(ResponseStatusException.class, () -> service.createBookmark(11, request(4, "locked")));
        verify(rows, never()).delete(any(ReadingNoteBookmark.class));
        verify(rows, never()).save(any());
        assertEquals(3, service.createBookmark(11, request(3, "allowed")).getPageNumber());
        rental.setEnd_date(LocalDateTime.now().plusDays(1));
        var renewed = service.readNotebook(11, "B1", false);
        assertTrue(renewed.fullAccess());
        assertTrue(renewed.expiresInMs() > 0);
        assertEquals(0, renewed.preservedCount());
        assertEquals("hidden", renewed.notes().getLast().getSelectedText());
        assertEquals(1, service.readNotebook(11, "B1", true).notes().size());
        assertEquals(25, service.createBookmark(11, request(25, "renewed")).getPageNumber());
        assertTrue(service.deleteBookmark(11, 25));
    }

    @Test void permanentRevokedUnrentedAndDifferentReader() {
        when(rows.findByCustomerAndBook("A", "B1")).thenReturn(List.of(row(4, "hidden")));
        assertTrue(service.readNotebook(11, "B1", false).notes().isEmpty());
        rental.setStatus("REVOKED");
        when(rights.findByCustomerIdAndBookId("A", "B1")).thenReturn(Optional.of(rental));
        assertFalse(service.readNotebook(11, "B1", false).fullAccess());
        rental.setStatus("ACTIVE");
        assertTrue(service.readNotebook(11, "B1", false).fullAccess());
        Customer other = new Customer();
        other.setCustomer_id("B");
        when(customers.findCustomerById(22)).thenReturn(other);
        when(rows.findById(4)).thenReturn(Optional.of(row(4, "hidden")));
        assertFalse(service.deleteBookmark(22, 4));
        assertEquals(0, service.readNotebook(22, "B1", false).preservedCount());
        verify(rows).findByCustomerAndBook("B", "B1");
    }

    @Test void epubNeedsTheRealPassageEvenInChapterOne() throws Exception {
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            write(zip, "META-INF/container.xml", "<container><rootfile full-path='book.opf'/></container>");
            write(zip, "book.opf", "<package><manifest><item id='a' href='a.xhtml'/></manifest><spine><itemref idref='a'/></spine></package>");
            write(zip, "a.xhtml", "<html><body><p>" + "A".repeat(1024) + " Mở đầu trang hai " + "B".repeat(4000) + " HIDDEN</p></body></html>");
        }
        when(store.previewSource(book, books)).thenReturn(bytes.toByteArray());
        var original = row(1, "Mở đầu trang hai");
        when(rows.findByCustomerAndBook("A", "B1")).thenReturn(List.of(original, row(1, "HIDDEN")));
        var visible = service.readNotebook(11, "B1", false);
        assertEquals(1, visible.preservedCount());
        assertEquals(2, visible.notes().getFirst().getPageNumber());
        assertEquals(1, original.getPageNumber());
        assertThrows(ResponseStatusException.class, () -> service.createBookmark(11, request(1, "HIDDEN")));
    }

    void write(ZipOutputStream zip, String name, String text) throws Exception {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(text.replace("'", "\"").getBytes(UTF_8));
        zip.closeEntry();
    }
}
