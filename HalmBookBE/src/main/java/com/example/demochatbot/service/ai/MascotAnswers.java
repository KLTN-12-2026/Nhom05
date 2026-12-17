package com.example.demochatbot.service.ai;

import com.example.demochatbot.model.*;
import com.example.demochatbot.repository.*;
import com.example.demochatbot.service.mission.MissionService;
import com.example.demochatbot.service.tier.TierService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.example.demochatbot.service.ai.MascotCatalogCache.Topic.*;

@Service
@RequiredArgsConstructor
public class MascotAnswers {
    private final MascotCatalogCache cache;
    private final PotatoPackageRepository packages;
    private final TierService tiers;
    private final BookRepository books;
    private final MissionRepository missions;
    private final AccessRecordRepository access;

    private static final String SIGN_IN = "Bạn đăng nhập để Khoai Nhỏ xem thông tin riêng của bạn nhé! 🥔";
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SEPARATORS = Pattern.compile("[\\s\\p{Punct}…“”‘’]+");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("HH:mm dd/MM/yyyy");
    private static final Locale VI = Locale.forLanguageTag("vi-VN");
    private static final Pattern INTRODUCTION = Pattern.compile(
            "(?:(?:xin chao|chao|hello|hi) )?(?:(?:m|may|ban|cau|khoai(?: nho)?|halm ai)(?: oi)? )?"
            + "(?:(?:hay |tu )?gioi thieu (?:ve )?(?:ban than|minh|ban|khoai nho)(?: cua ban)?"
            + "|la ai|ten (?:la )?gi|(?:co the )?(?:lam|giup (?:minh|toi)) (?:duoc )?(?:nhung )?gi)"
            + "(?: di| nhe| nha| nao| duoc khong)?");
    private static final String INTRO = "Chào bạn! Mình là Khoai Nhỏ 🥔, trợ lý đọc sách của HALM BOOK. "
            + "Mình có thể tìm sách theo tên, tác giả hoặc thể loại, hướng dẫn nạp Khoai và tra quyền lợi thành viên. "
            + "Bạn thử hỏi “Tìm sách của tác giả Paulo Coelho” nhé!";

    static String normalize(String text) {
        String lower = Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        String folded = MARKS.matcher(lower).replaceAll("").replace('đ', 'd');
        return SEPARATORS.matcher(folded).replaceAll(" ").strip();
    }

    // Only complete, unambiguous questions qualify. Compound questions go to the model.
    Optional<String> direct(String question, Customer customer) {
        String normalized = normalize(question);
        if (INTRODUCTION.matcher(normalized).matches()) return Optional.of(INTRO);
        String reply = switch (normalized) {
            case "chao", "xin chao", "hello", "hi", "chao khoai", "chao khoai nho", "xin chao khoai nho",
                    "khoai nho oi", "chao ban", "xin chao ban", "hello khoai nho", "hi khoai nho" ->
                    "Chào bạn đọc! Khoai Nhỏ đây 🥔 Bạn muốn tìm sách hay cần mình giúp gì hôm nay?";
            case "huong dan su dung", "cach su dung", "cach dung halm book", "huong dan su dung halm book",
                    "cach su dung halm book", "gioi thieu ve nen tang halm book", "gioi thieu halm book",
                    "huong dan su dung mascot", "huong dan su dung chatbot", "cach tim sach" ->
                    "Bạn có thể tìm sách trên HALM BOOK bằng tên sách, tác giả hoặc thể loại. "
                    + "Mở chi tiết sách để đọc thử hoặc chọn thời hạn thuê. Sau khi đăng nhập, "
                    + "bạn có thể xem sách đã thuê trong Tủ sách và nạp Khoai tại Cá nhân → Ví Khoai Tây. "
                    + "Bạn cũng có thể hỏi mình “Sách phổ biến” hoặc “Cách nạp Khoai”.";
            case "toi co bao nhieu khoai", "toi con bao nhieu khoai", "toi con may khoai",
                 "so du vi", "so du khoai", "vi cua toi con bao nhieu khoai", "toi con bao nhieu khoai trong vi",
                 "toi hien co bao nhieu khoai trong vi", "so du khoai hien tai cua toi",
                 "so du khoai cua toi", "so du vi cua toi", "kiem tra so du khoai", "toi co bao nhieu khoai trong vi" ->
                    customer == null ? SIGN_IN : "Ví của bạn hiện có " +
                            String.format(VI, "%,d", Objects.requireNonNullElse(customer.getPotatoBalance(), 0)) + " Khoai 🥔";
            case "toi dang o hang thanh vien nao", "toi dang o hang nao", "toi dang hang gi",
                 "hang thanh vien cua toi", "toi dang o hang gi" ->
                    customer == null ? SIGN_IN : "Hạng thành viên hiện tại của bạn là " +
                            (customer.getMembershipTier() == null ? "Thợ Cày" : customer.getMembershipTier().getTierName()) + " 🏆";
            case "chuoi streak cua toi hien duoc bao nhieu ngay", "chuoi diem danh cua toi",
                 "toi da diem danh bao nhieu ngay lien tiep" ->
                    customer == null ? SIGN_IN : "Chuỗi điểm danh hiện tại của bạn là " + streak(customer) + " ngày 🔥";
            case "cac goi nap khoai", "cac goi nap khoai hien co", "cac goi nap khoai hien co uu dai gi",
                 "cac goi nap khoai tay", "uu dai nap khoai", "khuyen mai nap khoai", "goi nap khoai",
                 "co nhung goi nap khoai nao", "bang gia nap khoai", "cac goi nap khoai hien tai" -> packages();
            case "cach nap khoai", "nap khoai nhu the nao", "huong dan nap khoai", "huong dan nap khoai qua vietqr",
                 "nap khoai", "nap khoai o dau", "cach nap khoai tay", "huong dan nap khoai tay", "nap khoai the nao",
                 "cach nap khoai bang momo", "cach nap khoai qua momo", "huong dan nap khoai bang momo",
                 "cach nap khoai qua vietqr", "neu thieu khoai thi nap them the nao", "lam sao de nap khoai",
                 "co the nap khoai bang momo khong", "nap khoai qua momo", "nap khoai bang momo",
                 "nap khoai qua momo duoc khong", "nap khoai bang momo duoc khong", "huong dan nap khoai qua momo" -> guide();
            case "cac hang thanh vien", "cac hang thanh vien co quyen loi gi", "quyen loi cac hang thanh vien",
                 "quyen loi cua cac hang thanh vien", "cac hang thanh vien cua halm book" -> tiers();
            case "hom nay co nhung nhiem vu nhan khoai nao", "hom nay co nhung nhiem vu gi",
                 "hom nay co nhiem vu gi", "nhiem vu hom nay" -> dailyMissions();
            case "sach nao cua toi sap het han", "sach nao sap het han", "sach sap het han cua toi" ->
                    customer == null ? SIGN_IN : rentals(customer, true);
            case "kiem tra thoi han sach toi dang thue", "thoi han cac sach toi dang thue" ->
                    customer == null ? SIGN_IN : rentals(customer, false);
            case "sach pho bien", "sach nao dang duoc doc nhieu nhat", "sach pho bien hien nay",
                 "sach doc nhieu nhat", "sach duoc doc nhieu nhat", "top sach pho bien",
                 "top 5 sach duoc doc nhieu nhat", "sach nao dang thinh hanh" -> popular();
            default -> null;
        };
        if (reply != null) return Optional.of(reply);
        return MascotBookLookup.search(books, question, false);
    }

    Optional<String> catalogFallback(String question) {
        return MascotBookLookup.search(books, question, true);
    }

    static int streak(Customer customer) {
        LocalDate last = customer.getLastStreakDate();
        LocalDate today = LocalDate.now(MissionService.ZONE);
        return today.equals(last) || today.minusDays(1).equals(last)
                ? Objects.requireNonNullElse(customer.getStreakDays(), 0) : 0;
    }

    private static final String TOPUP_GUIDE = """
                🥔 Cách nạp Khoai qua VietQR
                1. Mở Cá nhân → Ví Khoai Tây và chọn gói nạp.
                2. Quét VietQR hoặc nhập thông tin chuyển khoản trên ứng dụng ngân hàng. Kiểm tra đúng tài khoản, số tiền và nội dung hiển thị rồi chuyển tiền.
                3. Sau khi chuyển thành công, bấm “Tôi Đã Chuyển Khoản” để gửi yêu cầu.
                4. Admin đối soát và duyệt xong thì Khoai mới được cộng vào ví. Bạn có thể theo dõi trong lịch sử giao dịch.

                MoMo và các ví điện tử hiện chưa hỗ trợ nạp trực tiếp.""";

    String guide() {
        return cache.get(GUIDE, () -> TOPUP_GUIDE);
    }

    // Keep the complete answer in the reader's transcript. Avoid replaying a long payment guide
    // from both the package list and the instructions every time the reader asks a new question.
    static String forContext(String reply) {
        if (!reply.endsWith(TOPUP_GUIDE)) return reply;
        return reply.substring(0, reply.length() - TOPUP_GUIDE.length())
                + "Đã hướng dẫn VietQR, bấm Tôi Đã Chuyển Khoản sau khi chuyển, chờ Admin duyệt.";
    }

    String packages() {
        String list = cache.get(PACKAGES, () -> packages.findByIsActiveTrueOrderByPriceVndAsc().stream()
                .map(p -> {
                    int bonus = Objects.requireNonNullElse(p.getBonusPotato(), 0);
                    return String.format(VI, "- %s%s: %,.0fđ → %,d Khoai%s", p.getPackageName(),
                            p.getBadgeTag() == null || p.getBadgeTag().isBlank() ? "" : " (" + p.getBadgeTag() + ")",
                            p.getPriceVnd(), (long) p.getPotatoAmount() + bonus,
                            bonus > 0 ? " (đã gồm " + bonus + " Khoai tặng thêm)" : "");
                }).collect(Collectors.joining("\n")));
        return list.isBlank() ? "Khoai Nhỏ chưa thấy gói nạp nào đang mở. Bạn kiểm tra lại Ví Khoai Tây sau nhé!"
                : "🥔 Các gói nạp đang mở\n" + list + "\n\n" + guide();
    }

    String tiers() {
        String list = cache.get(TIERS, () -> tiers.getAllTiers().stream().map(t ->
                "- " + t.getTierName() + " (" + t.getRequirementsText() + "): giảm " + t.getDiscountPercent()
                        + "% phí thuê. " + String.join(", ", t.getBenefits()))
                .collect(Collectors.joining("\n")));
        return list.isBlank() ? "Hiện chưa có thông tin hạng thành viên." : "🏆 Quyền lợi hạng thành viên\n" + list;
    }

    private String popular() {
        String list = cache.get(POPULAR_BOOKS, () -> books.findTopTrendingBooks(PageRequest.of(0, 5)).stream()
                .map(b -> "- " + b.getBookName() + " — " + Objects.toString(b.getAuthor(), "Đang cập nhật")
                        + " (" + Objects.requireNonNullElse(b.getReadCount(), 0) + " lượt đọc)")
                .collect(Collectors.joining("\n")));
        return list.isBlank() ? "Khoai Nhỏ chưa tìm thấy sách đang phát hành." : "📚 Sách được đọc nhiều\n" + list;
    }

    private String dailyMissions() {
        String list = missions.findAllByOrderByOrderIndexAscIdAsc().stream()
                .filter(m -> m.isActive() && "DAILY".equals(m.getPeriod()))
                .map(m -> "- " + m.getTitle() + " (" + m.getRewardPotato() + " Khoai, " + m.getRewardXp() + " XP)")
                .collect(Collectors.joining("\n"));
        return list.isBlank() ? "Hiện chưa có nhiệm vụ hằng ngày."
                : "🥔 Nhiệm vụ hôm nay\n" + list + "\n\nMở Nhiệm vụ để xem tiến độ và nhận thưởng nhé!";
    }

    private String rentals(Customer customer, boolean soon) {
        LocalDateTime now = LocalDateTime.now();
        var records = access.upcomingRentals(customer.getCustomer_id(), now,
                now.plusDays(soon ? 2 : 1000), PageRequest.of(0, 11));
        if (records.isEmpty()) return soon ? "Bạn không có sách thuê nào hết hạn trong 48 giờ tới."
                : "Bạn hiện không có sách thuê có thời hạn.";
        String list = records.stream().limit(10)
                .map(r -> "- " + r.getBook().getBookName() + " — " + DATE.format(r.getEnd_date()))
                .collect(Collectors.joining("\n"));
        return (soon ? "📚 Sách hết hạn trong 48 giờ tới\n" : "📚 Hạn trả sách đang thuê\n")
                + list + (records.size() > 10 ? "\n\nMở Tủ sách để xem các cuốn còn lại nhé!" : "");
    }
}
