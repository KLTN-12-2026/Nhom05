import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadCatalogContent, loadPersonalContent, loadPreviewContent, UnsupportedReaderFormat } from './catalogContentService';
import type { BookData } from './navigation';
import { positionFromWebPage, resolveReaderPosition, trialLoginPosition, validReaderPosition, type ReaderDocument, type ReaderPhase,
  type ReaderPosition, type ReaderSource, type TrialLoginPosition } from './readerDocument';
import { readLegacyPersonalPosition, readReaderPosition } from './readerPositionStore';
import { readPdfPosition } from './readerSync';
import { useReadingMission } from './useMissionTracking';
import { getAuthenticatedReaderAccount } from './readerAccount';
import { readPersonalBooks } from './personalLibrary';
import { openPersonalBookFile } from './personalBookFile';
import { preloadReaderAppearance } from './readerAppearance';

interface ReaderStatusProps {
  phase: Exclude<ReaderPhase, 'ready'>;
  onBack: () => void;
  dark: boolean;
  message?: string;
  onRetry?: () => void;
}

const phaseLabels = {
  denied: 'Chưa có quyền đọc toàn văn',
  empty: 'Không có nội dung đọc',
  error: 'Không tải được sách',
  unsupported: 'Định dạng chưa được hỗ trợ',
};

export function ReaderStatus({ phase, dark, message, onBack, onRetry }: ReaderStatusProps) {
  const insets = useSafeAreaInsets();
  const text = dark ? '#EDE9DF' : '#30241F';
  const busy = phase === 'checking' || phase === 'loading' || phase === 'processing';
  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#181716' : '#F7F3E8' }}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại" onPress={onBack}
        style={{ position: 'absolute', top: insets.top + 8, left: insets.left + 12, zIndex: 1,
          minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
        <ArrowLeft size={22} color={text} />
      </TouchableOpacity>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 28, alignItems: busy ? 'center' : 'stretch' }}>
        {busy ? (
          <>
            <ActivityIndicator color={dark ? '#91BFB5' : '#4B8176'} />
            <Text accessibilityLiveRegion="polite" style={{ marginTop: 12, fontSize: 14, fontWeight: '400', color: text }}>
              Đang tải nội dung sách...
            </Text>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '700', color: text, marginVertical: 16 }}>{phaseLabels[phase]}</Text>
            {message && <Text style={{ color: text, lineHeight: 23 }}>{message}</Text>}
            {onRetry && <TouchableOpacity accessibilityRole="button" onPress={onRetry} style={{ paddingVertical: 14 }}><Text style={{ color: text }}>Thử lại</Text></TouchableOpacity>}
          </>
        )}
      </View>
    </View>
  );
}

type ReaderSession = {
  document: ReaderDocument;
  account: string;
  position: ReaderPosition;
};

type LoadState =
  | { phase: 'processing' }
  | ({ phase: 'ready' | 'empty' } & ReaderSession)
  | { phase: 'denied' | 'error' | 'unsupported'; message: string };

function chooseTrialPosition(page: number, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    const finish = (keep: boolean) => {
      signal.removeEventListener('abort', cancel);
      resolve(keep);
    };
    const cancel = () => finish(false);
    signal.addEventListener('abort', cancel, { once: true });
    Alert.alert('Tiếp tục đọc sách?', `Bạn đang đọc thử đến trang ${page}. Bạn muốn tiếp tục hay đọc lại từ đầu?`, [
      { text: 'Đọc từ đầu', onPress: cancel },
      { text: 'Tiếp tục đọc', onPress: () => finish(true) },
    ], { cancelable: false });
  });
}

export default function ReaderDocumentLoader({ book, source, isLoggedIn, dark, onBack, onAccessDenied, children, trialLogin, loginAccess }: {
  book: BookData;
  trialLogin?: { current: TrialLoginPosition | null };
  loginAccess?: { currentPage: number; readingPercentage: number };
  source: ReaderSource;
  isLoggedIn: boolean;
  dark: boolean;
  onBack: () => void;
  onAccessDenied: () => void;
  children: (session: ReaderSession) => ReactNode;
}) {
  // Live access checks must not reset a mounted reader each time progress changes.
  const [initialAccess] = useState(loginAccess);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{ attempt: number; state: LoadState }>();
  const state = snapshot?.attempt === attempt ? snapshot.state : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const publish = (state: LoadState) => { if (!signal.aborted) setSnapshot({ attempt, state }); };
    const onProcessing = () => publish({ phase: 'processing' });
    const load = async () => {
      const appearanceReady = preloadReaderAppearance();
      const account = (isLoggedIn ? await getAuthenticatedReaderAccount() : null) || 'guest';
      if (signal.aborted) return;
      if (account === 'guest' && source !== 'preview') {
        publish({ phase: 'denied', message: 'Vui lòng đăng nhập để mở tài liệu bằng đúng tài khoản.' });
        return;
      }
      const loadPersonal = async () => {
        const owned = (await readPersonalBooks(account)).find(item => item.id === book.id);
        if (!owned) throw Object.assign(new Error('Sách không thuộc tủ sách của tài khoản này.'), { status: 403 });
        // Legacy uploads of the account named "guest" keep their original file keys.
        const file = await openPersonalBookFile(owned, owned.ownerId || account);
        try { return await loadPersonalContent({ ...owned, fileUri: file.uri }, signal, onProcessing); }
        finally { file.release(); }
      };
      const document = source === 'rental'
        ? await loadCatalogContent(book.id, book.title, book.author ?? '', signal, onProcessing)
        : source === 'personal'
          ? await loadPersonal()
          : await loadPreviewContent(book.id, book.title, book.author ?? '', signal, onProcessing);
      if (signal.aborted) return;
      const trial = trialLogin?.current;
      const afterLogin = trial && trial.bookId === book.id && trial.account === account;
      const hasServerProgress = source === 'rental' && initialAccess &&
        (initialAccess.currentPage > 1 || initialAccess.readingPercentage > 0);
      let saved = await readReaderPosition(account, source, book.id);
      if (afterLogin && !validReaderPosition(document, saved)) saved = null;
      if (!saved && source === 'rental') {
        if (afterLogin && initialAccess) {
          if (hasServerProgress) saved = positionFromWebPage(document, initialAccess.currentPage);
        } else if (document.format === 'PDF') {
          saved = await readPdfPosition(account, document, signal).catch(() => null);
        }
      }
      if (!saved && source === 'personal' && document.format !== 'EPUB' && document.units.length === book.chapters?.length) {
        saved = await readLegacyPersonalPosition(account, book, document.version);
      }
      await appearanceReady;
      if (signal.aborted || (account !== 'guest' && await getAuthenticatedReaderAccount() !== account)) return;
      const readable = document.capabilities.textTools || (source === 'preview' && !!document.units[0]?.scan);
      if (afterLogin && readable && !saved && !hasServerProgress) {
        const candidate = trialLoginPosition(document, account, trial);
        if (candidate && !signal.aborted && await chooseTrialPosition(trial.unitIndex + 1, signal)) saved = candidate;
      }
      if (signal.aborted || (afterLogin && await getAuthenticatedReaderAccount() !== account)) return;
      if (afterLogin && readable && trialLogin?.current === trial) trialLogin.current = null;
      const position = resolveReaderPosition(document, saved, trialLogin ? {} : book);
      publish({ phase: readable ? 'ready' : 'empty', document, account, position });
    };
    void load().catch((reason: unknown) => {
      const error = reason as { status?: number; response?: { status?: number }; message?: string };
      const status = error?.response?.status ?? error?.status;
      const phase = status === 401 || status === 403 || status === 423 ? 'denied'
        : reason instanceof UnsupportedReaderFormat ? 'unsupported' : 'error';
      publish({ phase, message: error?.message ?? 'Vui lòng thử lại.' });
    });
    return () => controller.abort();
  }, [book, source, isLoggedIn, attempt, trialLogin, initialAccess]);

  useReadingMission(book.id, source === 'rental' && state?.phase === 'ready');

  if (state?.phase === 'ready') {
    return children({ document: state.document, account: state.account, position: state.position });
  }
  const phase = state?.phase ?? 'loading';
  const message = phase === 'empty'
    ? source === 'preview' ? 'Cuốn sách này chưa có trích đoạn đọc thử.'
      : 'Tệp không có văn bản đọc được trong ứng dụng.'
    : state && 'message' in state ? state.message : undefined;
  const retry = phase === 'denied' && source === 'rental' ? onAccessDenied
    : phase === 'error' || (phase === 'empty' && source !== 'preview') ? () => setAttempt(value => value + 1) : undefined;
  return <ReaderStatus phase={phase} message={message} dark={dark} onBack={onBack} onRetry={retry} />;
}
