package com.example.demochatbot.service.book;

import com.example.demochatbot.dto.BookBasicDto;
import com.example.demochatbot.model.Book;
import com.example.demochatbot.repository.BookRepository;
import com.example.demochatbot.repository.EvaluateRepository;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuthorBooksTests {
    @Mock BookRepository books;
    @Mock EvaluateRepository reviews;
    @InjectMocks BookServiceImpl service;

    private Book book(String id, String author) {
        Book item = new Book();
        item.setBook_id(id);
        item.setAuthor(author);
        item.setStatus("PUBLISHED");
        return item;
    }

    @Test
    void excludesUnknownAuthorsAndHiddenSourceBooks() {
        for (String name : new String[]{null, " ", " NHIỀU TÁC GIẢ ", "Nhieu tac gia"}) {
            when(books.findById("A")).thenReturn(Optional.of(book("A", name)));
            assertTrue(service.findAuthorBooks("A", Pageable.unpaged()).isEmpty());
        }
        Book draft = book("A", "An");
        draft.setStatus("DRAFT");
        when(books.findById("A")).thenReturn(Optional.of(draft));
        assertTrue(service.findAuthorBooks("A", Pageable.unpaged()).isEmpty());
        verify(books, never()).findByAuthorExcluding(anyString(), anyString(), any());
        verifyNoInteractions(reviews);
    }

    @Test
    void emptyShelfStaysEmptyWithoutRatingLookup() {
        when(books.findById("A")).thenReturn(Optional.of(book("A", " An ")));
        var page = PageRequest.of(0, 8);
        assertTrue(service.findAuthorBooks("A", page).isEmpty());
        verify(books).findByAuthorExcluding("An", "A", page);
        verifyNoInteractions(reviews);
    }

    @Test
    void fullListKeepsOrderAndJoinsRatingsByBookIdInOneQuery() {
        when(books.findById("A")).thenReturn(Optional.of(book("A", " An ")));
        when(books.findByAuthorExcluding("An", "A", Pageable.unpaged()))
                .thenReturn(List.of(book("B", "An"), book("C", "An")));
        var rating = mock(EvaluateRepository.BookRating.class);
        when(rating.getBookId()).thenReturn("C");
        when(rating.getRating()).thenReturn(4.25);
        when(reviews.findBookRatings(List.of("B", "C"))).thenReturn(List.of(rating));

        var result = service.findAuthorBooks("A", Pageable.unpaged());
        assertEquals(List.of("B", "C"), result.stream().map(BookBasicDto::getBook_id).toList());
        assertNull(result.getFirst().getRating());
        assertEquals(4.25, result.getLast().getRating());
        verify(reviews).findBookRatings(List.of("B", "C"));
        verifyNoMoreInteractions(reviews);
    }
}
