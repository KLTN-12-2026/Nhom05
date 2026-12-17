package com.example.demochatbot.service.bookmark;

import com.example.demochatbot.dto.ReadingNoteBookmarkDto;
import com.example.demochatbot.dto.ReadingNoteBookmarkRequest;

import java.util.List;

public interface BookmarkService {
    record Notebook(List<ReadingNoteBookmarkDto> notes, int preservedCount, boolean fullAccess,
                    boolean expired, Long expiresInMs) {}

    Notebook readNotebook(int accountId, String bookId, boolean preview);
    ReadingNoteBookmarkDto createBookmark(int accountId, ReadingNoteBookmarkRequest request);
    boolean deleteBookmark(int accountId, int noteId);
}
