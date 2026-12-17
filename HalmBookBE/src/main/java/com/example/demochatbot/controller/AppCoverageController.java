package com.example.demochatbot.controller;

import com.example.demochatbot.dto.*;
import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.customer.CustomerService;
import com.example.demochatbot.service.evaluate.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/app/books/{bookId}")
@RequiredArgsConstructor
public class AppCoverageController {
    private final CustomerService sessions;
    private final CustomerRepository customers;
    private final BookRepository books;
    private final AppCoverageService coverage;
    private final EvaluateService reviews;
    @org.springframework.beans.factory.annotation.Autowired
    private ReadingProgressService readingProgress;

    private Customer customer() {
        Customer user = customers.findCustomerById(sessions.getCurrentAccountId());
        if (user == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cần tài khoản độc giả.");
        return user;
    }
    private Book book(String id) {
        return books.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy sách."));
    }
    @PostMapping("/coverage")
    public AppCoverageService.Status sync(@PathVariable String bookId, @RequestBody AppCoverageService.Batch batch) {
        Customer user = customer();
        Book original = book(bookId);
        var saved = coverage.sync(user, original, batch);
        var shared = readingProgress.status(user, original);
        return new AppCoverageService.Status(shared.contentVersion(), saved.offsetVersion(), saved.total(),
            saved.confirmed(), shared.readingPercentage(), shared.canEvaluate(), saved.acknowledged());
    }
    @GetMapping("/coverage")
    public ResponseEntity<AppCoverageService.Status> eligibility(@PathVariable String bookId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(readingProgress.status(customer(), book(bookId)));
    }
    @PostMapping("/evaluates")
    @ResponseStatus(HttpStatus.CREATED)
    public EvaluateDto review(@PathVariable String bookId, @RequestBody EvaluateCreateRequest request) {
        return reviews.createAppEvaluate(request, customer(), book(bookId));
    }
}
