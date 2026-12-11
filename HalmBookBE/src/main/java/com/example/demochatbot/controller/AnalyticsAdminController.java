package com.example.demochatbot.controller;

import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.mission.MissionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/** Reports only persisted data. Unavailable measurements stay explicitly unavailable. */
@RestController
@RequestMapping("/api/admin/analytics")
@CrossOrigin(origins = "*", maxAge = 3600)
@Transactional(readOnly = true)
public class AnalyticsAdminController {
    @Autowired private OrdersRepository ordersRepository;
    @Autowired private AccessRecordRepository accessRecordRepository;
    @Autowired private BookRepository bookRepository;
    @Autowired private CustomerRepository customerRepository;
    private static final String SOON = "Coming soon";
    private record Window(LocalDate from, LocalDate to) {}
    private record Data(List<Orders> orders, List<Orders> requests, List<Book> books, List<Customer> customers, List<Access_Record> access) {}
    private Window window(String period) {
        LocalDate today = LocalDate.now(MissionService.ZONE);
        LocalDate from = switch (period) {
            case "1d" -> today;
            case "7d" -> today.minusDays(6);
            case "month" -> today.withDayOfMonth(1);
            case "quarter" -> today.withMonth(((today.getMonthValue() - 1) / 3) * 3 + 1).withDayOfMonth(1);
            case "year" -> today.withDayOfYear(1);
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Kỳ báo cáo không hợp lệ.");
        };
        return new Window(from, today);
    }
    private Data data() {
        List<Orders> requests = ordersRepository.findAll().stream().filter(o ->
            "VND".equalsIgnoreCase(o.getPaymentCurrency()) && o.getOrderType() != null && o.getOrderType().startsWith("TOPUP")
            && Double.isFinite(o.getTotal_amount()) && o.getTotal_amount() >= 0).toList();
        List<Orders> paid = requests.stream().filter(o -> Set.of("APPROVED", "PAID", "SUCCESS")
            .contains(Objects.toString(o.getPayment_status(), "").toUpperCase(Locale.ROOT))).toList();
        return new Data(paid, requests, bookRepository.findAll(), customerRepository.findAll(), accessRecordRepository.findAll());
    }
    private boolean in(Orders order, Window range) {
        if (order.getOrder_date() == null) return false;
        LocalDate date = order.getOrder_date().toLocalDate();
        return !date.isBefore(range.from()) && !date.isAfter(range.to());
    }
    private double revenue(List<Orders> orders, Window range) {
        return orders.stream().filter(o -> in(o, range)).mapToDouble(Orders::getTotal_amount).sum();
    }
    private String money(double value) { return String.format(Locale.forLanguageTag("vi-VN"), "%,.0f đ", value); }
    private long reads(Book book) { return Math.max(0, book.getReadCount() == null ? 0 : book.getReadCount()); }
    private Map<String, Object> availability() {
        return Map.of("costs", false, "netProfit", false, "retention", false, "readingTime", false, "qualityAlerts", false,
            "onlineOfflineSplit", false, "dailyLogins", false);
    }
    private Map<String, Object> revenueChart(Data data, Window range, boolean dashboard) {
        List<String> labels = new ArrayList<>(); List<Double> revenue = new ArrayList<>();
        for (LocalDate date = range.from(); !date.isAfter(range.to()); date = date.plusDays(1)) {
            labels.add(date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy")));
            revenue.add(revenue(data.orders(), new Window(date, date)) / 1000000.0);
        }
        Map<String, Object> chart = new LinkedHashMap<>(); chart.put("labels", labels);
        chart.put(dashboard ? "revenue" : "revenueData", revenue);
        chart.put(dashboard ? "cost" : "costData", List.of());
        return chart;
    }
    private Map<String, Object> packages(Data data, Window range) {
        List<String> labels = new ArrayList<>(); List<Long> starter = new ArrayList<>(), middle = new ArrayList<>(), large = new ArrayList<>();
        for (LocalDate date = range.from(); !date.isAfter(range.to()); date = date.plusDays(1)) {
            LocalDate day = date;
            var orders = data.orders().stream().filter(o -> in(o, new Window(day, day))).toList();
            labels.add(date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy")));
            starter.add(orders.stream().filter(o -> o.getTotal_amount() <= 50000).count());
            middle.add(orders.stream().filter(o -> o.getTotal_amount() > 50000 && o.getTotal_amount() <= 200000).count());
            large.add(orders.stream().filter(o -> o.getTotal_amount() > 200000).count());
        }
        return Map.of("labels", labels, "starterData", starter, "vipData", middle, "richData", large);
    }
    private List<Map<String, Object>> topBooks(Data data, int limit) {
        List<Map<String, Object>> result = new ArrayList<>();
        Map<String, Long> rentals = data.access().stream().filter(a -> a.getBook() != null).collect(Collectors.groupingBy(a -> a.getBook().getBook_id(), Collectors.counting()));
        for (Book book : data.books().stream().sorted(Comparator.comparingLong(this::reads).reversed().thenComparing(Book::getBook_id)).limit(limit).toList()) {
            Map<String, Object> row = new LinkedHashMap<>(); row.put("rank", result.size() + 1); row.put("bookId", book.getBook_id());
            row.put("title", Objects.toString(book.getBookName(), "")); row.put("author", Objects.toString(book.getAuthor(), ""));
            row.put("category", book.getCategory() == null ? "Chưa phân loại" : book.getCategory().getCategory_name());
            row.put("coverUrl", Objects.toString(book.getImg_url(), "/logo.png")); row.put("reads", reads(book));
            row.put("rentals", rentals.getOrDefault(book.getBook_id(), 0L)); result.add(row);
        }
        return result;
    }
    @GetMapping("/overview")
    public ResponseEntity<?> getAnalyticsOverview(@RequestParam(value = "period", defaultValue = "month") String period) {
        Data data = data(); Window range = window(period);
        long days = java.time.temporal.ChronoUnit.DAYS.between(range.from(), range.to()) + 1;
        double current = revenue(data.orders(), range), previous = revenue(data.orders(), new Window(range.from().minusDays(days), range.from().minusDays(1)));
        Map<String, Object> cards = new LinkedHashMap<>();
        cards.put("revenueGrowth", previous > 0 ? String.format(Locale.ROOT, "%+.1f%%", (current - previous) / previous * 100) : "—");
        cards.put("revenueGrowthNote", previous > 0 ? "So với kỳ trước cùng số ngày" : "Chưa có doanh thu kỳ trước để so sánh");
        cards.put("avgReadingTime", SOON); cards.put("avgReadingTimeNote", "Chưa có phép đo thời gian đọc đầy đủ");
        cards.put("retentionRate", SOON); cards.put("retentionRateNote", "Chưa có phép đo giữ chân độc giả đầy đủ");
        long balance = data.customers().stream().mapToLong(c -> Math.max(0, c.getPotatoBalance() == null ? 0 : c.getPotatoBalance())).sum();
        cards.put("circulatingPotatoes", balance); cards.put("circulatingPotatoesFormatted", balance + " 🥔"); cards.put("circulatingPotatoesNote", "Tổng số dư ví hiện tại từ cơ sở dữ liệu");
        return ResponseEntity.ok(Map.of("period", period, "summaryCards", cards, "charts", Map.of("revenueChart", revenueChart(data, range, false), "packageChart", packages(data, range)),
            "topBooks", topBooks(data, 12), "lowRatedBooks", List.of(), "availability", availability()));
    }
    @GetMapping("/dashboard")
    public ResponseEntity<?> getDashboardOverview(@RequestParam(value = "period", defaultValue = "1d") String period) {
        Data data = data(); Window range = window(period); LocalDate today = range.to();
        double total = data.orders().stream().mapToDouble(Orders::getTotal_amount).sum();
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalRevenue", total); stats.put("totalRevenueFormatted", money(total)); stats.put("allTimeRevenueFormatted", money(total));
        stats.put("thisYearRevenueFormatted", money(revenue(data.orders(), new Window(today.withDayOfYear(1), today))));
        stats.put("thisMonthRevenueFormatted", money(revenue(data.orders(), new Window(today.withDayOfMonth(1), today))));
        long readCount = data.books().stream().mapToLong(this::reads).sum(); stats.put("totalReads", readCount); stats.put("totalReadsFormatted", readCount + " lượt");
        stats.put("onlineReads", null); stats.put("offlineDownloads", null); stats.put("dailyAvgReads", null); stats.put("dailyLogins", null);
        stats.put("totalUsers", data.customers().size()); stats.put("totalUsersFormatted", data.customers().size() + " người");
        stats.put("vipUsers", data.customers().stream().filter(c -> c.getMembershipTier() != null && c.getMembershipTier().getDiscountPercent() != null && c.getMembershipTier().getDiscountPercent() > 0).count());
        stats.put("totalBooks", data.books().size()); stats.put("totalBooksFormatted", data.books().size() + " cuốn");
        stats.put("publicBooks", data.books().stream().filter(b -> !Set.of("HIDDEN", "DRAFT", "DELETED").contains(Objects.toString(b.getStatus(), "").toUpperCase(Locale.ROOT))).count());
        Map<String, Long> packageCounts = data.orders().stream().filter(o -> in(o, range)).collect(Collectors.groupingBy(o -> Objects.toString(o.getTopupPackageName(), "Nạp tự chọn"), TreeMap::new, Collectors.counting()));
        Map<String, Long> categories = data.access().stream().filter(a -> a.getBook() != null).collect(Collectors.groupingBy(a -> a.getBook().getCategory() == null ? "Chưa phân loại" : Objects.toString(a.getBook().getCategory().getCategory_name(), "Chưa phân loại"), TreeMap::new, Collectors.counting()));
        long accessCount = categories.values().stream().mapToLong(Long::longValue).sum();
        Map<String, Object> charts = Map.of("revenueChart", revenueChart(data, range, true),
            "packageChart", Map.of("labels", packageCounts.keySet(), "packageCounts", packageCounts.values()),
            "categoryChart", Map.of("labels", categories.keySet(), "catPercentages", categories.values().stream().map(n -> accessCount == 0 ? 0.0 : n * 100.0 / accessCount).toList()));
        List<Map<String, Object>> transactions = new ArrayList<>();
        for (Orders order : data.requests().stream().sorted(Comparator.comparing(Orders::getOrder_date, Comparator.nullsLast(Comparator.reverseOrder()))).limit(5).toList()) {
            String status = Objects.toString(order.getPayment_status(), "PENDING").toUpperCase(Locale.ROOT);
            String displayStatus = Set.of("APPROVED", "PAID", "SUCCESS").contains(status) ? "approved"
                : Set.of("REJECTED", "FAILED", "CANCELLED", "EXPIRED").contains(status) ? "rejected" : "pending";
            transactions.add(Map.of("id", "ORD-" + order.getOrders_id(), "userName", order.getCustomer() == null ? "" : Objects.toString(order.getCustomer().getCustomerName(), ""),
                "amount", order.getTotal_amount(), "status", displayStatus, "date", order.getOrder_date() == null ? "" : order.getOrder_date().format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"))));
        }
        Map<String, Long> owned = data.access().stream().filter(a -> a.getCustomer() != null && a.getBook() != null).collect(Collectors.groupingBy(a -> a.getCustomer().getCustomer_id(), Collectors.mapping(a -> a.getBook().getBook_id(), Collectors.collectingAndThen(Collectors.toSet(), set -> (long) set.size()))));
        List<Map<String, Object>> readers = new ArrayList<>();
        for (Customer customer : data.customers().stream().sorted(Comparator.<Customer>comparingLong(c -> owned.getOrDefault(c.getCustomer_id(), 0L)).reversed()).limit(3).toList()) {
            readers.add(Map.of("rank", readers.size() + 1, "name", Objects.toString(customer.getCustomerName(), ""), "booksReadCount", owned.getOrDefault(customer.getCustomer_id(), 0L),
                "tier", customer.getMembershipTier() == null ? "" : Objects.toString(customer.getMembershipTier().getTierName(), "")));
        }
        return ResponseEntity.ok(Map.of("period", period, "stats", stats, "charts", charts, "recentTransactions", transactions, "topReaders", readers,
            "topBooks", topBooks(data, 3), "lowestRatedBooks", List.of(), "availability", availability()));
    }
}
