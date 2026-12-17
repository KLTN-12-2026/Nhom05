import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, StyleSheet, TextStyle, ViewStyle } from 'react-native';

export type AppScreen =
  | 'auth'
  | 'home'
  | 'leaderboard'
  | 'dmHome'
  | 'offers'
  | 'vouchers'
  | 'upload'
  | 'bookshelf'
  | 'profile'
  | 'categories'
  | 'genreBooks'
  | 'search'
  | 'cart'
  | 'transactions'
  | 'reader'
  | 'payment'
  | 'chatbot'
  | 'bookDetail'
  | 'notifications';

export interface BookData {
  ownerId?: string;
  localFileKey?: string;
  id: string;
  title: string;
  author?: string;
  chapter?: string;
  tag?: string;
  img_url?: string;
  coverImage?: string | null;
  coverUri?: string | null;
  pages?: number;
  reads?: string;
  rating?: string;
  price?: number;
  rent_price?: number;
  description?: string;
  category_name?: string;
  isPersonal?: boolean;
  fileUri?: string;
  fileName?: string;
  chapters?: any[];
  initialChapterIndex?: number;
  initialChapterTitle?: string;
  startFromBeginning?: boolean;
  isTrialMode?: boolean;
  openNoteRental?: boolean;
  totalChapters?: number;
}

export type AppLanguage = 'vi' | 'en';

export interface NavigationOptions {
  initialBookshelfTab?: 'dangdoc' | 'dangthue' | 'dathue' | 'yeuthich' | 'tailen' | 'duoctang';
}
export interface GenreBooksParams {
  categoryId: number;
  categoryName: string;
}

export interface AppNavigate {
  (screen: 'genreBooks', params: GenreBooksParams): void;
  (screen: 'bookshelf', book?: BookData, options?: NavigationOptions): void;
  (screen: Exclude<AppScreen, 'genreBooks'>, book?: BookData): void;
}

export interface NavigationContextValue {
  navigate: AppNavigate;
  navigateTab: (screen: AppScreen) => void;
  goBack: () => void;
  logout: () => void;
  isDarkMode: boolean;
  toggleDarkMode?: () => void;
  isFooterVisible?: boolean;
  setFooterVisible?: (visible: boolean) => void;

  // ============================================================================
  // [GIẢI THÍCH CODE]: Quản lý ngôn ngữ toàn cục ứng dụng (vi / en)
  // ============================================================================
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;

  // ============================================================================
  // [GIẢI THÍCH CODE]: Trạng thái đăng nhập và bản thông báo dành cho khách vãng lai
  // ============================================================================
  // isLoggedIn: Biến cờ boolean cho biết người dùng đã đăng nhập (true) hay là khách vãng lai (false)
  isLoggedIn: boolean;
  setIsLoggedIn?: (val: boolean) => void;
  // showLoginAlert: Hàm hiển thị popup thông báo với dòng nút 'Đăng nhập ngay'
  showLoginAlert: (message: string, onAuthenticated?: () => void) => void;

  // ============================================================================
  // [GIẢI THÍCH CODE]: Ảnh đại diện và chữ cái đầu đồng bộ cho các màn được chỉ định
  // ============================================================================
  userAvatarUrl?: string;
  setUserAvatarUrl?: (url: string) => void;
  userInitial?: string;
  setUserInitial?: (initial: string) => void;
}

export const NavigationContext = createContext<NavigationContextValue | null>(null);

export function useAppNavigation() {
  const navigation = useContext(NavigationContext);
  if (!navigation) {
    throw new Error('useAppNavigation must be used inside the app navigation provider.');
  }
  return navigation;
}

/**
 * Đồng bộ ẩn/hiện thanh điều hướng dưới cùng theo thao tác cuộn giống Trang Chủ.
 */
export function useAutoHideFooter() {
  const { setFooterVisible } = useAppNavigation();
  const scrollOffset = useRef(0);

  useEffect(() => {
    setFooterVisible?.(true);
    return () => {
      setFooterVisible?.(true);
    };
  }, [setFooterVisible]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const currentY = event.nativeEvent.contentOffset.y;
      const diff = currentY - scrollOffset.current;
      if (currentY <= 10) {
        setFooterVisible?.(true);
      } else if (Math.abs(diff) > 8) {
        if (diff > 0 && currentY > 60) {
          setFooterVisible?.(false);
        } else if (diff < 0) {
          setFooterVisible?.(true);
        }
      }
      scrollOffset.current = Math.max(0, currentY);
    },
    [setFooterVisible],
  );

  const showFooter = useCallback(() => {
    scrollOffset.current = 0;
    setFooterVisible?.(true);
  }, [setFooterVisible]);

  return { onScroll, showFooter };
}

type AppStyleSheet = Record<string, ViewStyle | TextStyle>;

function colorChannels(color: string): number[] | null {
  const value = color.trim().toLowerCase();
  if (value.startsWith('#')) {
    let hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = hex.slice(0, 3).split('').map((part) => part + part).join('');
    }
    if (hex.length === 6 || hex.length === 8) {
      return [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
    }
  }
  const rgb = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return rgb ? rgb.slice(1, 4).map(Number) : null;
}

function luminance(color: string) {
  const rgb = colorChannels(color);
  return rgb ? (rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722) / 255 : 0;
}

function isNeutral(color: string) {
  const rgb = colorChannels(color);
  return rgb !== null && Math.max(...rgb) - Math.min(...rgb) < 34;
}

function darkenStyle(style: ViewStyle | TextStyle): ViewStyle | TextStyle {
  const darkStyle = { ...style };
  const backgroundColor = darkStyle.backgroundColor;
  if (typeof backgroundColor === 'string' && isNeutral(backgroundColor) && luminance(backgroundColor) > 0.72) {
    darkStyle.backgroundColor = luminance(backgroundColor) > 0.92 ? '#1B1F28' : '#232833';
  }
  if ('color' in darkStyle && typeof darkStyle.color === 'string' && isNeutral(darkStyle.color)) {
    darkStyle.color = luminance(darkStyle.color) < 0.42 ? '#E4E6EB' : '#B4B9C4';
  }
  const borderColor = darkStyle.borderColor;
  if (typeof borderColor === 'string' && isNeutral(borderColor)) {
    darkStyle.borderColor = luminance(borderColor) < 0.35 ? '#424854' : '#343A45';
  }
  return darkStyle;
}

export function useAppThemeStyles<T extends AppStyleSheet>(styles: T): T {
  const { isDarkMode } = useAppNavigation();
  return useMemo(
    () => isDarkMode
      ? Object.fromEntries(
        Object.entries(styles).map(([name, style]) => [name, darkenStyle((StyleSheet.flatten(style) || {}) as ViewStyle | TextStyle)]),
      ) as T
      : styles,
    [isDarkMode, styles],
  );
}
