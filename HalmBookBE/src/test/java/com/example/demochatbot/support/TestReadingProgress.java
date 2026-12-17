package com.example.demochatbot.support;

import com.example.demochatbot.service.evaluate.*;
import org.springframework.test.util.ReflectionTestUtils;
import java.util.List;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

public final class TestReadingProgress {
    private TestReadingProgress() {}
    public static void inject(Object controller) {
        var progress=mock(ReadingProgressService.class);
        var zero=new AppCoverageService.Status("test-version",1,null,0,0.0,false,List.of());
        when(progress.status(any(),any())).thenReturn(zero);
        when(progress.currentPage(any(),any())).thenReturn(1);
        when(progress.saveWeb(any(),any(),any(),anyInt(),any())).thenReturn(zero);
        when(progress.saveWebPages(any(),any(),any(),anyInt(),any())).thenReturn(zero);
        ReflectionTestUtils.setField(controller,"readingProgress",progress);
    }
}
