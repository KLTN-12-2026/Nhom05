package com.example.demochatbot.service.evaluate;

import com.example.demochatbot.dto.EvaluateCreateRequest;
import com.example.demochatbot.dto.EvaluateDto;
import com.example.demochatbot.model.Book;
import com.example.demochatbot.model.Customer;

import java.util.List;

/**
 * Service xử lý nghiệp vụ lưu và truy vấn đánh giá sách
 */
public interface EvaluateService {

    record EvaluateEligibility(
            boolean authenticated,
            String bookId,
            String bookTitle,
            boolean hasReadRecord,
            int currentPage,
            int totalPages,
            double readingPercentage,
            double requiredPercentage,
            boolean canEvaluate
    ) {}

    /**
     * Kiểm tra tiến độ đọc thực tế và điều kiện đánh giá sách (>= 50%) của độc giả
     */
    EvaluateEligibility checkEvaluateEligibility(String bookId, Integer accountId);

    /**
     * Lấy danh sách đánh giá của một cuốn sách
     */
    List<EvaluateDto> getEvaluatesByBookId(String bookId);

    /**
     * Đăng đánh giá mới hoặc phản hồi đánh giá
     * @param request Nội dung và số sao
     * @param accountId ID tài khoản người dùng đăng nhập (nếu có)
     */
    EvaluateDto createEvaluate(EvaluateCreateRequest request, Integer accountId);

    EvaluateDto createAppEvaluate(EvaluateCreateRequest request, Customer customer, Book book);

    /**
     * Tăng lượt thích cho 1 đánh giá
     */
    int likeEvaluate(int evaluateId);
}
