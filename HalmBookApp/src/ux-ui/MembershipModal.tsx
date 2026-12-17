import { getProfileTheme } from './libraryTheme';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useState, useEffect, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Alert,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

/**
 * ============================================================================
 * [GIẢI THÍCH CODE]: ĐỊNH NGHĨA DTO HẠNG THÀNH VIÊN ĐỒNG BỘ CHUẨN THIẾT KẾ
 * Quyền lợi của 4 cấp bậc khớp 100% với thiết kế ảnh người dùng cung cấp:
 * 1. Thợ Cày (Cấp I • Mầm Đọc) 🌱
 * 2. Cao Thủ Cày (Cấp II • Tri Thức) 🚜
 * 3. Lão Nông (Cấp III • Tinh Hoa) 🌾
 * 4. Đại Điền Chủ (Cấp IV • Tối Thượng) 👑
 * ============================================================================
 */
export interface TierDto {
  rankOrder?: number;
  upgradeReward?: number;
  tierId: number;
  tierName: string;
  badgeSubtitle: string;
  requirementsText: string;
  minBooksRequired: number;
  minPotatoRequired: number;
  discountPercent: number;
  badgeIcon: string;
  description: string;
  benefits: string[];
}

export interface CustomerTierSummaryDto {
  customerId: string;
  formattedMemberCode: string;
  customerName: string;
  avatarUrl: string;
  currentTier: TierDto;
  nextTier?: TierDto | null;
  isMaxTier: boolean;
  booksReadCount: number;
  booksRequiredForNext: number;
  booksRemainingForNext: number;
  progressPercentBooks: number;
  totalPoints: number;
  pointsRequiredForNext: number;
  pointsRemainingForNext: number;
  progressPercentPoints: number;
  overallProgressPercent: number;
  streakDays: number;
  hasCheckedInToday: boolean;
  discountPercent: number;
  potatoBalance: number;
  isPermanentProtected: boolean;
  allTiers: TierDto[];
}

interface MembershipModalProps {
  visible: boolean;
  onClose: () => void;
  summary: CustomerTierSummaryDto | null;
  potatoBalance?: number;
  onTopUp?: () => void;
  allTiers?: TierDto[];
  isCheckingIn?: boolean;
  onCheckinStreak?: () => void;
  lang?: 'vi' | 'en';
  isDarkMode: boolean;
}

/**
 * ============================================================================
 * [GIẢI THÍCH CODE]: 4 CẤP BẬC VỚI ĐẶC QUYỀN CHUẨN 100% NHƯ TRONG ẢNH THIẾT KẾ
 * ============================================================================
 */
export const DEFAULT_TIERS_LIST: TierDto[] = [];
const EMPTY_TIER: TierDto = { tierId: 0, tierName: 'Đang tải hạng', badgeSubtitle: '', requirementsText: '', minBooksRequired: 0, minPotatoRequired: 0, discountPercent: 0, badgeIcon: '🌱', description: '', benefits: [] };

export default function MembershipModal({
  visible,
  onClose,
  summary,
  allTiers,
  lang = 'vi',
  isDarkMode,
}: MembershipModalProps) {
  const colors = getProfileTheme(isDarkMode);
  const styles = useMemo(() => createStyles(isDarkMode), [isDarkMode]);
  // Modal hiển thị chính sách bảo lưu
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  // [GIẢI THÍCH CODE]: Trạng thái xem chi tiết đặc quyền của một mức cấp bậc
  const [selectedDetailTier, setSelectedDetailTier] = useState<TierDto | null>(null);

  const tiersToRender = [...(allTiers?.length ? allTiers : summary?.allTiers || [])].sort((a, b) => (a.rankOrder ?? a.tierId) - (b.rankOrder ?? b.tierId));
  const currentTierId = summary?.currentTier?.tierId ?? 0;
  const currentTier = tiersToRender.find(t => t.tierId === currentTierId) || summary?.currentTier || EMPTY_TIER;
  const currentRank = currentTier.rankOrder ?? currentTier.tierId;
  const nextTier = tiersToRender.find(t => (t.rankOrder ?? t.tierId) > currentRank) || null;
  const isMaxTier = summary?.isMaxTier ?? !nextTier;

  // [GIẢI THÍCH CODE]: Tự động chúc mừng CHỈ khi thăng cấp lên hạng mới
  useEffect(() => {
    const notifyTierAchievement = async () => {
      try {
        const lastCelebratedKey = '@halm_last_celebrated_tier_id';
        const savedTierIdStr = await AsyncStorage.getItem(lastCelebratedKey);
        if (savedTierIdStr !== null) {
          const savedTierId = parseInt(savedTierIdStr, 10);
          // Chỉ chúc mừng khi thăng lên hạng cao hơn
          if (currentTierId > savedTierId && currentTierId > 1) {
            Alert.alert(
              lang === 'en' ? '🎉 CONGRATULATIONS!' : '🎉 CHÚC MỪNG!',
              lang === 'en'
                ? `Congratulations! You have reached ${currentTier.tierName}!`
                : `Chúc mừng bạn đã đạt được ${currentTier.tierName}!`
            );
          }
        }
        await AsyncStorage.setItem(lastCelebratedKey, String(currentTierId));
      } catch (err) {
        // ignore storage errors
      }
    };
    if (visible && currentTierId > 0) {
      notifyTierAchievement();
    }
  }, [visible, currentTierId, currentTier.tierName, lang]);

  // [GIẢI THÍCH CODE]: Số khoai hiện có của người dùng

  // [GIẢI THÍCH CODE]: Tính toán tiến trình theo điểm XP dạng (25/500 XP) theo yêu cầu người dùng
  const currentXP = summary?.totalPoints ?? 0;
  const targetXP = summary?.pointsRequiredForNext ?? nextTier?.minPotatoRequired ?? 500;
  const xpPercent = isMaxTier
    ? 100
    : Math.min(100, Math.max(0, Math.round((currentXP / (targetXP || 1)) * 100)));

  if (!tiersToRender.length) return <Modal visible={visible} onRequestClose={onClose}><View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16, backgroundColor: isDarkMode ? colors.page : undefined }}><Text style={isDarkMode ? { color: colors.text } : undefined}>Chưa tải được hạng thành viên. Hãy đóng và mở lại để thử lại.</Text><TouchableOpacity onPress={onClose}><Text style={isDarkMode ? { color: colors.text } : undefined}>Đóng</Text></TouchableOpacity></View></Modal>;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <ExpoStatusBar style={isDarkMode ? 'light' : 'dark'} />

        {/* ================================================================ */}
        {/* HEADER SÁNG RÕ RÀNG VỚI NÚT QUAY LẠI RÕ NÉT */}
        {/* ================================================================ */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.headerBackBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
          >
            <Ionicons name="arrow-back" size={26} color={isDarkMode ? colors.text : '#1a1a1a'} />
          </TouchableOpacity>
          <View style={styles.headerTitleBox}>
            <Text style={styles.headerTitle}>{lang === 'en' ? 'Membership Tiers & Perks' : 'Hạng Thành Viên & Đặc Quyền'}</Text>
            <Text style={styles.headerSubtitle}>{lang === 'en' ? 'HALM BOOK • Reader Honor System' : 'HALM BOOK • Hệ Thống Danh Dự Độc Giả'}</Text>
          </View>
          <TouchableOpacity
            onPress={() => setShowPolicyModal(true)}
            style={styles.headerInfoBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
          >
            <Ionicons name="shield-checkmark-outline" size={22} color={isDarkMode ? colors.accent : '#27ae60'} />
          </TouchableOpacity>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          style={styles.scrollBody}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {/* ================================================================ */}
          {/* 1. THẺ HỘI VIÊN VIP (SANG TRỌNG, NỔI BẬT TRÊN NỀN SÁNG) */}
          {/* ================================================================ */}
          {summary && <>
          <View style={styles.vipCard}>
            <View style={styles.vipCardTop}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.vipCardLogo}>🥔 HALM BOOK</Text>
                <View style={styles.vipCardBadgePill}>
                  <Text style={styles.vipCardBadgeText}>READER PASS</Text>
                </View>
              </View>
              {/* Chip thẻ SIM kim loại với các đường rãnh */}
              <View style={styles.chipSimBox}>
                <View style={styles.chipGleam} />
                <View style={styles.chipDividerH} />
                <View style={styles.chipDividerVLeft} />
                <View style={styles.chipDividerVRight} />
              </View>
            </View>

            <View style={styles.vipCardMid}>
              <View style={styles.vipBadgeCircle}>
                <Text style={{ fontSize: 28 }}>{currentTier.badgeIcon || '🌱'}</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.vipTierName}>
                    {currentTier.tierName.toUpperCase()}
                  </Text>
                  <View style={styles.vipTierNumberPill}>
                    <Text style={styles.vipTierNumberText}>TIER {currentRank}</Text>
                  </View>
                </View>
                <Text style={styles.vipDiscountText}>
                  {lang === 'en' ? `${summary?.discountPercent ?? currentTier.discountPercent ?? 0}% discount on book rentals` : `Chiết khấu ${summary?.discountPercent ?? currentTier.discountPercent ?? 0}% phí thuê sách`}
                </Text>
              </View>
            </View>

            <View style={styles.vipCardBottom}>
              <View>
                <Text style={styles.vipLabel}>{lang === 'en' ? 'MEMBER' : 'Thành Viên'}</Text>
                <Text style={styles.vipName}>
                  {summary?.customerName || 'AN TRẦN'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.vipLabel}>MÃ HỘI VIÊN</Text>
                <Text style={styles.vipCode}>
                  {summary?.formattedMemberCode || `HALM-ID#C${String(summary?.customerId || '00007').padStart(5, '0')}_VN`}
                </Text>
              </View>
            </View>

            <View style={styles.vipGuaranteeFooter}>
              <Ionicons name="shield-checkmark" size={13} color={isDarkMode ? colors.accent : '#2ecc71'} />
              <Text style={styles.vipGuaranteeText}>
                Bảo lưu vĩnh viễn • Không bao giờ bị hạ cấp
              </Text>
            </View>
          </View>

          {/* ================================================================ */}
          {/* 2. HÀNH TRÌNH THĂNG HẠNG (THANH TIẾN TRÌNH THEO ĐIỂM XP) */}
          {/* ================================================================ */}
          <View style={styles.progressCard}>
            <Text style={styles.progressCardPreTitle}>HÀNH TRÌNH THĂNG HẠNG</Text>

            {/* [GIẢI THÍCH CODE]: Mục tiêu kế tiếp chiếm trọn dòng để hiển thị trọn vẹn trên 1 dòng */}
            <Text style={styles.progressCardTargetName} numberOfLines={1}>
              {isMaxTier
                ? 'Mục tiêu: Đạt Cấp Bậc Tối Thượng 👑'
                : `Mục tiêu kế tiếp: ${nextTier?.tierName || 'Cao Thủ Cày'} ${nextTier?.badgeIcon || '🚜'}`}
            </Text>

            {/* [GIẢI THÍCH CODE]: Đưa phần trăm hoàn thành thấp xuống trên thanh tiến trình */}
            <View style={styles.progressSubHeaderRow}>
              <Text style={styles.progressSubLabel}>Tiến độ thăng hạng</Text>
              <View style={styles.progressCardPercentBadge}>
                <Text style={styles.progressCardPercentText}>
                  {isMaxTier ? '100%' : `${xpPercent}% Hoàn Thành`}
                </Text>
              </View>
            </View>

            {/* Thanh tiến trình */}
            <View style={styles.progressBarTrack}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.min(100, Math.max(isMaxTier ? 100 : 5, xpPercent))}%` },
                ]}
              />
            </View>

            {/* [GIẢI THÍCH CODE]: Hiển thị tiến trình dạng (25/500 XP) chuẩn theo yêu cầu */}
            <View style={styles.progressValueRow}>
              <Text style={styles.progressValueText}>
                {isMaxTier
                  ? `Đã đạt cấp tối đa (${currentXP} XP)`
                  : `(${currentXP}/${targetXP} XP)`}
              </Text>
              {!isMaxTier && (
                <Text style={styles.progressRemainingText}>
                  Còn thiếu {Math.max(0, targetXP - currentXP)} XP
                </Text>
              )}
            </View>
          </View>
          </>}

          {/* ================================================================ */}
          {/* 3. HỆ THỐNG CẤP BẬC & LỘ TRÌNH ĐẶC QUYỀN - HIỂN THỊ HÀNG NGANG */}
          {/* ================================================================ */}
          <View style={styles.sectionTitleRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sectionTitle}>
                {lang === 'en' ? 'Membership Tiers' : 'Hệ Thống Cấp Bậc'}
              </Text>
              <View style={styles.horizontalScrollHintPill}>
                <Ionicons name="swap-horizontal" size={13} color={isDarkMode ? colors.accent : '#2563eb'} />
                <Text style={styles.horizontalScrollHintText}>
                  {lang === 'en' ? 'Swipe ➔' : 'Vuốt ngang ➔'}
                </Text>
              </View>
            </View>
            <Text style={styles.sectionSubtitle}>
              {lang === 'en'
                ? 'Explore 4 reader tiers from Thợ Cày to Đại Điền Chủ with exclusive perks'
                : 'Khám phá 4 nấc thang tri thức từ Thợ Cày đến Đại Điền Chủ với những quyền lợi độc bản'}
            </Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.horizontalTierList}
            style={styles.horizontalTierScroll}
          >
            {tiersToRender.map((tier) => {
              const isCurrent = tier.tierId === currentTier.tierId;
              const isUnlocked = (tier.rankOrder ?? tier.tierId) <= currentRank;
              const isLocked = Boolean(summary) && !isUnlocked;

              const isTier1 = (tier.rankOrder ?? tier.tierId) === 1;
              const isTier2 = (tier.rankOrder ?? tier.tierId) === 2;
              const isTier3 = (tier.rankOrder ?? tier.tierId) === 3;
              const isTier4 = (tier.rankOrder ?? tier.tierId) === 4;

              return (
                <TouchableOpacity
                  key={tier.tierId}
                  activeOpacity={0.92}
                  onPress={() => setSelectedDetailTier(tier)}
                  style={[
                    styles.tierItemCard,
                    isCurrent && styles.tierItemCardCurrent,
                    isLocked && styles.tierItemCardLocked,
                  ]}
                >
                  {/* [GIẢI THÍCH CODE]: Ổ khóa ở góc trái trên cùng cho các hạng chưa mở khóa */}
                  {isLocked && (
                    <View style={styles.cardTopLeftLock}>
                      <Ionicons name="lock-closed" size={12} color={isDarkMode ? colors.secondary : '#64748b'} />
                    </View>
                  )}

                  {/* Top Tag: Hạng hiện tại / Đã mở khóa / Mở khóa để hưởng đặc quyền */}
                  <View style={styles.tierPillRow}>
                  {!summary ? (
                    <View style={styles.tagBadgeUnlocked}>
                      <Text style={styles.tagBadgeUnlockedText}>{tier.discountPercent}%</Text>
                    </View>
                  ) : isCurrent ? (
                      <View style={styles.tagBadgeEmerald}>
                        <Text style={styles.tagBadgeText}>
                          {lang === 'en' ? 'ACTIVE TIER' : 'HẠNG HIỆN TẠI'}
                        </Text>
                      </View>
                    ) : isUnlocked ? (
                      <View style={styles.tagBadgeUnlocked}>
                        <Ionicons name="checkmark-circle" size={11} color={isDarkMode ? colors.accent : '#16a34a'} style={{ marginRight: 4 }} />
                        <Text style={styles.tagBadgeUnlockedText}>
                          {lang === 'en' ? 'UNLOCKED' : 'ĐÃ MỞ KHÓA'}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.tagBadgeLocked}>
                        <Text style={styles.tagBadgeLockedText}>
                          {lang === 'en' ? 'Unlock to Enjoy Perks' : 'Mở Khóa Để Hưởng Đặc Quyền'}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Header thẻ cấp bậc */}
                  <View style={styles.tierItemTop}>
                    <View
                      style={[
                        styles.tierItemIconCircle,
                        isTier1 && { backgroundColor: isDarkMode ? colors.accentTint : '#eafaf1' },
                        isTier2 && { backgroundColor: isDarkMode ? colors.inset : '#f1f5f9' },
                        isTier3 && { backgroundColor: isDarkMode ? colors.warningTint : '#fef9e7' },
                        isTier4 && { backgroundColor: isDarkMode ? colors.warningTint : '#fff3cd' },
                      ]}
                    >
                      <Text style={{ fontSize: 26 }}>{tier.badgeIcon}</Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={[styles.tierItemName, isTier4 && { color: isDarkMode ? colors.warning : '#854d0e' }]} numberOfLines={1}>
                        {tier.tierName}
                      </Text>
                      <View
                        style={[
                          styles.tierBadgeSubtitlePill,
                          isTier1 && { backgroundColor: isDarkMode ? colors.accentTint : '#eafaf1' },
                          isTier2 && { backgroundColor: isDarkMode ? colors.inset : '#f1f5f9' },
                          isTier3 && { backgroundColor: isDarkMode ? colors.warningTint : '#fef9e7' },
                          isTier4 && { backgroundColor: isDarkMode ? colors.warningTint : '#fef08a' },
                          { alignSelf: 'flex-start', marginTop: 2 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tierBadgeSubtitleText,
                            isTier1 && { color: isDarkMode ? colors.accent : '#27ae60' },
                            isTier2 && { color: isDarkMode ? colors.secondary : '#475569' },
                            isTier3 && { color: isDarkMode ? colors.warning : '#b45309' },
                            isTier4 && { color: isDarkMode ? colors.warning : '#854d0e' },
                          ]}
                          numberOfLines={1}
                        >
                          {tier.badgeSubtitle}
                        </Text>
                      </View>
                      <Text style={styles.tierItemReq} numberOfLines={1}>
                        {tier.requirementsText}
                      </Text>
                    </View>
                  </View>

                  {/* Nút hành động của thẻ */}
                  <View style={{ marginTop: 12 }}>
                    {isCurrent ? (
                      <TouchableOpacity
                        style={styles.cardStatusBtnCurrent}
                        activeOpacity={0.8}
                        onPress={() => setSelectedDetailTier(tier)}
                      >
                        <Ionicons name="checkmark-circle" size={15} color={isDarkMode ? colors.accent : '#15803d'} />
                        <Text style={styles.cardStatusBtnCurrentText}>
                          {lang === 'en' ? 'View Details ➔' : 'Xem Chi Tiết ➔'}
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[
                          styles.cardStatusBtnAction,
                          isTier2 && styles.cardStatusBtnNext,
                          isTier3 && styles.cardStatusBtnGold,
                          isTier4 && styles.cardStatusBtnVip,
                        ]}
                        activeOpacity={0.8}
                        onPress={() => setSelectedDetailTier(tier)}
                      >
                        <Text
                          style={[
                            styles.cardStatusBtnActionText,
                            isTier2 && styles.cardStatusBtnNextText,
                            isTier3 && styles.cardStatusBtnGoldText,
                            isTier4 && styles.cardStatusBtnVipText,
                          ]}
                        >
                          {lang === 'en' ? 'View Details ➔' : 'Xem Chi Tiết ➔'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={{ height: 28 }} />
        </ScrollView>

        {/* ================================================================ */}
        {/* POPUP CHÍNH SÁCH BẢO LƯU VĨNH VIỄN */}
        {/* ================================================================ */}
        <Modal
          visible={showPolicyModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowPolicyModal(false)}
        >
          <View style={styles.popupOverlay}>
            <View style={styles.popupCard}>
              <View style={styles.popupHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="shield-checkmark" size={22} color={isDarkMode ? colors.accent : '#27ae60'} />
                  <Text style={styles.popupTitle}>Chính Sách Bảo Lưu Vĩnh Viễn</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowPolicyModal(false)}
                  style={{ padding: 4 }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={22} color="#888" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
                <Text style={styles.popupParagraph}>
                  Khác biệt với các nền tảng thông thường yêu cầu tích lũy lại sau mỗi chu kỳ 12 tháng, HALM BOOK cam kết <Text style={{ fontWeight: '800', color: isDarkMode ? colors.accent : '#27ae60' }}>BẢO LƯU TRỌN ĐỜI</Text> thứ hạng thành viên của bạn:
                </Text>
                <View style={styles.popupBullet}>
                  <Text style={styles.popupBulletDot}>✓</Text>
                  <Text style={styles.popupBulletText}>
                    Khi đạt bất kỳ thứ hạng nào (Thợ Cày, Cao Thủ Cày, Lão Nông, Đại Điền Chủ), thứ hạng của bạn được bảo lưu vĩnh viễn.
                  </Text>
                </View>
                <View style={styles.popupBullet}>
                  <Text style={styles.popupBulletDot}>✓</Text>
                  <Text style={styles.popupBulletText}>
                    Không bao giờ bị giáng cấp kể cả khi bạn tạm ngưng đọc sách trong thời gian dài.
                  </Text>
                </View>
                <View style={styles.popupBullet}>
                  <Text style={styles.popupBulletDot}>✓</Text>
                  <Text style={styles.popupBulletText}>
                    Mức chiết khấu và huy hiệu danh dự luôn được duy trì liên tục trên toàn bộ hệ thống.
                  </Text>
                </View>
              </ScrollView>

              <TouchableOpacity
                style={styles.popupCloseBtn}
                onPress={() => setShowPolicyModal(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.popupCloseBtnText}>Đã Hiểu</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* ================================================================ */}
        {/* 5. [GIẢI THÍCH CODE]: POPUP THÔNG BÁO CHI TIẾT ĐẶC QUYỀN TỪNG HẠNG */}
        {/* ================================================================ */}
        {selectedDetailTier && (() => {
          const neededPotatoes = Math.max(0, selectedDetailTier.minPotatoRequired - currentXP);
          const isSelectedCurrent = selectedDetailTier.tierId === currentTierId;

          return (
            <View style={styles.detailPopupOverlay}>
              {/* Lớp nền mờ - bấm ra ngoài để đóng khung thông báo */}
              <TouchableOpacity
                style={StyleSheet.absoluteFill}
                activeOpacity={1}
                onPress={() => setSelectedDetailTier(null)}
              />

              {/* Khung thông báo trung tâm */}
              <View style={styles.detailPopupCard}>
                {/* Header khung thông báo */}
                <View style={styles.popupHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View
                      style={[
                        styles.popupIconCircle,
                        (selectedDetailTier.rankOrder ?? selectedDetailTier.tierId) === 1 && { backgroundColor: isDarkMode ? colors.accentTint : '#dcfce7' },
                        (selectedDetailTier.rankOrder ?? selectedDetailTier.tierId) === 2 && { backgroundColor: isDarkMode ? colors.inset : '#e2e8f0' },
                        (selectedDetailTier.rankOrder ?? selectedDetailTier.tierId) === 3 && { backgroundColor: isDarkMode ? colors.warningTint : '#fef3c7' },
                        (selectedDetailTier.rankOrder ?? selectedDetailTier.tierId) === 4 && { backgroundColor: isDarkMode ? colors.warningTint : '#fef08a' },
                      ]}
                    >
                      <Text style={{ fontSize: 24 }}>{selectedDetailTier.badgeIcon}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.popupTierTitle} numberOfLines={1}>
                        {lang === 'en' ? `Perks: ${selectedDetailTier.tierName}` : `Đặc Quyền ${selectedDetailTier.tierName}`}
                      </Text>
                      <Text style={styles.popupTierSub}>{selectedDetailTier.badgeSubtitle}</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSelectedDetailTier(null)}
                    style={{ padding: 4 }}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <Ionicons name="close" size={24} color={isDarkMode ? colors.secondary : '#888888'} />
                  </TouchableOpacity>
                </View>

                {/* Nội dung cuộn bên trong khung thông báo */}
                <ScrollView
                  style={{ maxHeight: 370 }}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingVertical: 4 }}
                >
                  {/* Banner chiết khấu */}
                  <View style={styles.popupDiscountBanner}>
                    <Ionicons name="pricetag" size={14} color={isDarkMode ? colors.warning : '#b45309'} />
                    <Text style={styles.popupDiscountBannerText}>
                      {lang === 'en'
                        ? `${selectedDetailTier.discountPercent}% Discount on Book Rentals`
                        : `Chiết khấu ${selectedDetailTier.discountPercent}% phí thuê sách`}
                    </Text>
                  </View>

                  {/* Điều kiện đạt hạng */}
                  <View style={styles.popupReqBox}>
                    <View style={styles.popupReqItem}>
                      <Ionicons name="book-outline" size={15} color={isDarkMode ? colors.accent : '#059669'} />
                      <Text style={styles.popupReqText}>
                        {selectedDetailTier.minBooksRequired > 0
                          ? (lang === 'en' ? `Read ${selectedDetailTier.minBooksRequired} books` : `Đọc ${selectedDetailTier.minBooksRequired} cuốn`)
                          : (lang === 'en' ? 'New reader' : 'Mở sẵn')}
                      </Text>
                    </View>
                    <Text style={{ color: isDarkMode ? colors.secondary : '#cbd5e1' }}>•</Text>
                    <View style={styles.popupReqItem}>
                      <Text style={{ fontSize: 13 }}>🥔</Text>
                      <Text style={styles.popupReqText}>
                        {selectedDetailTier.minPotatoRequired > 0
                          ? `${selectedDetailTier.minPotatoRequired.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')} XP`
                          : '0 XP'}
                      </Text>
                    </View>
                  </View>

                  {/* Danh sách đặc quyền của mức đó - Hiển thị danh sách bình thường */}
                  <View style={{ marginTop: 12 }}>
                    <Text style={styles.popupPerksHeading}>
                      {lang === 'en'
                        ? `Exclusive Perks (${selectedDetailTier.benefits.length})`
                        : `Danh Sách Đặc Quyền (${selectedDetailTier.benefits.length})`}
                    </Text>
                    <View style={{ gap: 8, marginTop: 6 }}>
                      {selectedDetailTier.benefits.map((benefit, index) => (
                        <View key={index} style={styles.popupPerkItem}>
                          <Ionicons name="checkmark-circle" size={16} color={isDarkMode ? colors.accent : '#16a34a'} style={{ marginTop: 1 }} />
                          <Text style={styles.popupPerkText}>{benefit}</Text>
                        </View>
                      ))}
                    </View>
                  </View>

                </ScrollView>

                {/* Nút dưới cùng của khung thông báo */}
                {summary && <View style={{ marginTop: 14 }}>
                  {neededPotatoes > 0 && (selectedDetailTier.rankOrder ?? selectedDetailTier.tierId) > currentRank ? (
                    <View style={styles.popupUpgradeBtn}>
                      <Text style={styles.popupUpgradeBtnText}>{lang === 'en' ? 'Need ' : 'Cần thêm '}{neededPotatoes.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')}{lang === 'en' ? ' XP or meet the book threshold.' : ' XP hoặc đạt ngưỡng sách để thăng hạng.'}</Text>
                    </View>
                  ) : (
                    <View style={styles.popupAchievedBox}>
                      <Ionicons name="checkmark-circle" size={18} color={isDarkMode ? colors.accent : '#15803d'} />
                      <Text style={styles.popupAchievedText}>
                        {lang === 'en' ? 'You have achieved this tier' : 'Bạn đã đạt được hạng này'}
                      </Text>
                    </View>
                  )}
                </View>}
              </View>
            </View>
          );
        })()}
      </View>
    </Modal>
  );
}

const createStyles = (
  isDarkMode: boolean,
  colors = getProfileTheme(isDarkMode),
) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: isDarkMode ? colors.page : '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 10 : 50,
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: isDarkMode ? colors.border : '#ebebeb',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: isDarkMode ? colors.inset : '#f0f2f5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerInfoBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: isDarkMode ? colors.inset : '#f0f2f5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleBox: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: isDarkMode ? colors.text : '#1a1a1a',
  },
  headerSubtitle: {
    fontSize: 11,
    color: isDarkMode ? colors.secondary : '#666666',
    marginTop: 2,
  },
  scrollBody: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
  },

  // 1. VIP CARD
  vipCard: {
    backgroundColor: isDarkMode ? colors.surface : '#1c1f26',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  vipCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  vipCardLogo: {
    fontSize: 14,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#ffffff',
    letterSpacing: 0.5,
  },
  vipCardBadgePill: {
    backgroundColor: isDarkMode ? colors.accentTint : 'rgba(241, 196, 15, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: isDarkMode ? colors.accentBorder : 'rgba(241, 196, 15, 0.4)',
  },
  vipCardBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#f1c40f',
  },
  chipSimBox: {
    width: 38,
    height: 26,
    borderRadius: 5,
    backgroundColor: isDarkMode ? colors.accentTint : '#dcb347',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.accentBorder : '#8c6c18',
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipGleam: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  chipDividerH: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 12,
    height: 1,
    backgroundColor: isDarkMode ? colors.accentFill : '#8c6c18',
  },
  chipDividerVLeft: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 12,
    width: 1,
    backgroundColor: isDarkMode ? colors.accentFill : '#8c6c18',
  },
  chipDividerVRight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 12,
    width: 1,
    backgroundColor: isDarkMode ? colors.accentFill : '#8c6c18',
  },
  vipCardMid: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  vipBadgeCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: isDarkMode ? colors.inset : 'rgba(255, 255, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  vipTierName: {
    fontSize: 18,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#ffffff',
    letterSpacing: 0.5,
  },
  vipTierNumberPill: {
    backgroundColor: isDarkMode ? colors.inset : 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  vipTierNumberText: {
    fontSize: 9,
    fontWeight: '800',
    color: isDarkMode ? colors.text : '#ffffff',
  },
  vipDiscountText: {
    fontSize: 11,
    fontWeight: '700',
    color: isDarkMode ? colors.accent : '#f1c40f',
    marginTop: 3,
  },
  vipCardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: isDarkMode ? colors.border : 'rgba(255, 255, 255, 0.1)',
  },
  vipLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: isDarkMode ? colors.secondary : '#8c93a4',
    letterSpacing: 0.5,
  },
  vipName: {
    fontSize: 13,
    fontWeight: '800',
    color: isDarkMode ? colors.text : '#ffffff',
    marginTop: 2,
  },
  vipCode: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#f1c40f',
    marginTop: 2,
  },
  vipGuaranteeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDarkMode ? colors.accentTint : 'rgba(46, 204, 113, 0.12)',
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 12,
    gap: 6,
  },
  vipGuaranteeText: {
    fontSize: 10,
    fontWeight: '700',
    color: isDarkMode ? colors.accent : '#2ecc71',
  },

  // 2. PROGRESS CARD
  progressCard: {
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#e8e8e8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  progressCardPreTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: isDarkMode ? colors.secondary : '#888888',
    letterSpacing: 0.8,
  },
  progressCardTargetName: {
    fontSize: 16,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#1a1a1a',
    marginTop: 3,
  },
  progressSubHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  progressSubLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: isDarkMode ? colors.secondary : '#64748b',
  },
  progressCardPercentBadge: {
    backgroundColor: isDarkMode ? colors.accentTint : '#e8f4fd',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  progressCardPercentText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#2980b9',
  },
  progressBarTrack: {
    height: 10,
    backgroundColor: isDarkMode ? colors.inset : '#f0f2f5',
    borderRadius: 5,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: isDarkMode ? colors.accentFill : '#2c3a7a',
    borderRadius: 5,
  },
  progressValueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  progressValueText: {
    fontSize: 13,
    fontWeight: '800',
    color: isDarkMode ? colors.warning : '#e67e22',
  },
  progressRemainingText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: isDarkMode ? colors.secondary : '#64748b',
  },

  // 3. TIERS LIST
  sectionTitleRow: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#1a1a1a',
  },
  sectionSubtitle: {
    fontSize: 11.5,
    color: isDarkMode ? colors.secondary : '#666666',
    marginTop: 3,
    lineHeight: 16,
  },
  horizontalTierScroll: {
    marginHorizontal: -16,
    marginBottom: 20,
  },
  horizontalTierList: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 12,
  },
  horizontalScrollHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: isDarkMode ? colors.accentTint : '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  horizontalScrollHintText: {
    fontSize: 11,
    fontWeight: '700',
    color: isDarkMode ? colors.accent : '#2563eb',
  },
  tierItemCard: {
    width: 270,
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#e5e7eb',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
    justifyContent: 'space-between',
  },
  tierItemCardCurrent: {
    borderColor: isDarkMode ? colors.accent : '#10b981',
    borderWidth: 2,
    backgroundColor: isDarkMode ? colors.accentTint : '#fcfdfd',
  },
  tierItemCardPopular: {
    borderColor: isDarkMode ? colors.warning : '#f59e0b',
    borderWidth: 1.5,
  },
  tierItemCardVip: {
    borderColor: isDarkMode ? colors.warning : '#eab308',
    borderWidth: 2,
    backgroundColor: isDarkMode ? colors.warningTint : '#fffdf5',
  },
  tierPillRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 8,
  },
  tagBadgeEmerald: {
    backgroundColor: isDarkMode ? colors.accentFill : '#10b981',
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: 12,
  },
  tagBadgeUnlocked: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDarkMode ? colors.accentTint : '#ecfdf5',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.accentBorder : '#a7f3d0',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  tagBadgeUnlockedText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#15803d',
    letterSpacing: 0.3,
  },
  tagBadgeLocked: {
    backgroundColor: isDarkMode ? colors.inset : '#f1f5f9',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#cbd5e1',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  tagBadgeLockedText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: isDarkMode ? colors.secondary : '#475569',
    letterSpacing: 0.3,
  },
  tagBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: isDarkMode ? colors.onAccent : '#ffffff',
    letterSpacing: 0.5,
  },
  cardTopLeftLock: {
    position: 'absolute',
    top: 10,
    left: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: isDarkMode ? colors.inset : '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#cbd5e1',
  },
  tierItemCardLocked: {
    borderColor: isDarkMode ? colors.border : '#e2e8f0',
    backgroundColor: isDarkMode ? colors.surface : '#fafbfc',
  },
  tierItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  tierItemIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tierItemName: {
    fontSize: 17,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#1a1a1a',
  },
  tierBadgeSubtitlePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tierBadgeSubtitleText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  tierItemReq: {
    fontSize: 11.5,
    color: isDarkMode ? colors.secondary : '#64748b',
    marginTop: 2,
    fontWeight: '600',
  },
  tierDivider: {
    height: 1,
    backgroundColor: isDarkMode ? colors.inset : '#f1f5f9',
    marginVertical: 12,
  },
  perksList: {
    gap: 9,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  perkText: {
    flex: 1,
    fontSize: 12.5,
    color: isDarkMode ? colors.secondary : '#334155',
    lineHeight: 18,
    fontWeight: '500',
  },
  cardStatusBtnCurrent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: isDarkMode ? colors.accentTint : '#ecfdf5',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.accentBorder : '#a7f3d0',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnCurrentText: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#15803d',
  },
  cardStatusBtnNext: {
    alignItems: 'center',
    backgroundColor: isDarkMode ? colors.inset : '#f8fafc',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#cbd5e1',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnNextText: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? colors.secondary : '#334155',
  },
  cardStatusBtnGold: {
    alignItems: 'center',
    backgroundColor: isDarkMode ? colors.warningTint : '#fefce8',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#fde047',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnGoldText: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? colors.warning : '#a16207',
  },
  cardStatusBtnVip: {
    alignItems: 'center',
    backgroundColor: isDarkMode ? colors.warningTint : '#fef08a',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnVipText: {
    fontSize: 12,
    fontWeight: '900',
    color: isDarkMode ? colors.warning : '#713f12',
  },
  cardStatusBtnUnlocked: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: isDarkMode ? colors.inset : '#f8fafc',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#e2e8f0',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnUnlockedText: {
    fontSize: 12,
    fontWeight: '700',
    color: isDarkMode ? colors.secondary : '#64748b',
  },

  // 4. BOTTOM BACK BUTTON
  bottomBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#d6d9e0',
    borderRadius: 14,
    paddingVertical: 14,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  bottomBackBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: isDarkMode ? colors.accent : '#2c3a7a',
  },

  // POPUP
  popupOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  popupCard: {
    width: '100%',
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  popupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: isDarkMode ? colors.border : '#f0f0f0',
    paddingBottom: 10,
  },
  popupTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: isDarkMode ? colors.text : '#1a1a1a',
  },
  popupParagraph: {
    fontSize: 13,
    color: isDarkMode ? colors.text : '#333333',
    lineHeight: 19,
    marginBottom: 10,
  },
  popupBullet: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  popupBulletDot: {
    fontSize: 13,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#27ae60',
  },
  popupBulletText: {
    flex: 1,
    fontSize: 12,
    color: isDarkMode ? colors.secondary : '#555555',
    lineHeight: 17,
  },
  popupCloseBtn: {
    backgroundColor: isDarkMode ? colors.accentFill : '#2c3a7a',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 14,
  },
  popupCloseBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: isDarkMode ? colors.onAccent : '#ffffff',
  },
  // 5. POPUP DETAIL STYLES
  detailPopupOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 9999,
  },
  detailPopupCard: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: isDarkMode ? colors.surface : '#ffffff',
    borderRadius: 20,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 10,
  },
  popupIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  popupTierTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: isDarkMode ? colors.text : '#0f172a',
  },
  popupTierSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: isDarkMode ? colors.secondary : '#64748b',
    marginTop: 1,
  },
  popupDiscountBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: isDarkMode ? colors.warningTint : '#fef3c7',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#fde68a',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    marginTop: 12,
  },
  popupDiscountBannerText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: isDarkMode ? colors.warning : '#b45309',
    flex: 1,
  },
  popupReqBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: isDarkMode ? colors.inset : '#f8fafc',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  popupReqItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  popupReqText: {
    fontSize: 12,
    fontWeight: '700',
    color: isDarkMode ? colors.secondary : '#334155',
  },
  popupPerksHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: isDarkMode ? colors.text : '#1e293b',
    marginBottom: 4,
  },
  popupPerkItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: isDarkMode ? colors.inset : '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#f1f5f9',
  },
  popupPerkText: {
    flex: 1,
    fontSize: 12.5,
    color: isDarkMode ? colors.secondary : '#334155',
    lineHeight: 18,
    fontWeight: '600',
  },
  popupUpgradeBtn: {
    backgroundColor: isDarkMode ? colors.warningTint : '#fff7ed',
    borderWidth: 1.5,
    borderColor: isDarkMode ? colors.border : '#fed7aa',
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  popupUpgradeBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: isDarkMode ? colors.text : '#1e293b',
    textAlign: 'center',
  },
  popupUpgradeXRed: {
    fontSize: 15.5,
    fontWeight: '900',
    color: isDarkMode ? colors.danger : '#dc2626',
  },
  popupAchievedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: isDarkMode ? colors.accentTint : '#ecfdf5',
    borderWidth: 1.5,
    borderColor: isDarkMode ? colors.accentBorder : '#a7f3d0',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  popupAchievedText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: isDarkMode ? colors.accent : '#15803d',
    textAlign: 'center',
  },
  cardStatusBtnAction: {
    alignItems: 'center',
    backgroundColor: isDarkMode ? colors.inset : '#f8fafc',
    borderWidth: 1,
    borderColor: isDarkMode ? colors.border : '#cbd5e1',
    paddingVertical: 9,
    borderRadius: 10,
  },
  cardStatusBtnActionText: {
    fontSize: 12,
    fontWeight: '800',
    color: isDarkMode ? colors.secondary : '#334155',
  },
});
