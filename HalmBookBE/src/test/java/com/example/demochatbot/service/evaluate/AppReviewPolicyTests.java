package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.dto.*;
import com.example.demochatbot.controller.AppCoverageController;
import com.example.demochatbot.service.customer.CustomerService;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AppReviewPolicyTests {
    private final CoverageCatalog.Basis basis = new CoverageCatalog.Basis("v1", 10000);
    @Test void versionsBoundsAndExactThreshold() {
        for (List<Object> pair : List.<List<Object>>of(List.of(-1,2), List.of(0,10001), List.of(1,1),
                List.of("0",1), List.of(0,1.5), List.of(1))) {
            assertThrows(ResponseStatusException.class, () -> AppCoverageService.validate(
                new AppCoverageService.Batch("v1",1,List.of(pair)), basis));
        }
        assertThrows(ResponseStatusException.class, () -> AppCoverageService.validate(
            new AppCoverageService.Batch("v2",1,List.of(List.of(0,1))),basis));
        assertThrows(ResponseStatusException.class, () -> AppCoverageService.validate(
            new AppCoverageService.Batch("v1",2,List.of(List.of(0,1))),basis));
        var bits = AppCoverageService.validate(new AppCoverageService.Batch("v1",1,List.of(List.of(5001,10000))),basis);
        assertEquals(49.99, AppCoverageService.status(basis,bits,List.of()).readingPercentage(),0.00001);
        assertFalse(AppCoverageService.status(basis,bits,List.of()).canEvaluate());
        bits.set(10);
        assertTrue(AppCoverageService.status(basis,bits,List.of()).canEvaluate());
    }
    @Test void appAndWebRecheckTheSameUnroundedVersionedProgress() {
        var service = new EvaluateServiceImpl();
        var accounts = mock(CustomerRepository.class);
        var books = mock(BookRepository.class);
        var records = mock(AccessRecordRepository.class);
        var reviews = mock(EvaluateRepository.class);
        var coverage = mock(ReadingProgressService.class);
        ReflectionTestUtils.setField(service,"customerRepository",accounts);
        ReflectionTestUtils.setField(service,"bookRepository",books);
        ReflectionTestUtils.setField(service,"accessRecordRepository",records);
        ReflectionTestUtils.setField(service,"evaluateRepository",reviews);
        ReflectionTestUtils.setField(service,"readingProgress",coverage);
        Book book = new Book(); book.setBook_id("B"); book.setTotalPages(2);
        Customer user = new Customer(); user.setCustomer_id("C");
        var req = new EvaluateCreateRequest("B",4,"Bài đánh giá",null);
        when(books.findById("B")).thenReturn(Optional.of(book));
        when(accounts.findCustomerById(1)).thenReturn(user);
        when(records.findByCustomerIdAndBookId("C","B")).thenReturn(Optional.of(new Access_Record()));
        when(reviews.save(any(Evaluate.class))).thenAnswer(call -> call.getArgument(0));
        var bits = new BitSet(); bits.set(0,4999);
        when(coverage.status(user,book)).thenReturn(AppCoverageService.status(basis,bits,List.of()));
        doCallRealMethod().when(coverage).requireReview(user,book);
        assertFalse(service.checkEvaluateEligibility("B",1).canEvaluate());
        assertThrows(ResponseStatusException.class, () -> service.createEvaluate(req,1));
        assertThrows(ResponseStatusException.class, () -> service.createAppEvaluate(req,user,book));
        bits.set(4999);
        when(coverage.status(user,book)).thenReturn(AppCoverageService.status(basis,bits,List.of()));
        assertTrue(service.checkEvaluateEligibility("B",1).canEvaluate());
        assertEquals(4,service.createEvaluate(req,1).getStar());
        assertEquals(4,service.createAppEvaluate(req,user,book).getStar());
        assertEquals(10,user.getPotatoBalance());
    }

    @Test void packagedBookMustStillPointToVerifiedEpub() throws Exception {
        var catalog = new CoverageCatalog(); var book = new Book(); book.setBook_id("PS005");
        book.setPdf_url("/api/books/PS005/content"); assertNotNull(catalog.forBook(book));
        book.setPdf_url("/uploads/replacement.pdf"); assertNull(catalog.forBook(book));
    }

    @Test void httpBatchUsesCustomerFromSessionAndBookFromPath() throws Exception {
        var sessions = mock(CustomerService.class);
        var accounts = mock(CustomerRepository.class);
        var books = mock(BookRepository.class);
        var coverage = mock(AppCoverageService.class);
        var reviews = mock(EvaluateService.class);
        var user = new Customer(); user.setCustomer_id("C");
        var book = new Book(); book.setBook_id("B");
        when(sessions.getCurrentAccountId()).thenReturn(1);
        when(accounts.findCustomerById(1)).thenReturn(user);
        when(books.findById("B")).thenReturn(Optional.of(book));
        var initial = AppCoverageService.status(basis,new BitSet(),List.of());
        when(coverage.eligibility(user,book)).thenReturn(initial);
        when(coverage.sync(eq(user),eq(book),any())).thenAnswer(call -> {
            AppCoverageService.Batch batch = call.getArgument(2);
            return AppCoverageService.status(basis, AppCoverageService.validate(batch,basis),batch.spans());
        });
        var shared = mock(ReadingProgressService.class);
        when(shared.status(user,book)).thenReturn(AppCoverageService.status(basis,AppCoverageService.validate(
            new AppCoverageService.Batch("v1",1,List.of(List.of(0,5000))),basis),List.of()));
        var controller = new AppCoverageController(sessions,accounts,books,coverage,reviews);
        ReflectionTestUtils.setField(controller,"readingProgress",shared);
        var api = MockMvcBuilders.standaloneSetup(controller).build();
        String url = "/api/app/books/B/coverage";
        api.perform(get(url))
            .andExpect(jsonPath("$.canEvaluate").value(true));
        api.perform(post(url)
            .contentType("application/json").content("""
            {"contentVersion":"v1","offsetVersion":1,"spans":[[0,5000]]}
            """))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.confirmed").value(5000))
            .andExpect(jsonPath("$.acknowledged[0][1]").value(5000));
    }
}
