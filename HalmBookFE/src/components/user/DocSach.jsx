import { useRealtimeRevision } from '@/hooks/useRealtime';
import { loadPdfLibrary, pdfOptions } from '@/features/books/pdfRuntime';
import { createReaderNote, deleteReaderNote } from '@/services/readerNotesService';
import useReaderOwner from '@/hooks/useReaderOwner';
import useReaderNotes from '@/hooks/useReaderNotes';
import { getReaderOwner, readerProgressKey } from '@/services/readerOwner';
import { useReadingMission } from '@/hooks/useMissionTracking';
import { externalStylesheets, pageStyles } from './styles/DocSach.styles.js';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import axiosInstance from '@/services/axiosClient';
import { getPersonalBookById } from '@/services/personalBookService';
import { getBookAccessDetail, updateReadingProgress, getCustomerMusic, uploadCustomerMusic, deleteCustomerMusic } from '@/services/userFeatureService';
import { normalizeAssetUrl } from '@/config/api';
import AuthModal, { openAuthModal as showAuthModal } from '@/components/common/AuthModal';
import { confirmDialog } from '@/components/common/CustomConfirmModal';
import { createTrialLogin, trialLoginForBook, trialPdfPage, findTrialEpubLocation } from '@/features/books/trialLogin';
import { isTokenValid } from '@/services/authToken';
import DynamicWatermark from './DynamicWatermark';
import { TRIAL_PAGE_LIMIT, trialPageCount } from '@/features/books/trialPages';







function loadScript(src) {
    return new Promise((resolve, reject) => {
        const isLoaded = () => {
            if (src.includes('epub.min.js')) return Boolean(window.ePub);
            if (src.includes('jszip.min.js')) return Boolean(window.JSZip);
            if (src.includes('three.min.js')) return Boolean(window.THREE);
            return false;
        };

        if (isLoaded()) {
            return resolve();
        }

        const existing = document.querySelector(`script[src="${src}"]`);
        if (existing) {
            let count = 0;
            const poller = setInterval(() => {
                count++;
                if (isLoaded() || count > 60) {
                    clearInterval(poller);
                    resolve();
                }
            }, 50);

            existing.addEventListener('load', () => {
                clearInterval(poller);
                resolve();
            }, { once: true });
            existing.addEventListener('error', (e) => {
                clearInterval(poller);
                reject(e);
            }, { once: true });
            return;
        }

        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve();
        script.onerror = (e) => reject(e);
        document.head.appendChild(script);
    });
}

const DEFAULT_PLAYLIST = [
    {
        id: 'rain',
        title: 'Tiếng mưa rơi êm dịu',
        subtitle: 'Mưa rào & tiếng tí tách thư thái',
        src: '/audio/rain.mp3',
        icon: 'ph-cloud-rain',
        color: 'text-sky-400'
    },
    {
        id: 'lofi',
        title: 'Giai điệu Lofi Chill đọc sách',
        subtitle: 'Lofi beats nhẹ nhàng, thư giãn',
        src: '/audio/lofi.mp3',
        icon: 'ph-headphones',
        color: 'text-amber-400'
    },
    {
        id: 'ambient',
        title: 'Không gian tập trung sâu',
        subtitle: 'Sóng âm kích thích tư duy Deep Focus',
        src: '/audio/ambient.mp3',
        icon: 'ph-brain',
        color: 'text-purple-400'
    },
    {
        id: 'nature',
        title: 'Thiên nhiên trong lành',
        subtitle: 'Gió nhẹ & tiếng chim rừng tự nhiên',
        src: '/audio/nature.mp3',
        icon: 'ph-tree',
        color: 'text-emerald-400'
    }
];

export default function DocSach() {
    const { id } = useParams();
    const [params] = useSearchParams();
    return <ReaderLoginBoundary key={id || params.get('id')} />;
}

function ReaderLoginBoundary() {
    const ownerId = useReaderOwner();
    const [login, setLogin] = useState(null);
    const transfer = useRef(null);
    const takeTransfer = useCallback(() => {
        const pending = transfer.current;
        transfer.current = null;
        return pending;
    }, []);

    // Keep the guest reader and its existing welcome animation mounted until this dialog finishes.
    React.useLayoutEffect(() => {
        if (login && !login.observe(ownerId)) setLogin(null);
        if (transfer.current && transfer.current.owner !== ownerId) transfer.current = null;
    }, [ownerId, login]);
    useEffect(() => () => login?.cancel(), [login]);

    const startLogin = (snapshot, options) => {
        const attempt = createTrialLogin(snapshot);
        setLogin(attempt);
        showAuthModal({ ...options, onSuccess: () => {
            const result = attempt.finish(getReaderOwner());
            if (result) transfer.current = result;
        } });
    };

    const readerOwner = login ? null : ownerId;
    return (
        <OwnedDocSach key={readerOwner || 'guest'} ownerId={readerOwner} takeTransfer={takeTransfer}
            startLogin={startLogin} onAuthClose={() => setLogin(null)} />
    );
}

function OwnedDocSach({ ownerId, takeTransfer, startLogin, onAuthClose }) {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const bookId = id || searchParams.get('id');

    // 0. Trial Mode Detection & Limitations (Mặc định là bản đọc thử trừ khi được chỉ định mode=full từ Tủ Sách hoặc đã thuê, hoặc là Quản trị viên)
    const modeParam = searchParams.get('mode');
    const isPersonalBookId = Boolean(bookId && String(bookId).startsWith('personal_'));
    const isAdminLoggedIn = ownerId?.startsWith('admin:') === true;
    const [isTrialMode, setIsTrialMode] = useState(
        modeParam === 'full' || isPersonalBookId || isAdminLoggedIn ? false : true
    );
    const [isTrialModalOpen, setIsTrialModalOpen] = useState(false);


    // 1. Book & PDF state
    const [book, setBook] = useState(() => {
        try {
            const raw = sessionStorage.getItem('halm-reader-book');
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    });

    const targetId = bookId || book?.book_id || book?.id || '';
    const [isLoading, setIsLoading] = useState(true);
    const [errorMessage, setErrorMessage] = useState("");
    useReadingMission(targetId, !isTrialMode && !isPersonalBookId && !isLoading && !errorMessage);
    const [bookFormat, setBookFormat] = useState('PDF'); // 'PDF' | 'EPUB'

    // 2. Reading Engine State (Default to 'canvas' so the book ALWAYS opens immediately without blank screen)
    const [pdfDoc, setPdfDoc] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [numPages, setNumPages] = useState(0);
    const [fullPageCount, setFullPageCount] = useState(null);
    const maxTrialPages = isTrialMode ? trialPageCount(numPages) : (numPages || 1);
    const [zoomLevel, setZoomLevel] = useState(1.0);
    const [isRendering, setIsRendering] = useState(false);

    // Modes: 'canvas' (Trang in PDF gốc) | 'text' (Chế độ đọc chữ reflow) | 'epub' (Trình đọc sách số EPUB) | 'embed' (Iframe)
    const [readMode, setReadMode] = useState('canvas');
    const [paperTheme, setPaperTheme] = useState('night'); // 'night' | 'sepia' | 'starry' | 'default'
    const [fontFamily, setFontFamily] = useState('garamond');
    const [fontSize, setFontSize] = useState(20);
    const [lineHeight, setLineHeight] = useState(1.85); // 1.5 | 1.85 | 2.2
    const [contentWidth, setContentWidth] = useState(860); // 680 | 860 | 1080
    const [textAlign, setTextAlign] = useState('justify'); // 'justify' | 'left'
    const [pageOutline, setPageOutline] = useState([]);

    // 3. Text Reflow Pagination state (Tự động tràn trang không cuộn)
    const [currentPageText, setCurrentPageText] = useState("");
    const [textSubPageIndex, setTextSubPageIndex] = useState(0);
    const [totalSubPages, setTotalSubPages] = useState(1);
    const [columnWidth, setColumnWidth] = useState(780);

    const openAuthModal = (options, unlock = false) => {
        if (ownerId || getReaderOwner() || !isTrialMode || !targetId || isLoading || !numPages) {
            showAuthModal(options);
            return;
        }
        const body = renditionRef.current?.getContents?.()[0]?.document?.body;
        const anchor = body && Array.from(body.querySelectorAll('p'))
            .map(p => p.textContent.trim()).find(text => text.length >= 12)?.slice(0, 60);
        startLogin({
            bookId: targetId, page: currentPage, format: bookFormat, total: fullPageCount, anchor,
            finished: unlock && currentPage === maxTrialPages,
        }, options);
    };

    // 4. Notes & Bookmarks
    const { notes, setNotes, ready: notesReady, preservedCount, expired: notesExpired,
        failed: notesFailed, refresh: refreshNotes, limited: notesLimited } =
        useReaderNotes(ownerId, targetId, isPersonalBookId, isLoading ? null : isTrialMode);
    const accessRevision = useRealtimeRevision('ACCESS');
    const [accessChange, setAccessChange] = useState(0);
    const checkedAccess = useRef(0);
    useEffect(() => {
        if (checkedAccess.current === accessRevision || !ownerId?.startsWith('user:') || isPersonalBookId || !targetId || isLoading) return;
        const request = new AbortController();
        getBookAccessDetail(targetId, { signal: request.signal }).then(detail => {
            if (request.signal.aborted || detail.isError || getReaderOwner() !== ownerId) return;
            checkedAccess.current = accessRevision;
            if (Boolean(detail.hasAccess) === isTrialMode) {
                setIsTrialMode(!detail.hasAccess);
                setIsTrialModalOpen(false);
                setAccessChange(value => value + 1);
            }
        });
        return () => request.abort();
    }, [accessRevision, targetId, ownerId, isLoading, isPersonalBookId, isTrialMode]);

    const requireNoteOwner = () => {
        if (!ownerId || getReaderOwner() !== ownerId) {
            openAuthModal({ mode: 'login', message: 'Vui lòng đăng nhập để bôi đậm và lưu ghi chú của bạn.' });
            return false;
        }
        if (notesFailed) { refreshNotes(); showToast('Đang kiểm tra lại quyền ghi chú.'); return false; }
        if (!notesReady) { showToast('Đang tải ghi chú của bạn. Vui lòng chờ một chút.'); return false; }
        if (notesLimited && !isTrialMode && (bookFormat === 'EPUB' || currentPage > TRIAL_PAGE_LIMIT)) {
            setIsTrialModalOpen(true);
            return false;
        }
        return true;
    };
    const [activeTocTab, setActiveTocTab] = useState('toc'); // 'toc' | 'note'
    const [floatingBtnPos, setFloatingBtnPos] = useState(null);
    const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
    const [noteDraftText, setNoteDraftText] = useState("");
    const [selectedQuoteText, setSelectedQuoteText] = useState("");

    // 5. Drawers & Extras
    const [isTocOpen, setIsTocOpen] = useState(false);
    const [isAaOpen, setIsAaOpen] = useState(false);
    const [isAudioOpen, setIsAudioOpen] = useState(false);
    const [isPlayingMusic, setIsPlayingMusic] = useState(false);
    const [audioTab, setAudioTab] = useState('kho'); // 'kho' | 'tai'
    const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
    const [volume, setVolume] = useState(0.75);
    const [customTracks, setCustomTracks] = useState([]);
    const [isUploadingMusic, setIsUploadingMusic] = useState(false);
    const [toastMessage, setToastMessage] = useState("");

    const playlist = useMemo(() => [...DEFAULT_PLAYLIST, ...customTracks], [customTracks]);
    const currentTrack = playlist[currentTrackIndex] || playlist[0];

    const canvasRef = useRef(null);
    const canvasViewportRef = useRef(null);
    const textLayerRef = useRef(null);
    const textLayerTaskRef = useRef(null);
    const renderTaskRef = useRef(null);
    const audioRef = useRef(null);
    const toastTimerRef = useRef(null);
    const textViewportRef = useRef(null);
    const textContainerRef = useRef(null);
    const starryBgRef = useRef(null);
    const epubViewerRef = useRef(null);
    const renditionRef = useRef(null);
    const [readingSession, setReadingSession] = useState(null);
    const contentVersion = readingSession?.bookId === targetId ? readingSession.version : null;
    const epubBookRef = useRef(null);
    const selectedCfiRangeRef = useRef(null);
    const notesRef = useRef(notes);
    notesRef.current = notes;

    const getThemeColors = useCallback((theme) => {
        if (theme === 'starry') {
            return { bg: '#111210', fg: '#EDE9DF', accent: '#D4AF37' };
        } else if (theme === 'night') {
            return { bg: '#181916', fg: '#EDE9DF', accent: '#D4AF37' };
        } else if (theme === 'sepia') {
            return { bg: '#F4ECD8', fg: '#3D2E1E', accent: '#78350F' };
        } else {
            // 'default' - Tiêu chuẩn (giấy sáng dịu chuẩn đọc sách)
            return { bg: '#FAF7F2', fg: '#1E1F1D', accent: '#8E3038' };
        }
    }, []);

    const applyStylesToContents = useCallback((contents, theme, font, size, lineH) => {
        if (!contents) return;
        const fontMap = {
            garamond: '"Cormorant Garamond", Georgia, serif',
            lora: 'Lora, Georgia, serif',
            inter: 'Inter, system-ui, sans-serif',
            roboto: 'Roboto, system-ui, sans-serif',
            times: '"Times New Roman", Times, serif',
        };
        const selectedFont = fontMap[font] || 'sans-serif';
        const { bg, fg, accent } = getThemeColors(theme);

        try {
            const doc = contents.document || contents.content?.document;
            if (doc && doc.head) {
                let styleEl = doc.getElementById('halm-epub-custom-theme');
                if (!styleEl) {
                    styleEl = doc.createElement('style');
                    styleEl.id = 'halm-epub-custom-theme';
                    doc.head.appendChild(styleEl);
                }
                styleEl.textContent = `
                    html, body {
                        background-color: ${bg} !important;
                        background: ${bg} !important;
                        color: ${fg} !important;
                        font-family: ${selectedFont} !important;
                        font-size: ${size}px !important;
                        line-height: ${lineH || 1.85} !important;
                        padding: 24px 32px !important;
                        margin: 0 !important;
                        box-sizing: border-box !important;
                        -webkit-user-select: text !important;
                        user-select: text !important;
                    }
                    p, span, div, li, blockquote, dd, dt, article, section {
                        color: ${fg} !important;
                        font-family: ${selectedFont} !important;
                        line-height: ${lineH || 1.85} !important;
                        -webkit-user-select: text !important;
                        user-select: text !important;
                    }
                    h1, h2, h3, h4, h5, h6 {
                        color: ${fg} !important;
                        font-family: ${selectedFont} !important;
                    }
                    a {
                        color: ${accent} !important;
                    }
                    img, svg {
                        max-width: 100% !important;
                        height: auto !important;
                    }
                    ::selection {
                        background-color: rgba(212, 175, 55, 0.35) !important;
                        color: inherit !important;
                    }
                `;
            }
        } catch (e) {
            console.warn("Lỗi khi tiêm CSS vào trang EPUB:", e);
        }
    }, [getThemeColors]);

    const applyEpubStyling = useCallback((rendition, theme, font, size) => {
        if (!rendition) return;
        const fontMap = {
            garamond: '"Cormorant Garamond", Georgia, serif',
            lora: 'Lora, Georgia, serif',
            inter: 'Inter, system-ui, sans-serif',
            roboto: 'Roboto, system-ui, sans-serif',
            times: '"Times New Roman", Times, serif',
        };
        const selectedFont = fontMap[font] || 'sans-serif';
        const { bg, fg } = getThemeColors(theme);

        try {
            if (rendition.themes) {
                rendition.themes.fontSize(`${size}px`);
                rendition.themes.font(selectedFont);
                rendition.themes.override("color", fg, true);
                rendition.themes.override("background", bg, true);
                rendition.themes.override("font-family", selectedFont, true);
                rendition.themes.override("font-size", `${size}px`, true);
                rendition.themes.override("line-height", String(lineHeight || 1.85), true);

                rendition.themes.default({
                    body: {
                        color: `${fg} !important`,
                        background: `${bg} !important`,
                        'font-family': `${selectedFont} !important`,
                        'font-size': `${size}px !important`,
                        'line-height': `${lineHeight || 1.85} !important`,
                        padding: '24px 32px !important'
                    },
                    'p, span, div, h1, h2, h3, h4, h5, h6': {
                        color: `${fg} !important`,
                        'font-family': `${selectedFont} !important`
                    }
                });
            }

            // Tiêm CSS trực tiếp vào các iframe hiện hành của EPUB
            if (typeof rendition.getContents === 'function') {
                const contentsList = rendition.getContents();
                if (Array.isArray(contentsList)) {
                    contentsList.forEach(contents => {
                        applyStylesToContents(contents, theme, font, size, lineHeight);
                    });
                }
            }
        } catch (err) {
            console.warn("Không thể cập nhật style cho EPUB:", err);
        }
    }, [getThemeColors, applyStylesToContents, lineHeight]);

    useEffect(() => {
        if (renditionRef.current) {
            applyEpubStyling(renditionRef.current, paperTheme, fontFamily, fontSize);
        }
    }, [paperTheme, fontFamily, fontSize, lineHeight, applyEpubStyling]);

    const showToast = useCallback((msg) => {
        setToastMessage(msg);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToastMessage(""), 2800);
    }, []);

    // Tải danh sách bài hát cá nhân đã lưu theo tài khoản khách hàng từ máy chủ
    useEffect(() => {
        if (!isTokenValid()) return;
        let isCancelled = false;
        const loadCustomMusic = async () => {
            try {
                const list = await getCustomerMusic();
                if (!isCancelled && Array.isArray(list)) {
                    const tracks = list.map(item => ({
                        id: item.id,
                        title: item.title,
                        subtitle: 'Nhạc cá nhân đã lưu',
                        src: normalizeAssetUrl(item.fileUrl),
                        icon: 'ph-music-note',
                        isCustom: true,
                        originalFilename: item.originalFilename,
                        fileSize: item.fileSize
                    }));
                    setCustomTracks(tracks);
                }
            } catch (err) {
                console.warn("Không thể tải danh sách nhạc nền cá nhân:", err);
            }
        };
        loadCustomMusic();
        return () => { isCancelled = true; };
    }, []);

    // Load External Design Assets
    useEffect(() => {
        externalStylesheets
            .filter((href) => !document.querySelector(`link[href="${href}"]`))
            .forEach((href) => {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = href;
                document.head.appendChild(link);
            });

        return () => {
            // Giữ lại font và phosphor icons cho các trang người dùng khác
            if (document.fullscreenElement) {
                try {
                    document.exitFullscreen();
                } catch {}
            }
            document.body.style.overflow = '';
            document.body.style.position = '';
            document.body.style.width = '';
            document.body.style.height = '';
            document.documentElement.style.overflow = '';
            document.documentElement.style.height = '';
            const preOverlays = document.querySelectorAll('#book-transition-pre-overlay, .epub-container, .epub-view');
            preOverlays.forEach(el => {
                if (el && el.parentNode && el.id === 'book-transition-pre-overlay') {
                    try { el.parentNode.removeChild(el); } catch {}
                }
            });
            window.dispatchEvent(new Event('resize'));
        };
    }, []);

    // Tự động ẩn nút lưu trích dẫn khi đã hủy bôi đen văn bản (trừ chế độ EPUB dùng selection trong iframe)
    useEffect(() => {
        const handleSelectionChange = () => {
            if (readMode === 'epub' || isNoteModalOpen) return;
            const sel = window.getSelection();
            const text = sel ? sel.toString().trim() : '';
            if (!text || text.length < 3) {
                setFloatingBtnPos(null);
            }
        };
        document.addEventListener('selectionchange', handleSelectionChange);
        return () => {
            document.removeEventListener('selectionchange', handleSelectionChange);
        };
    }, [readMode, isNoteModalOpen]);

    // Create Twinkling Stars in starry mode
    useEffect(() => {
        if (paperTheme === 'starry' && starryBgRef.current) {
            starryBgRef.current.innerHTML = '';
            const starCount = 20;
            const frag = document.createDocumentFragment();
            for (let i = 0; i < starCount; i++) {
                const star = document.createElement('div');
                star.className = 'star';
                const size = Math.random() * 2 + 1;
                star.style.width = `${size}px`;
                star.style.height = `${size}px`;
                star.style.top = `${Math.random() * 100}%`;
                star.style.left = `${Math.random() * 100}%`;
                star.style.animationDelay = `${Math.random() * 4}s`;
                star.style.animationDuration = `${Math.random() * 3 + 2}s`;
                frag.appendChild(star);
            }
            starryBgRef.current.appendChild(frag);
        }
    }, [paperTheme]);

    // Đồng bộ âm lượng phát nhạc nền
    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.volume = volume;
        }
    }, [volume]);

    // 1. Unified Buffer-First Reader Engine (Hỗ trợ PDF & EPUB với phân tích Magic Bytes thực tế)
    useEffect(() => {
        let isCancelled = false;
        let currentBook = book;
        let resumePageNumber = 1;
        let previewLimit = 0;
        let continuation = null;
        const choice = new AbortController();

        // Ghi nhận hoàn thành nhiệm vụ hằng ngày: Đọc sách hôm nay
        const todayKey = new Date().toISOString().slice(0, 10);
        try {
            localStorage.setItem(`halm_daily_action_read_${todayKey}`, 'true');
        } catch {}
        window.dispatchEvent(new CustomEvent('halm-daily-task-completed', { detail: { task: 'read' } }));

        const loadAndRenderBook = async () => {
            setReadingSession(null);
            setNumPages(0);
            setFullPageCount(null);
            setPageOutline([]);
            setCurrentPage(1);
            setIsLoading(true);
            setErrorMessage("");

            currentBook = book;
            let effectiveId = bookId || currentBook?.book_id || currentBook?.id;

            // Nếu người dùng vào /docsach trực tiếp mà không có id và session, tự động lấy cuốn sách đầu tiên làm mặc định
            if (!effectiveId) {
                try {
                    const listRes = await axiosInstance.get('/api/home/books', { params: { size: 1 } });
                    const firstBook = listRes.data?.content?.[0];
                    if (firstBook) {
                        effectiveId = firstBook.book_id || firstBook.id;
                        currentBook = firstBook;
                        setBook(firstBook);
                    }
                } catch (e) {
                    console.warn("Không thể tải sách mặc định:", e);
                }
            }

            const isPersonalBook = effectiveId && String(effectiveId).startsWith('personal_');
            let arrayBuffer = null;

            if (isPersonalBook) {
                if (!ownerId || getReaderOwner() !== ownerId) throw new Error("Vui lòng đăng nhập để mở sách cá nhân.");
                const personalBook = await getPersonalBookById(effectiveId);
                if (!personalBook) throw new Error("Không tìm thấy sách cá nhân thuộc tài khoản hiện tại.");
                if (personalBook && !isCancelled) {
                    currentBook = {
                        book_id: personalBook.id,
                        id: personalBook.id,
                        bookTitle: personalBook.title,
                        title: personalBook.title,
                        authorName: personalBook.author,
                        author: personalBook.author,
                        cover_image: personalBook.coverUrl,
                        coverImage: personalBook.coverUrl,
                        imgUrl: personalBook.coverUrl,
                        fileFormat: personalBook.format,
                        isPersonal: true
                    };
                    setBook(currentBook);
                    sessionStorage.setItem('halm-reader-book', JSON.stringify(currentBook));
                    setIsTrialMode(false);

                    if (personalBook.fileArrayBuffer && personalBook.fileArrayBuffer.byteLength > 0) {
                        arrayBuffer = personalBook.fileArrayBuffer;
                    } else if (personalBook.fileBlob) {
                        if (personalBook.fileBlob instanceof ArrayBuffer) {
                            arrayBuffer = personalBook.fileBlob;
                        } else if (typeof personalBook.fileBlob.arrayBuffer === 'function') {
                            try {
                                arrayBuffer = await personalBook.fileBlob.arrayBuffer();
                            } catch {}
                        }
                        if (!arrayBuffer) {
                            arrayBuffer = await new Promise((res) => {
                                const fr = new FileReader();
                                fr.onload = () => res(fr.result);
                                fr.onerror = () => res(null);
                                fr.readAsArrayBuffer(personalBook.fileBlob);
                            });
                        }
                    }
                }
            } else if (effectiveId && (!currentBook || (currentBook.book_id !== effectiveId && currentBook.id !== effectiveId))) {
                try {
                    const res = await axiosInstance.get(`/api/home/books/${encodeURIComponent(effectiveId)}`);
                    if (res.data && !isCancelled) {
                        currentBook = res.data;
                        setBook(res.data);
                        sessionStorage.setItem('halm-reader-book', JSON.stringify(res.data));
                    }
                } catch (err) {
                    console.warn("Không thể tải chi tiết sách từ API:", err);
                }
            }

            resumePageNumber = 1;
            if (effectiveId && isPersonalBook) {
                try {
                    const localProg = localStorage.getItem(`halm_reading_progress_${effectiveId}`);
                    if (localProg) {
                        const parsed = JSON.parse(localProg);
                        if (parsed.currentPage && Number(parsed.currentPage) > 1) {
                            resumePageNumber = Number(parsed.currentPage);
                        }
                    }
                } catch {}
            }

            const hasSession = isTokenValid() || isAdminLoggedIn;
            let hasFullAccess = isAdminLoggedIn;
            const readerRequestConfig = isAdminLoggedIn ? { authScope: 'admin' } : {};

            if (effectiveId) {
                if (isPersonalBook) {
                    // Ownership was checked by getPersonalBookById above.
                } else if (hasSession) {
                    // Tự động mở khóa bản đầy đủ nếu khách hàng đã thuê hoặc sở hữu sách, khôi phục trang đọc dở
                    if (isAdminLoggedIn && !isCancelled) {
                        setIsTrialMode(false);
                    }
                    try {
                        const accessDetail = await getBookAccessDetail(effectiveId, readerRequestConfig);
                        if (isCancelled || getReaderOwner() !== ownerId) return;
                        const candidate = trialLoginForBook(takeTransfer(), ownerId, effectiveId, accessDetail);
                        if (candidate) {
                            const keep = await confirmDialog({
                                title: 'Tiếp tục đọc sách?',
                                message: `Bạn đang đọc thử đến trang ${candidate.page}. Bạn muốn tiếp tục hay đọc lại từ đầu?`,
                                confirmText: 'Tiếp tục đọc',
                                cancelText: 'Đọc từ đầu',
                                type: 'info',
                                icon: 'ph-fill ph-book-open-text',
                                signal: choice.signal,
                            });
                            if (isCancelled || getReaderOwner() !== ownerId) return;
                            if (keep) continuation = { ...candidate, accessError: accessDetail?.isError };
                        }
                        if ((accessDetail?.hasAccess || isAdminLoggedIn) && !isCancelled) {
                            hasFullAccess = true;
                            setIsTrialMode(false);
                            if (accessDetail?.currentPage && Number(accessDetail.currentPage) > 1) {
                                resumePageNumber = Number(accessDetail.currentPage);
                            }
                        } else if (accessDetail?.isNetworkError && !isCancelled) {
                            setToastMessage("Không thể xác thực quyền đọc do lỗi kết nối mạng. Vui lòng tải lại trang.");
                        }
                    } catch {}
                } else if (!isCancelled) {
                    setIsTrialMode(true);
                }
            }

            // Nạp Mục Lục Sách (Table of Contents) từ CSDL Backend
            if (currentBook?.tableOfContents) {
                try {
                    let parsed = currentBook.tableOfContents;
                    if (typeof parsed === 'string') {
                        parsed = JSON.parse(parsed);
                    }
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        const mapped = parsed.map(item => ({
                            title: item.title || item.name || `Chương ${item.chapter || ''}`,
                            dest: Number(item.page || item.dest || item.pageNum || 1)
                        })).filter(item => item.title && !isNaN(item.dest));
                        if (mapped.length > 0 && !isCancelled) {
                            setPageOutline(mapped);
                        }
                    }
                } catch (e) {
                    console.warn("Lỗi parse tableOfContents từ sách:", e);
                }
            }

            // Lấy URL đọc sách từ backend (chỉ gọi khi đã xác thực quyền đọc toàn văn)
            let resolvedUrl = "";
            let metaFormat = (currentBook?.fileFormat || '').toUpperCase();
            if (effectiveId && !isPersonalBook && hasFullAccess) {
                try {
                    const readUrlRes = await axiosInstance.get(`/api/home/books/${encodeURIComponent(effectiveId)}/read-url`, readerRequestConfig);
                    if (!isCancelled) setReadingSession({ bookId: effectiveId, version: readUrlRes.data?.contentVersion || null });
                    if (readUrlRes.data?.readUrl) {
                        resolvedUrl = readUrlRes.data.readUrl;
                    }
                    if (readUrlRes.data?.fileFormat) {
                        metaFormat = readUrlRes.data.fileFormat.toUpperCase();
                    }
                } catch (err) {
                    console.warn("API read-url không phản hồi:", err);
                }
            }

            if (!resolvedUrl && hasFullAccess && currentBook?.pdf_url) {
                resolvedUrl = currentBook.pdf_url;
            }

            if (isCancelled) return;

            // 1. Tải nhị phân (ArrayBuffer) vào RAM: Không bao giờ dùng iframe để tránh trình duyệt tải file về máy
            if (!arrayBuffer && effectiveId && !isPersonalBook && hasFullAccess) {
                try {
                    const contentRes = await axiosInstance.get(`/api/home/books/${encodeURIComponent(effectiveId)}/content`, {
                        responseType: 'arraybuffer',
                        ...readerRequestConfig
                    });
                    if (contentRes.data && contentRes.data.byteLength > 0) {
                        arrayBuffer = contentRes.data;
                    }
                } catch (cErr) {
                    console.warn("Không thể tải buffer từ /content, thử bản đọc thử:", cErr);
                }
            }

            // Khách vãng lai hoặc chưa thuê sách: tải bản đọc thử công khai từ /trial-content
            if (!arrayBuffer && effectiveId && !isPersonalBook) {
                try {
                    const trialRes = await axiosInstance.get(`/api/home/books/${encodeURIComponent(effectiveId)}/trial-content`, {
                        responseType: 'arraybuffer',
                        params: { pages: TRIAL_PAGE_LIMIT }
                    });
                    if (trialRes.data && trialRes.data.byteLength > 0) {
                        arrayBuffer = trialRes.data;
                        if (!isCancelled) {
                            setIsTrialMode(true);
                            previewLimit = trialPageCount(trialRes.headers?.['x-trial-pages']);
                            if (continuation?.finished && !hasFullAccess && !continuation.accessError) {
                                setIsTrialModalOpen(true);
                            }
                            const total = Number(trialRes.headers?.['x-total-pages']);
                            if (Number.isInteger(total) && total > 0) setFullPageCount(total);
                        }
                    }
                } catch (tErr) {
                    console.warn("Không thể tải bản đọc thử từ /trial-content:", tErr);
                }
            }

            if (!arrayBuffer && resolvedUrl && hasFullAccess) {
                try {
                    const directRes = await axiosInstance.get(resolvedUrl, { responseType: 'arraybuffer' });
                    if (directRes.data && directRes.data.byteLength > 0) {
                        arrayBuffer = directRes.data;
                    }
                } catch (dErr) {
                    console.warn("Không thể tải buffer từ URL:", dErr);
                }
            }

            if (isCancelled) return;

            // 2. Nhận diện định dạng thực tế qua Magic Bytes của tệp nhị phân
            let isPdf = false;
            let isEpub = false;

            if (arrayBuffer && arrayBuffer.byteLength >= 4) {
                const header = new Uint8Array(arrayBuffer.slice(0, 4));
                // %PDF (0x25, 0x50, 0x44, 0x46) -> Định dạng PDF
                if (header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46) {
                    isPdf = true;
                }
                // PK.. (0x50, 0x4B) -> ZIP container của EPUB
                else if (header[0] === 0x50 && header[1] === 0x4B) {
                    isEpub = true;
                }
            }

            // Kiểm tra nếu dữ liệu nhị phân nhận về là chuỗi văn bản thông báo lỗi từ server (JSON hoặc HTML)
            let isInvalidPayload = false;
            let serverErrorMsg = "";
            if (arrayBuffer && arrayBuffer.byteLength > 0 && !isPdf && !isEpub) {
                try {
                    const sampleText = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer.slice(0, Math.min(arrayBuffer.byteLength, 512)))).trim();
                    if (sampleText.startsWith('{') || sampleText.startsWith('<!DOCTYPE') || sampleText.startsWith('<html')) {
                        isInvalidPayload = true;
                        if (sampleText.startsWith('{')) {
                            try {
                                const parsedErr = JSON.parse(sampleText);
                                serverErrorMsg = parsedErr.message || "";
                            } catch {}
                        }
                    }
                } catch {}
            }

            if (isInvalidPayload) {
                arrayBuffer = null;
            }

            const wantsEpub = metaFormat === 'EPUB' || (resolvedUrl && resolvedUrl.toLowerCase().includes('.epub'));

            // Report missing content rather than replacing it with a different book.
            if (!arrayBuffer) { throw new Error(serverErrorMsg || 'File sách chưa sẵn sàng hoặc không tải được. Vui lòng thử lại hoặc liên hệ hỗ trợ.'); }

            if (isCancelled) return;

            // Fallback nhận diện nếu chưa có magic bytes
            if (!isPdf && !isEpub) {
                if (wantsEpub) {
                    isEpub = true;
                } else {
                    isPdf = true;
                }
            }

            setBookFormat(isEpub ? 'EPUB' : 'PDF');

            // 3. Khởi tạo Engine đọc tương ứng
            if (isEpub) {
                setReadMode('epub');
                await renderEpubDoc(arrayBuffer || resolvedUrl);
            } else {
                setReadMode('canvas');
                await renderPdfDoc(arrayBuffer, resolvedUrl);
            }
        };

        const renderEpubDoc = async (source) => {
            try {
                if (renditionRef.current) {
                    try { renditionRef.current.destroy(); } catch {}
                    renditionRef.current = null;
                }
                if (epubBookRef.current) {
                    try { epubBookRef.current.destroy(); } catch {}
                    epubBookRef.current = null;
                }

                if (!window.JSZip) {
                    try {
                        await loadScript('/libs/jszip.min.js');
                    } catch {
                        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
                    }
                }
                if (!window.ePub) {
                    try {
                        await loadScript('/libs/epub.min.js');
                    } catch {
                        await loadScript('https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js');
                    }
                }
                if (isCancelled) return;

                let epubInput = source;
                if (source instanceof Blob) {
                    if (typeof source.arrayBuffer === 'function') {
                        epubInput = await source.arrayBuffer();
                    } else {
                        epubInput = await new Promise((res, rej) => {
                            const fr = new FileReader();
                            fr.onload = () => res(fr.result);
                            fr.onerror = rej;
                            fr.readAsArrayBuffer(source);
                        });
                    }
                } else if (source && source.buffer instanceof ArrayBuffer && !(source instanceof ArrayBuffer)) {
                    epubInput = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
                } else if (typeof source === 'string' && source.startsWith('http')) {
                    try {
                        const directRes = await axiosInstance.get(source, { responseType: 'arraybuffer' });
                        if (directRes.data && directRes.data.byteLength > 0) {
                            epubInput = directRes.data;
                        }
                    } catch (e) {
                        console.warn("Lỗi tải EPUB từ URL qua axios, thử nạp trực tiếp:", e);
                    }
                }

                const epubBook = window.ePub(epubInput);
                epubBookRef.current = epubBook;

                const withTimeout = (promise, ms, message) => Promise.race([
                    promise,
                    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
                ]);

                // Chờ đợi spine, manifest, metadata giải nén và nạp đầy đủ vào RAM trước khi hiển thị
                await withTimeout(epubBook.ready, 12000, 'Tệp EPUB bị lỗi cấu trúc hoặc phản hồi quá chậm.');
                if (isCancelled) return;

                let retries = 0;
                let viewerEl = epubViewerRef.current || document.getElementById('halm-epub-viewer');
                while (!viewerEl && retries < 60) {
                    await new Promise(r => setTimeout(r, 40));
                    viewerEl = epubViewerRef.current || document.getElementById('halm-epub-viewer');
                    retries++;
                    if (isCancelled) return;
                }

                if (!viewerEl) {
                    throw new Error("Không tìm thấy khung hiển thị EPUB.");
                }

                viewerEl.innerHTML = '';
                const rendition = epubBook.renderTo(viewerEl, {
                    width: '100%',
                    height: '100%',
                    // Mỗi mục trong bản EPUB đọc thử là một trang có thể cuộn.
                    flow: previewLimit ? 'scrolled-doc' : 'paginated',
                    spread: 'none',
                    allowScriptedContent: true
                });
                renditionRef.current = rendition;

                rendition.hooks.content.register((contents) => {
                    applyStylesToContents(contents, paperTheme, fontFamily, fontSize, lineHeight);
                    try {
                        const cWin = contents.window;
                        const cDoc = contents.document || contents.content?.document;
                        const emitShield = (message) => {
                            window.dispatchEvent(new CustomEvent('halm-drm-shield', { detail: { message } }));
                        };
                        const handleIframeKeyDown = (e) => {
                            const key = (e.key || '').toLowerCase();
                            if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
                                e.preventDefault();
                                emitShield('🔒 Phát hiện thao tác PrintScreen! Bản quyền số sách được bảo vệ.');
                                return false;
                            }
                            if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'a', 'p', 's', 'u'].includes(key)) {
                                e.preventDefault();
                                const msg = key === 'p'
                                    ? '🔒 Chức năng in tài liệu bị vô hiệu hóa để bảo vệ bản quyền tác giả.'
                                    : key === 's'
                                        ? '🔒 Không thể tải bản sao trang sách trực tiếp.'
                                        : '🔒 Sao chép nội dung (Ctrl+C) bị chặn để bảo vệ bản quyền số.';
                                emitShield(msg);
                                return false;
                            }
                            if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['s', 'i', 'j', 'c', '3', '4', '5'].includes(key)) {
                                e.preventDefault();
                                emitShield('🔒 Phím tắt chụp màn hình hoặc kiểm tra mã nguồn đã bị chặn.');
                                return false;
                            }
                            if (e.key === 'F12' || e.keyCode === 123) {
                                e.preventDefault();
                                emitShield('🔒 Công cụ nhà phát triển bị hạn chế trong trình đọc bản quyền.');
                                return false;
                            }
                        };
                        const handleIframeKeyUp = (e) => {
                            if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
                                emitShield('🔒 Bản quyền số: Vui lòng không chụp ảnh màn hình trang sách.');
                            }
                        };
                        const handleIframeCopy = (e) => {
                            e.preventDefault();
                            if (e.clipboardData) {
                                try { e.clipboardData.setData('text/plain', ''); } catch {}
                            }
                            emitShield('🔒 Sao chép nội dung sách bị vô hiệu hóa để bảo vệ bản quyền số.');
                        };
                        const handleIframeContextMenu = (e) => {
                            e.preventDefault();
                        };
                        if (cWin) {
                            cWin.addEventListener('keydown', handleIframeKeyDown, true);
                            cWin.addEventListener('keyup', handleIframeKeyUp, true);
                            cWin.addEventListener('copy', handleIframeCopy, true);
                            cWin.addEventListener('cut', handleIframeCopy, true);
                        }
                        if (cDoc) {
                            cDoc.addEventListener('contextmenu', handleIframeContextMenu, true);
                            cDoc.addEventListener('copy', handleIframeCopy, true);
                            cDoc.addEventListener('cut', handleIframeCopy, true);
                        }
                    } catch {}
                });

                applyEpubStyling(rendition, paperTheme, fontFamily, fontSize);

                const previewPages = previewLimit && trialPageCount(previewLimit, epubBook.spine.length);
                if (continuation?.format === 'EPUB' && previewPages) resumePageNumber = continuation.page;
                const start = previewPages && resumePageNumber > 1 && resumePageNumber <= previewPages ? resumePageNumber : 1;
                const trialCfi = !previewPages && continuation?.format === 'EPUB'
                    ? await findTrialEpubLocation(epubBook, continuation.anchor, () => isCancelled) : null;
                if (isCancelled) return;
                await withTimeout(rendition.display(previewPages ? start - 1 : trialCfi || undefined), 12000, 'Không thể hiển thị nội dung chương EPUB.');
                if (isCancelled) return;

                setCurrentPage(start);
                setIsLoading(false);

                if (previewPages) {
                    setNumPages(previewPages);
                    setPageOutline([]);
                    rendition.on('relocated', location => {
                        if (!isCancelled && Number.isInteger(location.start?.index)) {
                            setCurrentPage(Math.min(previewPages, location.start.index + 1));
                        }
                    });
                } else {
                    // Mục lục sách EPUB
                    epubBook.loaded.navigation.then((nav) => {
                        if (!isCancelled && nav?.toc && Array.isArray(nav.toc) && nav.toc.length > 0) {
                            setPageOutline(nav.toc.map((item) => ({
                                title: item.label ? item.label.trim() : 'Mục',
                                dest: item.href
                            })));
                        }
                    }).catch(() => {});

                    // Sinh locations để tính số trang và khôi phục tiến độ đọc
                    epubBook.locations.generate(1024).then(() => {
                        if (!isCancelled && epubBook.locations) {
                            const total = epubBook.locations.total || 1;
                            setNumPages(total);
                        if (trialCfi) {
                            const page = epubBook.locations.locationFromCfi(trialCfi) + 1;
                            setCurrentPage(Math.min(total, Math.max(1, page)));
                        } else if (resumePageNumber > 1 && resumePageNumber <= total) {
                                const cfi = epubBook.locations.cfiFromPercentage((resumePageNumber - 1) / total);
                                if (cfi && renditionRef.current) {
                                    renditionRef.current.display(cfi);
                                    setCurrentPage(resumePageNumber);
                                    showToast(`Chào mừng trở lại! Đang tiếp tục tại trang ${resumePageNumber}/${total}`);
                                }
                            }
                        }
                    }).catch(() => {
                        if (!isCancelled) setNumPages(30);
                    });

                    rendition.on('relocated', (location) => {
                        if (!isCancelled && epubBook.locations && epubBook.locations.total) {
                            const percent = epubBook.locations.percentageFromCfi(location.start.cfi);
                            const page = Math.max(1, Math.floor(percent * epubBook.locations.total) + 1);
                            setCurrentPage(page);
                        }
                    });
                }

                rendition.on('selected', (cfiRange, contents) => {
                    try {
                        const selection = contents.window.getSelection();
                        const text = selection ? selection.toString().trim() : '';
                        if (text.length >= 3) {
                            selectedCfiRangeRef.current = cfiRange;
                            setSelectedQuoteText(text);
                            let top = Math.max(65, window.innerHeight / 2 - 45);
                            let left = Math.max(16, window.innerWidth / 2 - 80);
                            try {
                                if (selection.rangeCount > 0) {
                                    const rangeRect = selection.getRangeAt(0).getBoundingClientRect();
                                    const iframeEl = epubViewerRef.current?.querySelector('iframe');
                                    const iframeRect = iframeEl ? iframeEl.getBoundingClientRect() : { top: 0, left: 0 };
                                    top = Math.max(65, iframeRect.top + rangeRect.top - 48);
                                    left = Math.min(
                                        Math.max(12, window.innerWidth - 210),
                                        Math.max(12, iframeRect.left + rangeRect.left + rangeRect.width / 2 - 90)
                                    );
                                }
                            } catch {}
                            setFloatingBtnPos({
                                top,
                                left,
                                selectedText: text,
                                cfiRange
                            });
                        } else {
                            selectedCfiRangeRef.current = null;
                            setFloatingBtnPos(null);
                        }
                    } catch {}
                });
            } catch (err) {
                if (isCancelled) return;
                console.error("Lỗi khởi tạo sách EPUB:", err);

                setIsLoading(false);
                setErrorMessage("Không thể hiển thị nội dung sách EPUB. Vui lòng kiểm tra lại tính hợp lệ của tệp.");
            }
        };

        const renderPdfDoc = async (arrayBuffer, url) => {
            try {
                const pdfjs = await loadPdfLibrary();
                if (isCancelled) return;

                let pdfData = null;
                if (arrayBuffer instanceof Uint8Array) {
                    pdfData = arrayBuffer;
                } else if (arrayBuffer instanceof ArrayBuffer) {
                    pdfData = new Uint8Array(arrayBuffer);
                } else if (arrayBuffer && arrayBuffer.buffer instanceof ArrayBuffer) {
                    pdfData = new Uint8Array(arrayBuffer.buffer, arrayBuffer.byteOffset, arrayBuffer.byteLength);
                }

                const source = pdfData ? { data: pdfData } : url ? { url, withCredentials: false } : null;
                const loadingTask = source && pdfjs.getDocument(pdfOptions(source));

                if (!loadingTask) {
                    throw new Error("Không có dữ liệu tệp PDF để hiển thị.");
                }

                const loadedPdf = await loadingTask.promise;
                if (isCancelled) return;

                setPdfDoc(loadedPdf);
                const pageCount = previewLimit ? trialPageCount(previewLimit, loadedPdf.numPages) : loadedPdf.numPages;
                setNumPages(pageCount);
                if (continuation) resumePageNumber = trialPdfPage(continuation, pageCount, Boolean(previewLimit));
                const startPage = (resumePageNumber > 1 && resumePageNumber <= pageCount) ? resumePageNumber : 1;
                setCurrentPage(startPage);
                if (startPage > 1) {
                    showToast(`Chào mừng trở lại! Đang tiếp tục tại trang ${startPage}/${pageCount}`);
                }
                setIsLoading(false);

                try {
                    if (!currentBook?.tableOfContents) {
                        const outline = await loadedPdf.getOutline();
                        if (!isCancelled && Array.isArray(outline) && outline.length > 0) {
                            setPageOutline(outline);
                        }
                    }
                } catch {}
            } catch (err) {
                if (isCancelled) return;
                console.error("Lỗi khởi tạo PDF:", err);


                setIsLoading(false);
                setErrorMessage("Không thể hiển thị tệp PDF. Tệp có thể đã bị hỏng hoặc chưa được tải lên đầy đủ.");
            }
        };

        loadAndRenderBook().catch(error => {
            if (!isCancelled) {
                setIsLoading(false);
                setErrorMessage(error?.message || 'Không thể mở file sách. Vui lòng thử lại hoặc liên hệ hỗ trợ.');
            }
        });

        return () => {
            isCancelled = true;
            choice.abort();
            if (renditionRef.current) {
                try { renditionRef.current.destroy(); } catch {}
                renditionRef.current = null;
            }
            if (epubBookRef.current) {
                try { epubBookRef.current.destroy(); } catch {}
                epubBookRef.current = null;
            }
            if (renderTaskRef.current) {
                try { renderTaskRef.current.cancel(); } catch {}
                renderTaskRef.current = null;
            }
        };
    }, [bookId, applyEpubStyling, ownerId, isAdminLoggedIn, takeTransfer, accessChange]);

    const applyPdfTextHighlights = useCallback((layerEl, pageNum, notesList) => {
        if (!layerEl) return;
        const spans = Array.from(layerEl.querySelectorAll('span'));
        if (spans.length === 0) return;
        spans.forEach((sp) => sp.classList.remove('halm-pdf-highlight'));

        const pageQuotes = (notesList || [])
            .filter((n) => Number(n.pageNumber) === Number(pageNum))
            .map((n) => (n.selectedText || '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length >= 3);
        if (pageQuotes.length === 0) return;

        let fullText = '';
        const spanRanges = [];
        for (const sp of spans) {
            const raw = (sp.textContent || '').replace(/\s+/g, ' ').trim();
            if (!raw) continue;
            if (fullText.length > 0) fullText += ' ';
            const start = fullText.length;
            fullText += raw;
            spanRanges.push({ sp, start, end: fullText.length });
        }

        const lowerFull = fullText.toLowerCase();
        for (const quote of pageQuotes) {
            const needle = quote.toLowerCase();
            let searchFrom = 0;
            while (searchFrom < lowerFull.length) {
                const idx = lowerFull.indexOf(needle, searchFrom);
                if (idx === -1) break;
                const matchEnd = idx + needle.length;
                for (const item of spanRanges) {
                    if (item.end > idx && item.start < matchEnd) {
                        item.sp.classList.add('halm-pdf-highlight');
                    }
                }
                searchFrom = matchEnd;
            }
        }
    }, []);

    // 3. Render Canvas (Trang in PDF gốc) + Selectable Text Layer
    const renderCanvasPage = useCallback(async (pageNum) => {
        if (!pdfDoc) return;
        let canvas = canvasRef.current;
        if (!canvas) {
            for (let i = 0; i < 20; i++) {
                await new Promise(r => setTimeout(r, 30));
                canvas = canvasRef.current;
                if (canvas) break;
            }
        }
        if (!canvas) return;

        try {
            setIsRendering(true);
            if (textLayerTaskRef.current) {
                try { textLayerTaskRef.current.cancel(); } catch {}
                textLayerTaskRef.current = null;
            }
            if (renderTaskRef.current) {
                try {
                    renderTaskRef.current.cancel();
                    await renderTaskRef.current.promise.catch(() => {});
                } catch {}
                renderTaskRef.current = null;
            }

            const page = await pdfDoc.getPage(pageNum);
            const activeCanvas = canvasRef.current;
            if (!activeCanvas) return;

            const context = activeCanvas.getContext('2d');
            const unscaledViewport = page.getViewport({ scale: 1.0 });

            const container = canvasViewportRef.current || activeCanvas.parentElement?.parentElement || activeCanvas.parentElement;
            const containerW = container && container.clientWidth > 0 ? container.clientWidth - 40 : window.innerWidth * 0.8;
            const containerH = container && container.clientHeight > 0 ? container.clientHeight - 40 : window.innerHeight * 0.82;

            const baseScale = Math.min(containerW / unscaledViewport.width, containerH / unscaledViewport.height);
            const finalScale = (baseScale > 0 ? baseScale : 1.0) * zoomLevel;

            const viewport = page.getViewport({ scale: finalScale });
            const outputScale = window.devicePixelRatio || 1;

            activeCanvas.width = Math.floor(viewport.width * outputScale);
            activeCanvas.height = Math.floor(viewport.height * outputScale);
            activeCanvas.style.width = Math.floor(viewport.width) + 'px';
            activeCanvas.style.height = Math.floor(viewport.height) + 'px';

            context.clearRect(0, 0, activeCanvas.width, activeCanvas.height);

            const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;

            const renderContext = {
                canvasContext: context,
                transform,
                viewport,
            };

            const renderTask = page.render(renderContext);
            renderTaskRef.current = renderTask;
            await renderTask.promise;
            renderTaskRef.current = null;

            // Render transparent selectable text layer over canvas so Bôi đậm & Ghi chú work in Trang In mode too
            const layerEl = textLayerRef.current;
            if (layerEl) {
                layerEl.innerHTML = '';
                layerEl.style.width = Math.floor(viewport.width) + 'px';
                layerEl.style.height = Math.floor(viewport.height) + 'px';
                layerEl.style.setProperty('--total-scale-factor', String(viewport.scale * (page.userUnit || 1)));
                try {
                    const { TextLayer } = await loadPdfLibrary();
                    const textLayerTask = new TextLayer({
                        textContentSource: page.streamTextContent(),
                        container: layerEl,
                        viewport,
                    });
                    textLayerTaskRef.current = textLayerTask;
                    await textLayerTask.render();
                    textLayerTaskRef.current = null;
                    applyPdfTextHighlights(layerEl, pageNum, notesRef.current);
                } catch (tlErr) {
                    if (tlErr?.name !== 'AbortException') {
                        console.warn('Không thể render text layer PDF:', tlErr);
                    }
                }
            }

            setIsRendering(false);
        } catch (err) {
            if (err?.name !== 'RenderingCancelledException') {
                console.error("Lỗi render canvas PDF:", err);
            }
            setIsRendering(false);
        }
    }, [pdfDoc, zoomLevel, applyPdfTextHighlights]);

    // Sync PDF text-layer highlights when notes change without re-rendering canvas
    useEffect(() => {
        if (readMode === 'canvas' && textLayerRef.current) {
            applyPdfTextHighlights(textLayerRef.current, currentPage, notes);
        }
    }, [notes, currentPage, readMode, applyPdfTextHighlights]);

    // Always render canvas when on canvas mode OR when text mode needs fallback
    useEffect(() => {
        if (pdfDoc && (readMode === 'canvas' || !currentPageText)) {
            renderCanvasPage(currentPage);
        }
    }, [currentPage, pdfDoc, zoomLevel, readMode, currentPageText, renderCanvasPage]);

    // Tự động lưu tiến độ đọc sách thời gian thực lên Server & LocalStorage
    useEffect(() => {
        if (!targetId || (!contentVersion && !isPersonalBookId) || numPages <= 0 || currentPage < 1 || isTrialMode) return;
        let active = true;
        const timer = setTimeout(() => {
            if (!ownerId || getReaderOwner() !== ownerId) return;
            const percentage = Math.min(100, (currentPage / numPages) * 100);
            if (!isPersonalBookId) void updateReadingProgress(targetId, {
                currentPage,
                readingPercentage: percentage,
                totalPages: numPages,
                contentVersion
            }).then(progress => {
                if (active && progress?.contentChanged) {
                    setReadingSession(null);
                    setErrorMessage('Nội dung sách đã được cập nhật. Vui lòng mở lại sách.');
                }
            });
            try {
                const key = isPersonalBookId ? `halm_reading_progress_${targetId}` : readerProgressKey(ownerId, targetId);
                localStorage.setItem(key, JSON.stringify({
                    currentPage,
                    readingPercentage: percentage,
                    updatedAt: new Date().toISOString()
                }));
            } catch {}
        }, 1200);
        return () => { active = false; clearTimeout(timer); };
    }, [currentPage, numPages, targetId, isTrialMode, contentVersion, isPersonalBookId, ownerId]);

    // 4. Extract Text for Text Mode
    useEffect(() => {
        if (!pdfDoc) return;

        let isCancelled = false;

        const extractText = async () => {
            try {
                const page = await pdfDoc.getPage(currentPage);
                const textContent = await page.getTextContent();

                let lastY = null;
                let fullText = '';

                for (const item of textContent.items) {
                    if (!item.str) continue;
                    if (lastY !== null && Math.abs(item.transform[5] - lastY) > 8) {
                        fullText += '\n\n';
                    } else if (lastY !== null && !fullText.endsWith(' ') && !item.str.startsWith(' ')) {
                        fullText += ' ';
                    }
                    fullText += item.str;
                    lastY = item.transform[5];
                }

                if (!isCancelled) {
                    setCurrentPageText(fullText.trim());
                    setTextSubPageIndex(0);
                }
            } catch (err) {
                console.error("Lỗi bóc tách text:", err);
            }
        };

        extractText();

        return () => {
            isCancelled = true;
        };
    }, [pdfDoc, currentPage]);

    // 5. Reflow Column Calculation
    const COLUMN_GAP = 48;
    const recalculateReflowPages = useCallback(() => {
        if (readMode !== 'text' || !textContainerRef.current || !textViewportRef.current) return;

        const viewport = textViewportRef.current;
        const container = textContainerRef.current;

        const width = Math.floor(viewport.clientWidth);
        if (width <= 0) return;

        setColumnWidth(width);

        const scrollW = container.scrollWidth;
        const total = Math.max(1, Math.round((scrollW + COLUMN_GAP) / (width + COLUMN_GAP)));

        setTotalSubPages(total);
        setTextSubPageIndex(prev => Math.min(prev, Math.max(0, total - 1)));
    }, [readMode]);

    useEffect(() => {
        const timer = setTimeout(recalculateReflowPages, 80);
        window.addEventListener('resize', recalculateReflowPages);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('resize', recalculateReflowPages);
        };
    }, [currentPageText, fontSize, lineHeight, fontFamily, contentWidth, textAlign, recalculateReflowPages]);

    // Lắng nghe thay đổi kích thước khung nhìn thực tế để chia cột chính xác 100%
    useEffect(() => {
        if (!textViewportRef.current) return;
        const observer = new ResizeObserver(() => {
            recalculateReflowPages();
        });
        observer.observe(textViewportRef.current);
        return () => observer.disconnect();
    }, [readMode, recalculateReflowPages]);

    // 6. Navigation Logic with Sub-page & EPUB Support
    const changePage = (delta) => {
        if (readMode === 'epub' && renditionRef.current) {
            if (delta > 0 && isTrialMode && currentPage >= maxTrialPages) {
                setIsTrialModalOpen(true);
                showToast("Bạn đã đọc đến trang cuối của bản đọc thử!");
                return;
            }
            if (isTrialMode) {
                renditionRef.current.display(Math.max(0, currentPage + delta - 1));
            } else if (delta > 0) {
                renditionRef.current.next();
            } else {
                renditionRef.current.prev();
            }
            return;
        }

        if (readMode === 'text' && currentPageText) {
            if (delta > 0) {
                if (textSubPageIndex < totalSubPages - 1) {
                    setTextSubPageIndex(prev => prev + 1);
                    return;
                }
                // Giới hạn trang ở chế độ đọc thử
                if (isTrialMode && currentPage >= maxTrialPages) {
                    setIsTrialModalOpen(true);
                    showToast("Bạn đã đọc đến trang cuối của bản đọc thử!");
                    return;
                }
                if (currentPage < numPages) {
                    setCurrentPage(p => p + 1);
                    setTextSubPageIndex(0);
                }
            } else {
                if (textSubPageIndex > 0) {
                    setTextSubPageIndex(prev => prev - 1);
                    return;
                }
                if (currentPage > 1) {
                    setCurrentPage(p => p - 1);
                    setTextSubPageIndex(0);
                }
            }
        } else {
            if (delta > 0) {
                // Giới hạn trang ở chế độ đọc thử
                if (isTrialMode && currentPage >= maxTrialPages) {
                    setIsTrialModalOpen(true);
                    showToast("Bạn đã đọc đến trang cuối của bản đọc thử!");
                    return;
                }
                const next = currentPage + delta;
                if (next >= 1 && next <= numPages) {
                    setCurrentPage(next);
                }
            } else {
                const next = currentPage + delta;
                if (next >= 1) {
                    setCurrentPage(next);
                }
            }
        }
    };

    // Keyboard navigation
    const changePageRef = useRef(changePage);
    changePageRef.current = changePage;

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
                e.preventDefault();
                changePageRef.current(1);
            }
            if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
                e.preventDefault();
                changePageRef.current(-1);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    // Text selection & highlight (supports both Text Reflow mode and PDF Canvas Text Layer)
    const handleMouseUpText = useCallback(() => {
        if (readMode === 'epub') return;
        const selection = window.getSelection();
        const text = selection ? selection.toString().replace(/\s+/g, ' ').trim() : '';

        if (text.length >= 3 && (textViewportRef.current || textLayerRef.current)) {
            try {
                const anchor = selection.anchorNode;
                const insideReader = (textViewportRef.current && anchor && textViewportRef.current.contains(anchor))
                    || (textLayerRef.current && anchor && textLayerRef.current.contains(anchor));
                if (!insideReader) return;
                const range = selection.getRangeAt(0);
                const rect = range.getBoundingClientRect();
                setFloatingBtnPos({
                    top: Math.max(65, rect.top - 48),
                    left: Math.min(Math.max(12, window.innerWidth - 210), Math.max(12, rect.left + rect.width / 2 - 85)),
                    selectedText: text,
                });
            } catch {
                setFloatingBtnPos(null);
            }
        } else {
            setFloatingBtnPos(null);
        }
    }, [readMode]);

    useEffect(() => {
        if (readMode !== 'text' && readMode !== 'canvas') return;
        const onDocMouseUp = () => {
            setTimeout(() => handleMouseUpText(), 10);
        };
        document.addEventListener('mouseup', onDocMouseUp);
        return () => document.removeEventListener('mouseup', onDocMouseUp);
    }, [readMode, handleMouseUpText]);

    useEffect(() => {
        const annotations = renditionRef.current?.annotations;
        if (readMode !== 'epub' || isLoading || !annotations) return;
        const ranges = [...new Set(notes.map(note => note.cfi).filter(Boolean))];
        ranges.forEach(cfi => {
            try { annotations.add('highlight', cfi, {}, undefined, 'halm-epub-hl', { fill: '#FBBF24', 'fill-opacity': '0.35' }); } catch {}
        });
        return () => ranges.forEach(cfi => { try { annotations.remove(cfi, 'highlight'); } catch {} });
    }, [notes, readMode, isLoading]);

    const persistNote = async (note) => {
        try {
            let saved = note;
            if (!isPersonalBookId) {
                const { data } = await createReaderNote(ownerId, targetId, note);
                if (!data?.noteId && !data?.id) throw new Error('Máy chủ chưa xác nhận ghi chú.');
                saved = { ...note, ...data, id: data.noteId || data.id };
            }
            if (getReaderOwner() !== ownerId) return false;
            setNotes(prev => [saved, ...prev]);
            if (!isPersonalBookId) showToast('Đã lưu ghi chú của bạn!');
            return true;
        } catch (error) {
            if (error?.response?.status === 403) {
                refreshNotes();
                setIsTrialModalOpen(true);
                return false;
            }
            if (getReaderOwner() === ownerId) showToast('Chưa lưu được ghi chú. Vui lòng thử lại.');
            return false;
        }
    };

    // Đánh dấu & bôi đậm trực tiếp (1-click Instant Highlight & Bold)
    const handleQuickHighlight = async (textToHighlight) => {
        if (!requireNoteOwner()) return;
        const text = (textToHighlight || floatingBtnPos?.selectedText || '').trim();
        if (!text) return;
        const cfiRange = floatingBtnPos?.cfiRange || selectedCfiRangeRef.current || null;
        const targetId = bookId || (book ? (book.book_id || book.id) : '');
        const localId = `note_${Date.now()}`;
        const newNote = {
            id: localId,
            bookId: targetId || 'default',
            pageNumber: currentPage,
            subPage: textSubPageIndex + 1,
            cfi: cfiRange || undefined,
            selectedText: text,
            personalNote: 'Đoạn văn tâm đắc đã đánh dấu',
            isHighlight: true,
            createdAt: new Date().toLocaleDateString('vi-VN', {
                hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
            }),
        };

        if (!await persistNote(newNote)) return;
        selectedCfiRangeRef.current = null;
        setFloatingBtnPos(null);
        if (window.getSelection) {
            window.getSelection().removeAllRanges();
        }
        try {
            const epubIframe = epubViewerRef.current?.querySelector('iframe');
            epubIframe?.contentWindow?.getSelection()?.removeAllRanges();
        } catch {}
        if (isPersonalBookId) showToast("Đã bôi đậm đoạn văn & lưu vào sổ tay!");

    };

    const handleSaveNote = async () => {
        if (!requireNoteOwner()) return;
        if (!selectedQuoteText) return;
        const cfiRange = selectedCfiRangeRef.current || floatingBtnPos?.cfiRange || null;
        const targetId = bookId || (book ? (book.book_id || book.id) : '');
        const localId = `note_${Date.now()}`;
        const newNote = {
            id: localId,
            bookId: targetId || 'default',
            pageNumber: currentPage,
            subPage: textSubPageIndex + 1,
            cfi: cfiRange || undefined,
            selectedText: selectedQuoteText,
            personalNote: noteDraftText.trim(),
            createdAt: new Date().toLocaleDateString('vi-VN', {
                hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
            }),
        };

        if (!await persistNote(newNote)) return;
        selectedCfiRangeRef.current = null;
        setIsNoteModalOpen(false);
        setNoteDraftText("");
        setSelectedQuoteText("");
        setFloatingBtnPos(null);
        if (window.getSelection) {
            window.getSelection().removeAllRanges();
        }
        try {
            const epubIframe = epubViewerRef.current?.querySelector('iframe');
            epubIframe?.contentWindow?.getSelection()?.removeAllRanges();
        } catch {}
        if (isPersonalBookId) showToast("Đã bôi đậm trích dẫn & lưu ghi chú!");

    };

    const handleDeleteNote = async (noteId, e) => {
        e.stopPropagation();
        if (!requireNoteOwner()) return;
        try {
            if (!isPersonalBookId) await deleteReaderNote(ownerId, noteId);
            if (getReaderOwner() !== ownerId) return;
            const note = notes.find(n => n.id === noteId || n.noteId === noteId);
            if (note?.cfi) {
                try { renditionRef.current?.annotations?.remove(note.cfi, 'highlight'); } catch {}
            }
            setNotes(prev => prev.filter(n => n.id !== noteId && n.noteId !== noteId));
            showToast('Đã xóa ghi chú.');
        } catch (error) {
            if (error?.response?.status === 403) refreshNotes();
            showToast('Chưa xóa được ghi chú. Vui lòng thử lại.');
        }
    };

    const handleJumpToNote = (note) => {
        if (!note) return;
        const pageNum = parseInt(note.pageNumber, 10);
        if (!isNaN(pageNum) && pageNum > 0) {
            if (isTrialMode && pageNum > maxTrialPages) {
                setIsTrialModalOpen(true);
                return;
            }
            setCurrentPage(pageNum);
            if (note.subPage) {
                setTextSubPageIndex(Math.max(0, parseInt(note.subPage, 10) - 1));
            } else {
                setTextSubPageIndex(0);
            }
            if (readMode === 'epub' && renditionRef.current) {
                if (isTrialMode) {
                    renditionRef.current.display(pageNum - 1);
                } else if (note.cfi) {
                    renditionRef.current.display(note.cfi);
                } else {
                    renditionRef.current.display(pageNum);
                }
            }
        }
        setIsTocOpen(false);
        showToast(`Đã lật đến Trang ${note.pageNumber}`);
    };

    // Render văn bản kèm bôi đậm (bold) & highlight cho các đoạn trích dẫn đã đánh dấu
    const renderParagraphWithHighlights = (para, pIdx) => {
        const paragraphStyle = {
            textAlign: 'justify',
            textJustify: 'inter-word',
            hyphens: 'auto',
            overflowWrap: 'break-word',
            wordBreak: 'break-word',
            orphans: 2,
            widows: 2,
        };

        const pageNotes = notes.filter(n => Number(n.pageNumber) === Number(currentPage));
        if (!pageNotes || pageNotes.length === 0) {
            return (
                <p key={pIdx} className="mb-4 leading-relaxed indent-6 select-text" style={paragraphStyle}>
                    {para}
                </p>
            );
        }

        const validQuotes = pageNotes
            .map(n => (n.selectedText || '').trim())
            .filter(t => t.length >= 2 && para.includes(t))
            .sort((a, b) => b.length - a.length);

        if (validQuotes.length === 0) {
            return (
                <p key={pIdx} className="mb-4 leading-relaxed indent-6 select-text" style={paragraphStyle}>
                    {para}
                </p>
            );
        }

        const escaped = validQuotes.map(q => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const regex = new RegExp(`(${escaped.join('|')})`, 'g');
        const parts = para.split(regex);

        return (
            <p key={pIdx} className="mb-4 leading-relaxed indent-6 select-text" style={paragraphStyle}>
                {parts.map((part, idx) => {
                    const matchedNote = pageNotes.find(n => (n.selectedText || '').trim() === part);
                    if (matchedNote) {
                        return (
                            <mark
                                key={idx}
                                className="bg-amber-300/80 dark:bg-amber-400/35 text-amber-950 dark:text-[#EDE9DF] font-bold rounded px-1.5 py-0.5 border-b-2 border-amber-600 dark:border-amber-400 cursor-pointer hover:bg-amber-400 dark:hover:bg-amber-400/50 transition-colors shadow-2xs select-text"
                                title={`Đoạn trích đã bôi đậm (Trang ${currentPage})${matchedNote.personalNote ? `: "${matchedNote.personalNote}"` : ''} - Nhấp để xem sổ tay`}
                                onClick={() => {
                                    setActiveTocTab('note');
                                    setIsTocOpen(true);
                                }}
                            >
                                {part}
                            </mark>
                        );
                    }
                    return part;
                })}
            </p>
        );
    };

    // Font adjustment
    const adjustFontSize = (delta) => {
        setFontSize(prev => {
            const next = prev + delta;
            if (next >= 14 && next <= 40) {
                showToast(`Cỡ chữ: ${next}px (Chữ tự tràn sang trang sau)`);
                return next;
            }
            return prev;
        });
    };

    // Fullscreen toggle
    const toggleFullScreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch((err) => {
                showToast(`Không thể bật toàn màn hình: ${err.message}`);
            });
        } else {
            document.exitFullscreen();
        }
    };

    // Audio Player phát nhạc nền đọc sách (Lofi, Mưa, Không gian đọc)
    const toggleMusic = (trackIdx = null) => {
        if (!audioRef.current) return;

        // Nhấp vào một track cụ thể từ danh sách
        if (trackIdx !== null && typeof trackIdx === 'number') {
            const target = playlist[trackIdx];
            if (target) {
                if (currentTrackIndex === trackIdx && isPlayingMusic) {
                    audioRef.current.pause();
                    setIsPlayingMusic(false);
                    showToast(`Đã tạm dừng: ${target.title}`);
                    return;
                }
                setCurrentTrackIndex(trackIdx);
                audioRef.current.src = target.src;
                audioRef.current.currentTime = 0;
                audioRef.current.play().then(() => {
                    setIsPlayingMusic(true);
                    showToast(`Đang phát: ${target.title}`);
                }).catch(() => {
                    showToast("Vui lòng nhấp vào trang trước để trình duyệt cho phép phát âm thanh.");
                });
                return;
            }
        }

        // Bật / Tắt bài hiện tại
        if (isPlayingMusic) {
            audioRef.current.pause();
            setIsPlayingMusic(false);
            showToast("Đã tạm dừng nhạc nền.");
        } else {
            const target = playlist[currentTrackIndex] || playlist[0];
            const currentSrc = audioRef.current.getAttribute('src');
            if (!currentSrc || currentSrc !== target.src) {
                audioRef.current.src = target.src;
            }
            audioRef.current.play().then(() => {
                setIsPlayingMusic(true);
                showToast(`Đang phát: ${target.title}`);
            }).catch(() => {
                showToast("Vui lòng nhấp vào trang trước để trình duyệt cho phép phát âm thanh.");
            });
        }
    };

    const handleNextTrack = () => {
        const nextIdx = (currentTrackIndex + 1) % playlist.length;
        toggleMusic(nextIdx);
    };

    const handlePrevTrack = () => {
        const prevIdx = (currentTrackIndex - 1 + playlist.length) % playlist.length;
        toggleMusic(prevIdx);
    };

    const handleVolumeChange = (newVol) => {
        const val = Math.max(0, Math.min(1, newVol));
        setVolume(val);
        if (audioRef.current) {
            audioRef.current.volume = val;
        }
    };

    // Tải lên tệp âm thanh cá nhân và lưu vĩnh viễn theo ID khách hàng trên máy chủ
    const handleUploadCustomMusic = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!isTokenValid()) {
            openAuthModal({
                mode: 'login',
                message: 'Vui lòng đăng nhập tài khoản để lưu trữ nhạc nền cá nhân vào hồ sơ của bạn!'
            });
            showToast("Vui lòng đăng nhập để lưu bài hát cá nhân!");
            if (e.target) e.target.value = '';
            return;
        }

        if (file.size > 35 * 1024 * 1024) {
            showToast("Dung lượng tệp âm thanh tối đa 35MB!");
            if (e.target) e.target.value = '';
            return;
        }

        setIsUploadingMusic(true);
        showToast(`Đang tải lên bài hát: ${file.name}...`);
        try {
            const savedDto = await uploadCustomerMusic(file);
            if (savedDto && savedDto.id) {
                const newTrack = {
                    id: savedDto.id,
                    title: savedDto.title,
                    subtitle: 'Nhạc cá nhân đã lưu',
                    src: normalizeAssetUrl(savedDto.fileUrl),
                    icon: 'ph-music-note',
                    isCustom: true,
                    originalFilename: savedDto.originalFilename,
                    fileSize: savedDto.fileSize
                };
                setCustomTracks(prev => [newTrack, ...prev.filter(t => t.id !== newTrack.id)]);
                const newIndex = DEFAULT_PLAYLIST.length;
                setCurrentTrackIndex(newIndex);
                if (audioRef.current) {
                    audioRef.current.src = newTrack.src;
                    audioRef.current.play().then(() => {
                        setIsPlayingMusic(true);
                    }).catch(() => {});
                }
                showToast(`Đã lưu thành công vào tài khoản: ${newTrack.title}`);
            }
        } catch (err) {
            console.error("Lỗi upload nhạc:", err);
            showToast(err.response?.data?.message || "Không thể tải lên tệp âm thanh. Vui lòng thử lại!");
        } finally {
            setIsUploadingMusic(false);
            if (e.target) e.target.value = '';
        }
    };

    // Xóa bài hát cá nhân khỏi tài khoản khách hàng trên máy chủ
    const handleDeleteCustomMusic = async (track, e) => {
        e.stopPropagation();
        try {
            await deleteCustomerMusic(track.id);
            setCustomTracks(prev => prev.filter(t => t.id !== track.id));
            showToast(`Đã xóa bài hát: ${track.title}`);
            if (currentTrack?.id === track.id) {
                if (audioRef.current) {
                    audioRef.current.pause();
                    setIsPlayingMusic(false);
                }
                setCurrentTrackIndex(0);
            }
        } catch (err) {
            showToast("Không thể xóa bài hát!");
        }
    };

    const readerTitle = book?.bookName || book?.title || 'Không Gian Đọc Sách';

    return (
        <>
            <style>{pageStyles}</style>
            <div className="halm-reader-root fixed inset-0 z-50 flex flex-col selection:bg-amber-200 overflow-hidden select-none bg-[#FAF7F2] dark:bg-[#111210]">

                {/* Fullscreen hover zone */}
                <div id="headerHoverZone" className="fixed top-0 inset-x-0 h-16 hidden"></div>

                {/* HALM Signature Header matching TrangChu / ChiTietSach */}
                <header id="mainHeader" className="w-full halm-reader-header px-3 sm:px-6 py-2 sticky top-0 z-50 flex items-center justify-between transition-all duration-300 h-[56px] gap-2">

                    {/* Left Controls: Back, TOC, Book Title */}
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        <button 
                            type="button"
                            onClick={() => {
                                document.body.style.overflow = '';
                                document.body.style.position = '';
                                document.body.style.width = '';
                                document.body.style.height = '';
                                document.documentElement.style.overflow = '';
                                document.documentElement.style.height = '';
                                if (window.history.length > 1) {
                                    navigate(-1);
                                } else {
                                    navigate('/tusachcn');
                                }
                            }} 
                            className="w-9 h-9 rounded-xl flex items-center justify-center halm-header-btn shrink-0 cursor-pointer" 
                            title="Quay lại"
                        >
                            <i className="ph-bold ph-arrow-left text-base text-[#D4AF37]"></i>
                        </button>


                        <button 
                            type="button"
                            onClick={() => { setIsTocOpen(!isTocOpen); setIsAaOpen(false); setIsAudioOpen(false); }} 
                            className="w-9 h-9 rounded-xl flex items-center justify-center halm-header-btn shrink-0 cursor-pointer relative" 
                            title="Mục lục & Ghi chú"
                        >
                            <i className="ph-bold ph-list text-base text-[#D4AF37]"></i>
                            {notes.length > 0 && (
                                <span className="absolute -top-1 -right-1 bg-[#8E3038] border border-[#D4AF37] text-[#FEFDF8] text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold">
                                    {notes.length}
                                </span>
                            )}
                        </button>

                        <div className="hidden sm:flex items-center pl-3 ml-1 border-l border-[#2F322B] min-w-0 overflow-hidden">
                            <span className="font-serif font-bold text-[13px] md:text-[14px] text-[#F5F2EB] uppercase tracking-wider whitespace-nowrap truncate block flex items-center gap-2" title={readerTitle}>
                                <i className="ph-fill ph-book-open-text text-[#D4AF37] text-base shrink-0"></i>
                                <span className="truncate">{readerTitle}</span>
                                {isTrialMode && (
                                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#D4AF37]/20 to-[#8E3038]/30 border border-[#D4AF37]/60 text-[#D4AF37] text-[10px] font-outfit font-black tracking-wider uppercase shadow-xs">
                                        Bản Đọc Thử
                                    </span>
                                )}
                            </span>
                        </div>
                    </div>

                    {/* Center Page Indicator */}
                    <div className="flex items-center justify-center px-2 shrink-0">
                        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#222420] border border-[#D4AF37]/35 text-[#D4AF37] text-xs sm:text-sm font-outfit font-bold shadow-xs">
                            <span>Trang {currentPage}</span>
                            {readMode === 'text' && totalSubPages > 1 && currentPageText && (
                                <span className="text-[11px] text-[#A8A6A1]">
                                    ({textSubPageIndex + 1}/{totalSubPages})
                                </span>
                            )}
                            <span className="opacity-40">/</span>
                            <span>{isTrialMode ? maxTrialPages : (numPages > 0 ? numPages : (book?.totalPages || 1))}</span>
                            {isTrialMode && (
                                <span className="text-[10px] text-amber-300 font-extrabold uppercase ml-1 px-1.5 py-0.2 rounded bg-amber-500/20">
                                    Đọc thử
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Right Tools: Mode Switch, Aa, Audio, Fullscreen */}
                    <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 flex-1 relative shrink-0">

                        {isTrialMode && (
                            <button
                                type="button"
                                onClick={() => setIsTrialModalOpen(true)}
                                className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8E3038] to-[#A83B46] hover:brightness-110 text-white text-xs font-outfit font-black uppercase tracking-wider shadow-sm hover:scale-105 transition-all cursor-pointer border border-[#D4AF37]/40 shrink-0"
                                title="Thuê hoặc mua để mở khóa trọn vẹn ấn phẩm"
                            >
                                <i className="ph-fill ph-crown text-amber-300 text-sm"></i>
                                <span>Mở khóa sách</span>
                            </button>
                        )}

                        {/* Switch Mode: Trang In vs Chữ (Text Mode) - Chỉ hiện khi là sách PDF */}
                        {bookFormat !== 'EPUB' && (
                            <div className="flex items-center bg-[#222420] rounded-xl p-0.5 border border-[#2F322B]">
                                <button
                                    type="button"
                                    onClick={() => { setReadMode('canvas'); showToast("Đã bật Chế độ Trang in PDF gốc"); }}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-outfit font-bold transition cursor-pointer flex items-center gap-1.5 ${
                                        readMode === 'canvas' ? 'bg-[#8E3038] text-white shadow-xs' : 'text-[#9CA3AF] hover:text-[#EDE9DF]'
                                    }`}
                                    title="Xem trang in PDF gốc chuẩn xác"
                                >
                                    <i className="ph-bold ph-book-open"></i>
                                    <span className="hidden md:inline">Trang In</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setReadMode('text'); showToast("Đã bật Chế độ Văn bản (Đổi font & cỡ chữ tự tràn trang)"); }}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-outfit font-bold transition cursor-pointer flex items-center gap-1.5 ${
                                        readMode === 'text' ? 'bg-[#8E3038] text-white shadow-xs' : 'text-[#9CA3AF] hover:text-[#EDE9DF]'
                                    }`}
                                    title="Đọc văn bản (Đổi font chữ, chỉnh cỡ chữ tự tràn trang không bị cuộn)"
                                >
                                    <i className="ph-bold ph-text-aa"></i>
                                    <span className="hidden md:inline">Chữ (Text)</span>
                                </button>
                            </div>
                        )}

                        {/* Quick Font Size Controls (Trong chế độ Text hoặc EPUB) */}
                        {(readMode === 'text' || readMode === 'epub') && (
                            <div className="hidden sm:flex items-center bg-[#222420] rounded-xl p-0.5 border border-[#2F322B]">
                                <button 
                                    type="button"
                                    onClick={() => adjustFontSize(-2)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#2C2E29] text-xs font-bold text-[#D4AF37] cursor-pointer active:scale-95 transition"
                                    title="Giảm cỡ chữ (A-)"
                                >
                                    A-
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setFontSize(20); showToast("Đã đặt lại cỡ chữ mặc định (20px)"); }}
                                    className="text-[11px] font-outfit font-bold px-1.5 text-[#EDE9DF] hover:text-[#D4AF37] cursor-pointer transition-colors"
                                    title="Bấm để đặt lại cỡ chữ 20px"
                                >
                                    {fontSize}px
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => adjustFontSize(2)}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#2C2E29] text-xs font-bold text-[#D4AF37] cursor-pointer active:scale-95 transition"
                                    title="Tăng cỡ chữ (A+)"
                                >
                                    A+
                                </button>
                            </div>
                        )}

                        {/* Quick Zoom Controls (Trong chế độ Canvas) */}
                        {readMode === 'canvas' && (
                            <div className="hidden sm:flex items-center bg-[#222420] rounded-xl p-0.5 border border-[#2F322B]">
                                <button 
                                    type="button"
                                    onClick={() => setZoomLevel(z => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#2C2E29] text-xs font-bold text-[#D4AF37] cursor-pointer active:scale-95 transition"
                                    title="Thu nhỏ (-)"
                                >
                                    -
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setZoomLevel(1.0); showToast("Đã đặt lại thu phóng 100%"); }}
                                    className="text-[11px] font-outfit font-bold px-1.5 text-[#EDE9DF] hover:text-[#D4AF37] cursor-pointer transition-colors"
                                    title="Bấm để đặt lại 100%"
                                >
                                    {Math.round(zoomLevel * 100)}%
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => setZoomLevel(z => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#2C2E29] text-xs font-bold text-[#D4AF37] cursor-pointer active:scale-95 transition"
                                    title="Phóng to (+)"
                                >
                                    +
                                </button>
                            </div>
                        )}

                        {/* Audio Drawer */}
                        <button 
                            type="button"
                            onClick={() => { setIsAudioOpen(!isAudioOpen); setIsAaOpen(false); setIsTocOpen(false); }} 
                            className={`w-9 h-9 rounded-xl flex items-center justify-center halm-header-btn cursor-pointer ${
                                isPlayingMusic ? 'border-[#D4AF37] text-[#D4AF37] bg-[#8E3038]/30' : ''
                            }`} 
                            title="Âm nhạc & Không gian đọc"
                        >
                            <i className={`ph-bold ${isPlayingMusic ? 'ph-waveform text-[#D4AF37] animate-pulse' : 'ph-headphones'} text-base`}></i>
                        </button>

                        {/* Appearance Settings (Aa) */}
                        <button 
                            type="button"
                            onClick={() => { setIsAaOpen(!isAaOpen); setIsTocOpen(false); setIsAudioOpen(false); }} 
                            className="w-9 h-9 rounded-xl flex items-center justify-center halm-header-btn cursor-pointer" 
                            title="Cài đặt giao diện đọc (Font, cỡ chữ, màu giấy)"
                        >
                            <i className="ph-bold ph-faders text-base text-[#D4AF37]"></i>
                        </button>

                        {/* Fullscreen */}
                        <button 
                            type="button"
                            onClick={toggleFullScreen} 
                            className="w-9 h-9 rounded-xl flex items-center justify-center halm-header-btn cursor-pointer" 
                            title="Toàn màn hình"
                        >
                            <i className="ph-bold ph-corners-out text-base text-[#D4AF37]"></i>
                        </button>
                    </div>
                </header>

                {/* Main Content Area */}
                <main className="flex-grow w-full flex flex-col relative h-[calc(100vh-56px)] overflow-hidden">

                    <section 
                        className={`flex-grow w-full flex flex-col relative transition-colors duration-400 h-full overflow-hidden ${
                            paperTheme === 'starry' 
                                ? 'theme-paper-starry' 
                                : paperTheme === 'night' 
                                    ? 'theme-paper-night' 
                                    : paperTheme === 'sepia' 
                                        ? 'theme-paper-sepia' 
                                        : 'theme-paper-default'
                        }`}
                    >
                        {/* Starry Night Sky Canvas */}
                        {paperTheme === 'starry' && (
                            <div ref={starryBgRef} className="absolute inset-0 pointer-events-none z-0"></div>
                        )}

                        {/* Dynamic Watermark chống chụp màn hình (HALM DRM) */}
                        {!isLoading && !errorMessage && (
                            <DynamicWatermark
                                bookId={bookId || book?.book_id || book?.id}
                                bookTitle={book?.bookTitle || book?.title || ''}
                                paperTheme={paperTheme}
                                enabled={true}
                            />
                        )}

                        {/* Loading State */}
                        {isLoading && (
                            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#FAF7F2]/80 dark:bg-[#111210]/80 backdrop-blur-xs">
                                <div className="w-12 h-12 border-4 border-[#8E3038]/20 border-t-[#8E3038] rounded-full animate-spin mb-3"></div>
                                <h3 className="font-serif font-bold text-[#8E3038] text-base tracking-wide">Đang mở không gian đọc sách...</h3>
                                <p className="text-xs text-ink-muted mt-1 font-outfit">Hệ thống đang chuẩn bị nội dung số từ cơ sở dữ liệu</p>
                            </div>
                        )}

                        {/* Error State */}
                        {!isLoading && errorMessage && (
                            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center">
                                <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center text-3xl mb-4 shadow-sm border border-rose-200">
                                    <i className="ph-bold ph-book-open"></i>
                                </div>
                                <h2 className="text-xl font-serif font-bold text-ink mb-2">Chưa thể mở nội dung sách</h2>
                                <p className="text-sm text-ink-muted max-w-md mb-6 leading-relaxed">
                                    {errorMessage}
                                </p>
                                <div className="flex items-center gap-3">
                                    <button 
                                        type="button" 
                                        onClick={() => navigate(-1)} 
                                        className="px-5 py-2.5 rounded-xl bg-[#222420] hover:bg-[#2C2E29] text-[#EDE9DF] border border-[#2F322B] text-xs font-bold transition cursor-pointer"
                                    >
                                        Quay lại trang chi tiết
                                    </button>
                                    <button 
                                        type="button" 
                                        onClick={() => window.location.reload()} 
                                        className="px-5 py-2.5 rounded-xl bg-[#8E3038] hover:bg-[#6F252C] text-white text-xs font-bold transition cursor-pointer shadow-md"
                                    >
                                        Tải lại trang
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* HALM Navigation Buttons */}
                        {!isLoading && !errorMessage && (
                            <>
                                <button 
                                    type="button"
                                    disabled={readMode === 'epub' ? false : (currentPage <= 1 && textSubPageIndex <= 0)}
                                    onClick={() => changePage(-1)} 
                                    className="halm-nav-btn left" 
                                    title="Trang trước (Phím Mũi tên Trái)"
                                >
                                    <i className="ph-bold ph-caret-left text-xl"></i>
                                </button>

                                <button 
                                    type="button"
                                    disabled={readMode === 'epub' ? false : (!isTrialMode && currentPage >= numPages && (readMode !== 'text' || textSubPageIndex >= totalSubPages - 1))}
                                    onClick={() => changePage(1)} 
                                    className={`halm-nav-btn right ${isTrialMode && currentPage >= maxTrialPages ? 'border-2 border-[#D4AF37] shadow-lg animate-pulse' : ''}`}
                                    title={isTrialMode && currentPage >= maxTrialPages ? "Đã đến trang cuối bản đọc thử. Bấm để mở khóa toàn bộ" : "Trang sau (Phím Mũi tên Phải)"}
                                >
                                    <i className={`ph-bold ${isTrialMode && currentPage >= maxTrialPages ? 'ph-lock-key text-[#D4AF37]' : 'ph-caret-right'} text-xl`}></i>
                                </button>
                            </>
                        )}

                        {/* MODE 1: CANVAS PDF MODE (Mặc định - Hiển thị 100% tất cả các trang chuẩn xuất bản + lớp text bôi đậm/ghi chú) */}
                        {!isLoading && !errorMessage && readMode === 'canvas' && (
                            <div
                                ref={canvasViewportRef}
                                onContextMenu={(e) => e.preventDefault()}
                                className="relative overflow-auto flex-grow flex items-center justify-center w-full h-full p-4 sm:p-6 z-10"
                            >
                                <div
                                    className="halm-pdf-page-wrap select-text"
                                    onMouseUp={handleMouseUpText}
                                    onTouchEnd={handleMouseUpText}
                                >
                                    <canvas 
                                        ref={canvasRef} 
                                        className={`transition-all duration-200 ${
                                            paperTheme === 'starry' 
                                                ? 'canvas-filter-starry' 
                                                : paperTheme === 'night' 
                                                    ? 'canvas-filter-night' 
                                                    : paperTheme === 'sepia' 
                                                        ? 'canvas-filter-sepia' 
                                                        : 'canvas-filter-default'
                                        }`}
                                    />
                                    <div ref={textLayerRef} className="halm-text-layer select-text" />
                                </div>
                                {isRendering && (
                                    <div className="absolute top-4 right-4 bg-black/60 text-white text-[11px] px-3 py-1 rounded-full backdrop-blur-md flex items-center gap-1.5 shadow-md">
                                        <i className="ph-bold ph-spinner animate-spin text-[#D4AF37]"></i>
                                        <span>Đang render trang in...</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* MODE 2: REFLOW TEXT MODE (Tự tràn trang, đổi font, không bị cắt lề và không cuộn trang) */}
                        {!isLoading && !errorMessage && readMode === 'text' && (
                            <div className="relative flex-grow w-full h-full flex flex-col items-center justify-center px-4 sm:px-8 md:px-12 py-6 overflow-hidden z-10">
                                <div 
                                    style={{ maxWidth: `${contentWidth}px` }}
                                    className="relative w-full h-full flex flex-col overflow-hidden select-text transition-all duration-300"
                                >
                                    {/* Viewport chuẩn không có padding để clientWidth khớp 100% độ rộng cột */}
                                    <div 
                                        ref={textViewportRef}
                                        onMouseUp={handleMouseUpText}
                                        onTouchEnd={handleMouseUpText}
                                        onContextMenu={(e) => e.preventDefault()}
                                        className="relative w-full h-full overflow-hidden select-text"
                                        style={{ padding: 0, margin: 0 }}
                                    >
                                        {currentPageText ? (
                                            <div 
                                                ref={textContainerRef}
                                                style={{
                                                    columnWidth: `${columnWidth > 0 ? columnWidth : 760}px`,
                                                    columnGap: `${COLUMN_GAP}px`,
                                                    columnFill: 'auto',
                                                    height: '100%',
                                                    width: '100%',
                                                    transform: `translateX(-${textSubPageIndex * ((columnWidth > 0 ? columnWidth : 760) + COLUMN_GAP)}px)`,
                                                    transition: 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
                                                    fontSize: `${fontSize}px`,
                                                    lineHeight: lineHeight,
                                                    textAlign: textAlign,
                                                    fontFamily: fontFamily === 'garamond' ? '"Cormorant Garamond", serif' : fontFamily === 'lora' ? 'Lora, serif' : fontFamily === 'roboto' ? 'Roboto, sans-serif' : fontFamily === 'times' ? '"Times New Roman", serif' : 'Inter, sans-serif',
                                                    color: paperTheme === 'starry' || paperTheme === 'night' ? '#EDE9DF' : paperTheme === 'sepia' ? '#3D2E1E' : '#1E1F1D',
                                                }}
                                                className="space-y-4"
                                            >
                                                {currentPageText.split('\n\n').map((para, pIdx) => renderParagraphWithHighlights(para, pIdx))}
                                            </div>
                                        ) : (
                                            /* Nếu trang không có text (ảnh scan / bìa), tự động hiển thị Canvas kèm thông báo nhỏ */
                                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                                <div className="bg-[#222420]/80 text-[#EDE9DF] border border-[#D4AF37]/40 px-4 py-2 rounded-xl text-xs mb-4 backdrop-blur-md flex items-center gap-2 shadow-lg">
                                                    <i className="ph-bold ph-info text-[#D4AF37]"></i>
                                                    <span>Trang này là ấn bản scan / hình ảnh minh họa — đang hiển thị trang in gốc:</span>
                                                </div>
                                                <div className="flex-grow flex items-center justify-center w-full">
                                                    <canvas 
                                                        ref={canvasRef} 
                                                        className={`transition-all duration-200 ${
                                                            paperTheme === 'starry' 
                                                                ? 'canvas-filter-starry' 
                                                                : paperTheme === 'night' 
                                                                    ? 'canvas-filter-night' 
                                                                    : paperTheme === 'sepia' 
                                                                        ? 'canvas-filter-sepia' 
                                                                        : 'canvas-filter-default'
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* MODE 3: EPUB VIEWER MODE */}
                        {!errorMessage && readMode === 'epub' && (
                            <div className="relative flex-grow w-full h-full flex flex-col items-center justify-center overflow-hidden z-10 px-2 sm:px-8 py-3">
                                <div 
                                    ref={epubViewerRef}
                                    id="halm-epub-viewer"
                                    className="w-full max-w-4xl h-full shadow-2xl rounded-2xl overflow-hidden transition-all duration-300 border border-paper-border/40 dark:border-night-border/40"
                                    style={{
                                        backgroundColor: getThemeColors(paperTheme).bg,
                                        color: getThemeColors(paperTheme).fg,
                                        minHeight: '480px',
                                        height: '100%',
                                        display: 'flex',
                                        flexDirection: 'column'
                                    }}
                                />
                            </div>
                        )}

                    </section>

                    {/* Floating Selection Toolbar (Hiện khi bôi đen chữ trên trang) */}
                    {floatingBtnPos && (
                        <div
                            style={{
                                position: 'fixed',
                                top: `${floatingBtnPos.top}px`,
                                left: `${floatingBtnPos.left}px`,
                                zIndex: 99999,
                            }}
                            className="flex items-center gap-1.5 p-1 rounded-full bg-[#171815] border border-[#D4AF37]/70 shadow-[0_8px_24px_rgba(0,0,0,0.7)] backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
                        >
                            {/* Nút 1: Đánh dấu & Bôi đậm trực tiếp */}
                            <button
                                type="button"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleQuickHighlight(floatingBtnPos.selectedText);
                                }}
                                className="bg-[#8E3038] hover:bg-[#A83B46] text-white px-3 py-1.5 rounded-full text-xs font-outfit font-bold flex items-center gap-1.5 cursor-pointer shadow-md hover:scale-105 active:scale-95 transition-all"
                                title="Đánh dấu và bôi đậm ngay đoạn văn này"
                            >
                                <i className="ph-fill ph-highlighter text-[#FFE279]"></i>
                                <span>Bôi đậm</span>
                            </button>

                            {/* Nút 2: Ghi chú chi tiết */}
                            <button
                                type="button"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    if (!requireNoteOwner()) return;
                                    setSelectedQuoteText(floatingBtnPos.selectedText);
                                    setIsNoteModalOpen(true);
                                    setFloatingBtnPos(null);
                                }}
                                className="bg-[#242621] hover:bg-[#2C2E28] text-[#EDE9DF] hover:text-[#D4AF37] px-3 py-1.5 rounded-full text-xs font-outfit font-bold flex items-center gap-1.5 cursor-pointer border border-[#2F322B] hover:border-[#D4AF37]/50 shadow-md hover:scale-105 active:scale-95 transition-all"
                                title="Thêm lời bình / cảm nhận vào sổ tay"
                            >
                                <i className="ph-fill ph-chat-circle-dots text-[#D4AF37]"></i>
                                <span>Ghi chú</span>
                            </button>
                        </div>
                    )}

                    {/* Sidebar TOC & Bookmarks (Khung đen sang trọng theo style HALM) */}
                    <aside className={`sidebar-overlay sidebar-left w-[340px] bg-[#171815] border-r border-[#2F322B] p-5 flex flex-col gap-4 text-[#EDE9DF] shadow-2xl ${isTocOpen ? '' : 'sidebar-left-hidden'}`}>
                        <div className="flex justify-between items-center pb-2 border-b border-[#2F322B]">
                            <div className="flex items-center gap-4">
                                <button 
                                    type="button" 
                                    onClick={() => setActiveTocTab('toc')} 
                                    className={`font-outfit font-bold text-xs uppercase cursor-pointer transition ${
                                        activeTocTab === 'toc' ? 'text-[#D4AF37] border-b-2 border-[#D4AF37] pb-1' : 'text-[#9CA3AF] hover:text-white'
                                    }`}
                                >
                                    Mục Lục & Trang
                                </button>
                                <button 
                                    type="button" 
                                    onClick={() => setActiveTocTab('note')} 
                                    className={`font-outfit font-bold text-xs uppercase cursor-pointer transition flex items-center gap-1.5 ${
                                        activeTocTab === 'note' ? 'text-[#D4AF37] border-b-2 border-[#D4AF37] pb-1' : 'text-[#9CA3AF] hover:text-white'
                                    }`}
                                >
                                    <span>Ghi Chú</span>
                                    {notes.length > 0 && (
                                        <span className="bg-[#8E3038] text-white border border-[#D4AF37] text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                                            {notes.length}
                                        </span>
                                    )}
                                </button>
                            </div>
                            <button type="button" onClick={() => setIsTocOpen(false)} className="w-6 h-6 rounded-lg bg-[#222420] text-xs font-bold text-[#EDE9DF] flex items-center justify-center hover:bg-[#2C2E29] cursor-pointer">✕</button>
                        </div>

                        {activeTocTab === 'toc' ? (
                            <>
                                {/* Quick Jump Page */}
                                <div className="flex items-center gap-2 bg-[#1A1B18] p-2.5 rounded-xl border border-[#2F322B]">
                                    <span className="text-xs text-[#9CA3AF]">Đến trang:</span>
                                    <input 
                                        type="number" 
                                        min={1} 
                                        max={isTrialMode ? maxTrialPages : (numPages || 1)} 
                                        value={currentPage} 
                                        onChange={(e) => {
                                            const val = parseInt(e.target.value, 10);
                                            if (isNaN(val)) return;
                                            if (isTrialMode && val > maxTrialPages) {
                                                setIsTrialModalOpen(true);
                                                showToast(`Bản đọc thử chỉ hỗ trợ tối đa ${maxTrialPages} trang đầu!`);
                                                return;
                                            }
                                            if (val >= 1 && val <= (isTrialMode ? maxTrialPages : numPages)) {
                                                if (readMode === 'epub' && isTrialMode) {
                                                    renditionRef.current?.display(val - 1);
                                                } else if (readMode === 'epub' && epubBookRef.current?.locations && epubBookRef.current.locations.total) {
                                                    const cfi = epubBookRef.current.locations.cfiFromPercentage((val - 1) / epubBookRef.current.locations.total);
                                                    if (cfi && renditionRef.current) {
                                                        renditionRef.current.display(cfi);
                                                    }
                                                }
                                                setCurrentPage(val);
                                                setTextSubPageIndex(0);
                                            }
                                        }}
                                        className="w-16 bg-[#222420] border border-[#2F322B] rounded-lg px-2 py-1 text-xs text-[#EDE9DF] text-center focus:border-[#D4AF37] outline-hidden font-outfit font-bold"
                                    />
                                    <span className="text-xs text-[#9CA3AF]">/ {isTrialMode ? maxTrialPages : (numPages || 1)}</span>
                                </div>

                                {/* Outline or Page list */}
                                <div className="space-y-1.5 overflow-y-auto max-h-[65vh] pr-1">
                                    {pageOutline.length > 0 ? (
                                        pageOutline.map((item, idx) => (
                                            <div 
                                                key={idx}
                                                onClick={() => {
                                                    if (!isTrialMode && readMode === 'epub' && renditionRef.current && item.dest) {
                                                        renditionRef.current.display(item.dest);
                                                    } else if (typeof item.dest === 'number') {
                                                        if (isTrialMode && item.dest > maxTrialPages) {
                                                            setIsTrialModalOpen(true);
                                                            showToast(`Chương này thuộc bản đầy đủ (Trang ${item.dest}). Hãy mở khóa sách để đọc!`);
                                                            return;
                                                        }
                                                        setCurrentPage(item.dest);
                                                        setTextSubPageIndex(0);
                                                    }
                                                    setIsTocOpen(false);
                                                }}
                                                className="p-2.5 rounded-xl hover:bg-[#222420] transition cursor-pointer text-xs border border-transparent hover:border-[#2F322B] flex items-center justify-between gap-3 group"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <i className="fa-solid fa-bookmark text-[#D4AF37]/60 group-hover:text-[#D4AF37] text-[11px] shrink-0 transition-colors"></i>
                                                    <span className="font-serif font-bold text-[#EDE9DF] truncate group-hover:text-[#D4AF37] transition-colors">{item.title}</span>
                                                </div>
                                                {typeof item.dest === 'number' && (
                                                    <span className="text-[10px] font-mono font-medium text-[#9CA3AF] group-hover:text-[#D4AF37] bg-[#161715] px-2 py-0.5 rounded-md shrink-0 border border-[#2F322B]/60 transition-colors">
                                                        Trang {item.dest}
                                                    </span>
                                                )}
                                            </div>
                                        ))
                                    ) : (
                                        Array.from({ length: Math.min(numPages || 0, 100) }).map((_, i) => {
                                            const pageNum = i + 1;
                                            const isLocked = isTrialMode && pageNum > maxTrialPages;
                                            return (
                                                <div 
                                                    key={pageNum}
                                                    onClick={() => { 
                                                        if (isLocked) {
                                                            setIsTrialModalOpen(true);
                                                            showToast(`Trang ${pageNum} thuộc bản đầy đủ. Hãy mở khóa sách để đọc!`);
                                                            return;
                                                        }
                                                        if (readMode === 'epub' && isTrialMode) renditionRef.current?.display(pageNum - 1);
                                                        setCurrentPage(pageNum); 
                                                        setTextSubPageIndex(0);
                                                        setIsTocOpen(false); 
                                                    }}
                                                    className={`p-2.5 rounded-xl transition cursor-pointer text-xs flex justify-between items-center ${
                                                        currentPage === pageNum 
                                                            ? 'bg-[#8E3038]/25 text-[#D4AF37] font-bold border border-[#D4AF37]/40' 
                                                            : isLocked
                                                                ? 'opacity-40 hover:opacity-75 hover:bg-[#222420] text-[#9CA3AF]'
                                                                : 'hover:bg-[#222420] text-[#EDE9DF]'
                                                    }`}
                                                >
                                                    <span className="font-outfit font-semibold flex items-center gap-1.5">
                                                        {isLocked && <i className="ph-bold ph-lock-key text-xs text-amber-400"></i>}
                                                        Trang {pageNum}
                                                    </span>
                                                    {currentPage === pageNum ? (
                                                        <span className="text-[10px] bg-[#8E3038] text-white px-2 py-0.5 rounded-full font-bold">
                                                            Đang đọc
                                                        </span>
                                                    ) : isLocked ? (
                                                        <span className="text-[9px] text-amber-400 font-bold uppercase tracking-wider">
                                                            Khóa
                                                        </span>
                                                    ) : null}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </>
                        ) : (
                            /* Tab Ghi Chú & Highlights */
                            <div className="space-y-3 overflow-y-auto max-h-[70vh] pr-1">
                            {notesFailed ? (
                                <button type="button" onClick={refreshNotes} className="w-full py-4 text-xs text-[#D4AF37]">
                                    Chưa tải được ghi chú. Thử lại
                                </button>
                            ) : notes.length === 0 && preservedCount > 0 ? null : notes.length === 0 ? (
                                    <div className="text-center py-10 px-4 text-[#9CA3AF] text-xs leading-relaxed italic">
                                        <i className="ph-bold ph-pencil-simple-line text-2xl mb-2 block opacity-40"></i>
                                        Chưa có ghi chú nào.<br />Hãy bôi đen bất kỳ đoạn văn nào trên trang sách để đánh dấu và lưu trích dẫn.
                                    </div>
                                ) : (
                                    notes.map(note => (
                                        <div 
                                            key={note.id}
                                            onClick={() => handleJumpToNote(note)}
                                            className="p-3 rounded-xl bg-[#1A1B18] hover:bg-[#222420] border border-[#2F322B] hover:border-[#D4AF37] transition cursor-pointer group"
                                        >
                                            <div className="flex justify-between items-center mb-1.5">
                                                <span className="font-outfit font-bold text-[#D4AF37] bg-[#D4AF37]/10 px-2 py-0.5 rounded text-[10px]">
                                                    Trang {note.pageNumber} {note.subPage ? `• Phần ${note.subPage}` : ''}
                                                </span>
                                                <button 
                                                    type="button"
                                                    onClick={(e) => handleDeleteNote(note.id, e)}
                                                    className="text-gray-500 hover:text-rose-400 text-xs px-1 opacity-0 group-hover:opacity-100 transition"
                                                    title="Xóa ghi chú này"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                            <div className="text-[#EDE9DF] text-xs font-bold border-l-3 border-[#D4AF37] pl-2.5 py-1 rounded-r-md bg-[#D4AF37]/5 line-clamp-3 leading-relaxed mb-1 font-serif">
                                                "{note.selectedText}"
                                            </div>
                                            {note.personalNote && (
                                                <div className="text-[11px] text-amber-200/90 pl-2 mt-1">
                                                    💬 {note.personalNote}
                                                </div>
                                            )}
                                            <div className="text-[9px] text-[#9CA3AF] text-right mt-1 font-outfit">
                                                {note.createdAt}
                                            </div>
                                        </div>
                                    ))
                                )}
                            {preservedCount > 0 && (
                                <div className="p-3 rounded-xl bg-[#1A1B18] border border-[#2F322B] text-xs text-[#9CA3AF]">
                                    <div className="font-bold text-[#D4AF37]">
                                        <i className="ph-bold ph-lock-key mr-1"></i>{preservedCount} ghi chú đang được bảo lưu
                                    </div>
                                    <p className="my-2">{notesExpired ? 'Sách đã hết hạn thuê. Gia hạn để xem lại toàn bộ ghi chú.' : 'Thuê sách để xem lại toàn bộ ghi chú.'}</p>
                                    <button type="button" className="font-bold text-[#D4AF37] hover:underline"
                                        onClick={() => navigate('/chitietsach/' + encodeURIComponent(targetId) + '?openRental=true')}>
                                        {notesExpired ? 'Gia hạn ngay' : 'Xem gói thuê'}
                                    </button>
                                </div>
                            )}
                            </div>
                        )}
                    </aside>

                    {/* Sidebar Aa Settings (Font, Cỡ chữ, Nền đọc theo phong cách HALM) */}
                    <aside className={`sidebar-overlay w-[340px] bg-[#171815] border-l border-[#2F322B] p-5 flex flex-col gap-5 text-[#EDE9DF] shadow-2xl overflow-y-auto ${isAaOpen ? '' : 'sidebar-right-hidden'}`}>
                        <div className="flex justify-between items-center pb-2 border-b border-[#2F322B]">
                            <span className="font-outfit font-extrabold text-sm uppercase text-[#D4AF37] flex items-center gap-1.5">
                                <i className="ph-bold ph-faders"></i>
                                <span>Cài đặt giao diện đọc</span>
                            </span>
                            <button type="button" onClick={() => setIsAaOpen(false)} className="w-6 h-6 rounded-lg bg-[#222420] text-xs font-bold text-[#EDE9DF] flex items-center justify-center hover:bg-[#2C2E29] cursor-pointer">✕</button>
                        </div>

                        {/* Mode Indicator & Quick Switch Badge */}
                        <div className="p-3 rounded-2xl bg-[#1C1D1A] border border-[#2F322B] flex items-center justify-between gap-2 shadow-xs">
                            <div className="flex items-center gap-2 min-w-0">
                                <i className={`ph-bold ${readMode === 'canvas' ? 'ph-book-open text-[#D4AF37]' : 'ph-text-aa text-amber-400'} text-base shrink-0`}></i>
                                <div className="min-w-0">
                                    <div className="text-[10px] text-[#9CA3AF] uppercase font-bold tracking-wider">Đang xem dạng</div>
                                    <div className="text-xs font-bold text-[#EDE9DF] truncate">
                                        {readMode === 'canvas' ? 'Trang In (PDF Gốc)' : readMode === 'text' ? 'Chữ Tự Động (Reflow)' : 'Ấn Bản Điện Tử (EPUB)'}
                                    </div>
                                </div>
                            </div>
                            {bookFormat !== 'EPUB' && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const nextMode = readMode === 'canvas' ? 'text' : 'canvas';
                                        setReadMode(nextMode);
                                        showToast(nextMode === 'canvas' ? "Đã chuyển sang Trang in PDF" : "Đã chuyển sang Đọc Chữ (Tự tràn trang)");
                                    }}
                                    className="px-2.5 py-1.5 rounded-xl bg-[#252722] hover:bg-[#8E3038] text-[#D4AF37] hover:text-white text-xs font-bold border border-[#383A32] hover:border-[#8E3038] transition-all cursor-pointer shrink-0 shadow-xs"
                                >
                                    {readMode === 'canvas' ? 'Chuyển sang Chữ ➔' : 'Xem Trang In ➔'}
                                </button>
                            )}
                        </div>

                        {/* Paper Themes - Áp dụng cho cả Canvas (Filter) và Text/EPUB */}
                        <div>
                            <h3 className="font-outfit font-bold text-xs uppercase tracking-wider text-[#9CA3AF] mb-3">Màu nền trang sách</h3>
                            <div className="grid grid-cols-4 gap-2">
                                <button 
                                    type="button"
                                    onClick={() => { setPaperTheme('default'); showToast("Màu nền: Tiêu Chuẩn (Giấy trắng sáng)"); }} 
                                    className={`h-11 rounded-xl bg-[#FAF7F2] text-[#1E1F1D] border-2 font-bold text-xs flex items-center justify-center cursor-pointer transition ${
                                        paperTheme === 'default' ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-md scale-[1.02]' : 'border-stone-400/30 opacity-80 hover:opacity-100'
                                    }`}
                                >
                                    Tiêu Chuẩn
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => { setPaperTheme('sepia'); showToast("Màu nền: Cổ Điển (Ấm dịu)"); }} 
                                    className={`h-11 rounded-xl bg-[#F4ECD8] text-[#3D2E1E] border-2 font-bold text-xs flex items-center justify-center cursor-pointer transition ${
                                        paperTheme === 'sepia' ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-md scale-[1.02]' : 'border-amber-700/30 opacity-80 hover:opacity-100'
                                    }`}
                                >
                                    Cổ Điển
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => { setPaperTheme('night'); showToast("Màu nền: Ban Đêm (Đen sâu chống mỏi mắt)"); }} 
                                    className={`h-11 rounded-xl bg-[#181916] text-[#EDE9DF] border-2 font-bold text-xs flex items-center justify-center cursor-pointer transition ${
                                        paperTheme === 'night' ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-md scale-[1.02]' : 'border-[#2F322B] opacity-80 hover:opacity-100'
                                    }`}
                                >
                                    Ban Đêm
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => { setPaperTheme('starry'); showToast("Màu nền: Đêm Sao (Lấp lánh huyền ảo)"); }} 
                                    className={`h-11 rounded-xl bg-[#111210] text-[#EDE9DF] border-2 font-bold text-xs flex items-center justify-center cursor-pointer transition ${
                                        paperTheme === 'starry' ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-md scale-[1.02]' : 'border-[#2F322B] opacity-80 hover:opacity-100'
                                    }`}
                                >
                                    Đêm Sao
                                </button>
                            </div>
                        </div>

                        {/* NHÓM CÔNG CỤ DÀNH RIÊNG CHO TRANG IN (CANVAS) */}
                        {readMode === 'canvas' && (
                            <div className="space-y-3.5 p-3.5 rounded-2xl bg-[#1C1D1A] border border-[#2F322B]">
                                <div className="flex justify-between items-center">
                                    <h3 className="font-outfit font-bold text-xs uppercase tracking-wider text-[#9CA3AF]">Thu phóng trang in (PDF)</h3>
                                    <span className="text-[10px] text-[#D4AF37] bg-[#D4AF37]/15 px-2 py-0.5 rounded font-outfit font-bold">Chuẩn xuất bản</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setZoomLevel(prev => Math.max(0.6, Number((prev - 0.15).toFixed(2))))}
                                        className="flex-1 py-2.5 rounded-xl bg-[#222420] hover:bg-[#2C2E29] border border-[#2F322B] text-[#D4AF37] font-bold text-xs cursor-pointer active:scale-95 transition"
                                        title="Thu nhỏ trang in (-15%)"
                                    >
                                        Thu nhỏ (-)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setZoomLevel(1.0);
                                            showToast("Đã đặt lại kích thước gốc 100%");
                                        }}
                                        className="text-xs font-outfit font-bold text-[#D4AF37] px-3 py-2.5 rounded-xl bg-[#222420] hover:bg-[#2C2E29] border border-[#D4AF37]/50 min-w-[65px] text-center cursor-pointer active:scale-95 transition"
                                        title="Bấm để đặt lại kích thước chuẩn 100%"
                                    >
                                        {Math.round(zoomLevel * 100)}%
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setZoomLevel(prev => Math.min(2.5, Number((prev + 0.15).toFixed(2))))}
                                        className="flex-1 py-2.5 rounded-xl bg-[#222420] hover:bg-[#2C2E29] border border-[#2F322B] text-[#D4AF37] font-bold text-xs cursor-pointer active:scale-95 transition"
                                        title="Phóng to trang in (+15%)"
                                    >
                                        Phóng to (+)
                                    </button>
                                </div>
                                {/* Preset zoom buttons */}
                                <div className="grid grid-cols-4 gap-1.5 pt-1">
                                    {[0.8, 1.0, 1.25, 1.5].map(val => (
                                        <button
                                            key={val}
                                            type="button"
                                            onClick={() => {
                                                setZoomLevel(val);
                                                showToast(`Thu phóng: ${Math.round(val * 100)}%`);
                                            }}
                                            className={`py-1.5 rounded-lg text-[11px] font-bold transition border cursor-pointer ${
                                                Math.abs(zoomLevel - val) < 0.05
                                                    ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#D4AF37]'
                                                    : 'bg-[#222420] border-[#2F322B] text-[#9CA3AF] hover:text-[#EDE9DF]'
                                            }`}
                                        >
                                            {Math.round(val * 100)}%
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* NHÓM CÔNG CỤ DÀNH RIÊNG CHO CHẾ ĐỘ CHỮ (TEXT & EPUB) */}
                        {(readMode === 'text' || readMode === 'epub') && (
                            <>
                                {/* Kích thước chữ */}
                                <div>
                                    <div className="flex justify-between items-center mb-3">
                                        <h3 className="font-outfit font-bold text-xs uppercase tracking-wider text-[#9CA3AF]">Kích thước chữ</h3>
                                        <span className="text-[10px] text-[#D4AF37] bg-[#D4AF37]/15 px-2 py-0.5 rounded font-outfit font-bold">Căn chỉnh tự động</span>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <button 
                                            type="button"
                                            onClick={() => adjustFontSize(-2)} 
                                            className="flex-1 h-10 rounded-xl bg-[#222420] hover:bg-[#2C2E29] border border-[#2F322B] text-[#D4AF37] font-bold text-sm cursor-pointer active:scale-95 transition flex items-center justify-center gap-1.5"
                                            title="Giảm cỡ chữ (A-)"
                                        >
                                            <i className="ph-bold ph-text-aa text-xs"></i> A-
                                        </button>
                                        <button 
                                            type="button"
                                            onClick={() => {
                                                setFontSize(20);
                                                showToast("Đặt lại cỡ chữ chuẩn 20px");
                                            }}
                                            className="text-xs font-outfit font-bold text-[#D4AF37] min-w-[65px] text-center bg-[#1A1B18] hover:bg-[#222420] py-2 px-2.5 rounded-xl border border-[#2F322B] hover:border-[#D4AF37]/50 cursor-pointer transition"
                                            title="Bấm để đặt lại cỡ chữ 20px"
                                        >
                                            {fontSize}px
                                        </button>
                                        <button 
                                            type="button"
                                            onClick={() => adjustFontSize(2)} 
                                            className="flex-1 h-10 rounded-xl bg-[#222420] hover:bg-[#2C2E29] border border-[#2F322B] text-[#D4AF37] font-bold text-sm cursor-pointer active:scale-95 transition flex items-center justify-center gap-1.5"
                                            title="Tăng cỡ chữ (A+)"
                                        >
                                            <i className="ph-bold ph-text-aa text-sm"></i> A+
                                        </button>
                                    </div>
                                </div>

                                {/* Kiểu phông chữ */}
                                <div>
                                    <h3 className="font-outfit font-bold text-xs uppercase tracking-wider text-[#9CA3AF] mb-2.5">Kiểu phông chữ</h3>
                                    <div className="space-y-1.5">
                                        {[
                                            { key: 'garamond', label: 'Cormorant Garamond (Văn học)', class: 'font-garamond' },
                                            { key: 'lora', label: 'Lora (Bookerly cổ điển)', class: 'font-lora' },
                                            { key: 'inter', label: 'Inter (Hiện đại)', class: 'font-sans' },
                                            { key: 'roboto', label: 'Roboto (Tiêu chuẩn)', class: 'font-roboto' },
                                            { key: 'times', label: 'Times New Roman (Truyền thống)', class: 'font-serif' },
                                        ].map((item) => (
                                            <div
                                                key={item.key}
                                                onClick={() => {
                                                    setFontFamily(item.key);
                                                    showToast(`Đã đổi font: ${item.label}`);
                                                }}
                                                className={`font-list-item cursor-pointer ${fontFamily === item.key ? 'active' : ''} ${item.class}`}
                                            >
                                                <span>{item.label}</span>
                                                {fontFamily === item.key && <span className="text-[#D4AF37] font-bold">✓</span>}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </>
                        )}

                        {/* Book Metadata */}
                        <div className="mt-auto p-3.5 rounded-xl bg-[#1A1B18] border border-[#2F322B] text-xs space-y-1.5">
                            <div className="text-[#9CA3AF]">Tác giả: <span className="text-[#EDE9DF] font-semibold">{book?.author || book?.authorName || 'HALM BOOK'}</span></div>
                            <div className="text-[#9CA3AF]">Nhà XB: <span className="text-[#EDE9DF] font-semibold">{book?.publisher || 'HALM BOOK'}</span></div>
                            <div className="text-[#9CA3AF]">Định dạng: <span className="text-[#D4AF37] font-bold">Bản quyền số {bookFormat}</span></div>
                        </div>
                    </aside>

                    {/* Sidebar Audio Music Player */}
                    <aside className={`sidebar-overlay w-80 bg-[#171815] border-l border-[#2F322B] p-4 flex flex-col gap-4 shadow-2xl text-[#EDE9DF] ${isAudioOpen ? '' : 'sidebar-right-hidden'}`}>
                        <div className="flex justify-between items-center pb-3 border-b border-[#2F322B]">
                            <div className="flex gap-4 text-xs font-outfit font-bold uppercase tracking-wider">
                                <button 
                                    type="button"
                                    onClick={() => setAudioTab('kho')} 
                                    className={`cursor-pointer transition pb-1 border-b-2 ${audioTab === 'kho' ? 'text-[#D4AF37] border-[#D4AF37]' : 'text-[#9CA3AF] border-transparent hover:text-white'}`}
                                >
                                    Kho Nhạc Nền ({DEFAULT_PLAYLIST.length})
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => setAudioTab('tai')} 
                                    className={`cursor-pointer transition pb-1 border-b-2 ${audioTab === 'tai' ? 'text-[#D4AF37] border-[#D4AF37]' : 'text-[#9CA3AF] border-transparent hover:text-white'}`}
                                >
                                    Tải Lên {customTracks.length > 0 && `(${customTracks.length})`}
                                </button>
                            </div>
                            <button type="button" onClick={() => setIsAudioOpen(false)} className="w-6 h-6 rounded-lg bg-[#222420] text-white text-xs font-bold flex items-center justify-center hover:bg-[#2C2E29] cursor-pointer">✕</button>
                        </div>

                        {/* Now Playing Widget */}
                        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#242621] to-[#1A1B18] border border-[#383A32] shadow-lg">
                            <div className="flex items-center gap-3 mb-3">
                                <div className={`w-11 h-11 rounded-xl bg-[#8E3038]/30 border border-[#8E3038]/60 flex items-center justify-center text-xl shrink-0 ${isPlayingMusic ? 'text-[#FFE279] shadow-[0_0_15px_rgba(255,226,121,0.3)] animate-pulse' : 'text-[#9CA3AF]'}`}>
                                    <i className={`ph-bold ${isPlayingMusic ? 'ph-waveform' : (currentTrack?.icon || 'ph-headphones')}`}></i>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#D4AF37] flex items-center gap-1">
                                        {isPlayingMusic ? <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span> : <span className="w-2 h-2 rounded-full bg-stone-500"></span>}
                                        {isPlayingMusic ? 'Đang phát' : 'Đang tạm dừng'}
                                    </span>
                                    <h4 className="text-xs font-bold text-[#EDE9DF] truncate font-outfit mt-0.5">{currentTrack?.title}</h4>
                                    <p className="text-[10px] text-[#9CA3AF] truncate">{currentTrack?.subtitle}</p>
                                </div>
                            </div>

                            {/* Player Controls */}
                            <div className="flex items-center justify-center gap-4 pt-1 border-t border-[#2F322B]">
                                <button
                                    type="button"
                                    onClick={handlePrevTrack}
                                    title="Bài trước"
                                    className="w-8 h-8 rounded-full bg-[#1A1B18] hover:bg-[#2C2E29] text-[#EDE9DF] flex items-center justify-center text-sm cursor-pointer transition hover:scale-105"
                                >
                                    <i className="ph-bold ph-skip-back"></i>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => toggleMusic()}
                                    title={isPlayingMusic ? "Tạm dừng" : "Phát nhạc"}
                                    className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#8E3038] to-[#A83B46] hover:from-[#A83B46] hover:to-[#8E3038] text-white flex items-center justify-center text-base font-bold shadow-lg cursor-pointer transition hover:scale-110 active:scale-95"
                                >
                                    <i className={`ph-bold ${isPlayingMusic ? 'ph-pause' : 'ph-play ml-0.5'}`}></i>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleNextTrack}
                                    title="Bài kế tiếp"
                                    className="w-8 h-8 rounded-full bg-[#1A1B18] hover:bg-[#2C2E29] text-[#EDE9DF] flex items-center justify-center text-sm cursor-pointer transition hover:scale-105"
                                >
                                    <i className="ph-bold ph-skip-forward"></i>
                                </button>
                            </div>

                            {/* Volume Slider */}
                            <div className="mt-3 pt-2.5 border-t border-[#2F322B]/70 flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleVolumeChange(volume > 0 ? 0 : 0.75)}
                                    className="text-stone-400 hover:text-[#D4AF37] transition text-sm cursor-pointer"
                                    title={volume === 0 ? "Bật âm" : "Tắt tiếng"}
                                >
                                    <i className={`ph-bold ${volume === 0 ? 'ph-speaker-simple-x text-rose-400' : volume < 0.5 ? 'ph-speaker-simple-low' : 'ph-speaker-simple-high'}`}></i>
                                </button>
                                <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.05"
                                    value={volume}
                                    onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                                    className="w-full h-1.5 bg-[#171815] rounded-lg appearance-none cursor-pointer accent-[#D4AF37]"
                                />
                                <span className="text-[10px] font-mono text-[#9CA3AF] w-7 text-right">{Math.round(volume * 100)}%</span>
                            </div>
                        </div>

                        {/* Tab Content */}
                        {audioTab === 'kho' ? (
                            <div className="space-y-2 pt-1 flex-1 overflow-y-auto">
                                <span className="text-[10px] font-bold text-[#9CA3AF] uppercase tracking-wider block mb-1">Danh sách giai điệu</span>
                                {DEFAULT_PLAYLIST.map((track, idx) => {
                                    const isCurrent = currentTrackIndex === idx;
                                    const isThisPlaying = isCurrent && isPlayingMusic;
                                    return (
                                        <div
                                            key={track.id}
                                            onClick={() => toggleMusic(idx)}
                                            className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                                isCurrent
                                                    ? 'bg-[#222420] border-[#D4AF37] shadow-md'
                                                    : 'bg-[#1A1B18] border-[#2F322B] hover:bg-[#222420] hover:border-stone-600'
                                            }`}
                                        >
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                                                isThisPlaying
                                                    ? 'bg-[#D4AF37] text-[#111210] shadow animate-pulse'
                                                    : isCurrent
                                                    ? 'bg-[#D4AF37]/20 text-[#D4AF37]'
                                                    : 'bg-[#252722] text-[#9CA3AF]'
                                            }`}>
                                                {isThisPlaying ? (
                                                    <i className="ph-bold ph-waveform"></i>
                                                ) : (
                                                    <span>{idx + 1}</span>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <h4 className={`font-bold text-xs truncate ${isCurrent ? 'text-[#FFE279]' : 'text-[#EDE9DF]'}`}>
                                                    {track.title}
                                                </h4>
                                                <p className="text-[#9CA3AF] text-[10px] truncate mt-0.5">{track.subtitle}</p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); toggleMusic(idx); }}
                                                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs transition ${
                                                    isThisPlaying
                                                        ? 'bg-[#8E3038] text-white shadow'
                                                        : 'bg-[#252722] hover:bg-[#8E3038] text-white'
                                                }`}
                                            >
                                                <i className={`ph-bold ${isThisPlaying ? 'ph-pause' : 'ph-play ml-0.5'}`}></i>
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="space-y-3 pt-1 flex-1 overflow-y-auto">
                                <div className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-[#2F322B] hover:border-[#D4AF37]/60 rounded-2xl bg-[#1A1B18] text-center transition">
                                    <i className={`ph-bold ${isUploadingMusic ? 'ph-spinner animate-spin text-[#D4AF37]' : 'ph-upload-simple text-[#D4AF37]'} text-3xl mb-2`}></i>
                                    <span className="text-[#EDE9DF] text-xs font-bold mb-1 font-outfit">
                                        {isUploadingMusic ? 'Đang lưu bài hát vào tài khoản...' : 'Tải nhạc cá nhân'}
                                    </span>
                                    <p className="text-[10px] text-[#9CA3AF] mb-3">Hỗ trợ các tệp .mp3, .ogg, .wav, .m4a (Tối đa 35MB)</p>
                                    <label className={`bg-[#8E3038] hover:bg-[#6F252C] text-white px-4 py-1.5 rounded-full font-bold text-xs hover:scale-105 cursor-pointer shadow-md transition flex items-center gap-1.5 ${isUploadingMusic ? 'opacity-60 pointer-events-none' : ''}`}>
                                        {isUploadingMusic ? (
                                            <>
                                                <i className="ph-bold ph-spinner animate-spin"></i>
                                                <span>Đang xử lý...</span>
                                            </>
                                        ) : (
                                            <>
                                                <i className="ph-bold ph-plus-circle"></i>
                                                <span>Chọn tệp âm thanh</span>
                                            </>
                                        )}
                                        <input 
                                            type="file" 
                                            accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac" 
                                            disabled={isUploadingMusic}
                                            onChange={handleUploadCustomMusic} 
                                            className="hidden" 
                                        />
                                    </label>
                                </div>

                                {!isTokenValid() && (
                                    <div className="p-3 rounded-xl bg-[#222420]/80 border border-[#D4AF37]/30 text-center space-y-2">
                                        <p className="text-[11px] text-[#EDE9DF]">
                                            Đăng nhập để đồng bộ và lưu trữ danh sách nhạc nền cá nhân vĩnh viễn trên tài khoản của bạn.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => openAuthModal({ mode: 'login', message: 'Vui lòng đăng nhập để lưu trữ bài hát!' })}
                                            className="px-3 py-1 rounded-lg bg-[#8E3038] hover:bg-[#6F252C] text-white text-[11px] font-bold transition shadow cursor-pointer"
                                        >
                                            Đăng nhập ngay
                                        </button>
                                    </div>
                                )}

                                {customTracks.length > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-[10px] font-bold text-[#9CA3AF] uppercase tracking-wider block">Các bài đã lưu ({customTracks.length})</span>
                                            <span className="text-[9px] text-[#D4AF37] bg-[#D4AF37]/15 px-1.5 py-0.5 rounded font-bold">Lưu theo tài khoản</span>
                                        </div>
                                        {customTracks.map((track, cIdx) => {
                                            const realIdx = DEFAULT_PLAYLIST.length + cIdx;
                                            const isCurrent = currentTrackIndex === realIdx;
                                            const isThisPlaying = isCurrent && isPlayingMusic;
                                            return (
                                                <div
                                                    key={track.id}
                                                    onClick={() => toggleMusic(realIdx)}
                                                    className={`flex items-center gap-3 p-2.5 rounded-xl border transition cursor-pointer ${
                                                        isCurrent ? 'bg-[#222420] border-[#D4AF37]' : 'bg-[#1A1B18] border-[#2F322B] hover:bg-[#222420]'
                                                    }`}
                                                >
                                                    <i className={`ph-bold ${isThisPlaying ? 'ph-waveform text-[#FFE279] animate-pulse' : 'ph-music-note text-[#D4AF37]'}`}></i>
                                                    <div className="flex-1 min-w-0">
                                                        <h5 className="text-xs font-bold text-[#EDE9DF] truncate">{track.title}</h5>
                                                        <span className="text-[9px] text-[#9CA3AF]">{track.subtitle || 'Nhạc cá nhân'}</span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleDeleteCustomMusic(track, e)}
                                                        className="text-stone-500 hover:text-rose-400 text-xs p-1.5 rounded-lg hover:bg-rose-500/10 transition cursor-pointer"
                                                        title="Gỡ bài này khỏi tài khoản"
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </aside>

                </main>

                {/* Modal Thêm Ghi Chú Cá Nhân (Style HALM) */}
                {isNoteModalOpen && (
                    <div className="fixed inset-0 z-[999999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-[#171815] border border-[#2F322B] text-[#EDE9DF] w-full max-w-md rounded-2xl p-5 shadow-2xl">
                            <div className="flex justify-between items-center mb-3 pb-2 border-b border-[#2F322B]">
                                <span className="font-outfit font-extrabold text-sm text-[#D4AF37] flex items-center gap-1.5">
                                    <i className="ph-fill ph-bookmark-simple"></i> Lưu đoạn trích & Ghi chú
                                </span>
                                <button type="button" onClick={() => setIsNoteModalOpen(false)} className="text-[#9CA3AF] hover:text-white font-bold text-sm">✕</button>
                            </div>

                            <div className="mb-3">
                                <label className="text-[11px] uppercase font-outfit font-bold text-[#9CA3AF] block mb-1">Đoạn trích (Trang {currentPage})</label>
                                <div className="p-3 bg-[#1A1B18] border-l-3 border-[#D4AF37] rounded-r-xl text-xs italic text-[#EDE9DF] max-h-28 overflow-y-auto leading-relaxed font-serif">
                                    "{selectedQuoteText}"
                                </div>
                            </div>

                            <div className="mb-4">
                                <label className="text-[11px] uppercase font-outfit font-bold text-[#9CA3AF] block mb-1">Lời bình / Ghi chú của bạn (Tùy chọn)</label>
                                <textarea
                                    value={noteDraftText}
                                    onChange={(e) => setNoteDraftText(e.target.value)}
                                    placeholder="Viết suy nghĩ hoặc cảm nhận của bạn về đoạn văn này..."
                                    rows={3}
                                    className="w-full bg-[#1A1B18] border border-[#2F322B] rounded-xl p-3 text-xs text-[#EDE9DF] placeholder-[#6E6D7A] focus:border-[#D4AF37] outline-hidden resize-none font-sans"
                                />
                            </div>

                            <div className="flex justify-end gap-2.5">
                                <button 
                                    type="button" 
                                    onClick={() => setIsNoteModalOpen(false)} 
                                    className="px-4 py-2 rounded-xl bg-[#222420] hover:bg-[#2C2E29] text-xs font-bold cursor-pointer"
                                >
                                    Hủy
                                </button>
                                <button 
                                    type="button" 
                                    onClick={handleSaveNote} 
                                    className="px-5 py-2 rounded-xl bg-[#8E3038] hover:bg-[#6F252C] text-white text-xs font-bold cursor-pointer shadow-md"
                                >
                                    Lưu vào sổ tay
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Bottom Sticky Cue: Cảnh báo đang ở trang cuối phần đọc thử */}
                {isTrialMode && currentPage >= maxTrialPages && !isTrialModalOpen && (
                    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#171815]/95 border-2 border-[#D4AF37]/80 text-[#EDE9DF] px-4 sm:px-6 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3.5 backdrop-blur-md">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping"></span>
                            <span className="text-xs font-outfit font-bold text-[#F5F2EB]">
                                Trang cuối phần đọc thử ({maxTrialPages}/{maxTrialPages})
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsTrialModalOpen(true)}
                            className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#8E3038] to-[#A83B46] hover:brightness-110 text-white text-xs font-outfit font-black tracking-wide uppercase transition cursor-pointer shadow-md flex items-center gap-1.5"
                        >
                            <i className="ph-fill ph-crown text-amber-300"></i>
                            <span>Mở khóa sách ➔</span>
                        </button>
                    </div>
                )}

                {/* Modal Hết Phần Đọc Thử (Trial Paywall Modal) */}
                {isTrialModalOpen && (
                    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[9999999] flex items-center justify-center p-4">
                        <div className="w-full max-w-md bg-gradient-to-b from-[#1C1D19] to-[#121310] border-2 border-[#D4AF37]/60 rounded-3xl p-6 sm:p-7 text-center relative shadow-2xl space-y-5">

                            {/* Nút Đóng Modal */}
                            <button 
                                type="button" 
                                onClick={() => setIsTrialModalOpen(false)} 
                                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#242621] hover:bg-[#2F322B] text-[#9CA3AF] hover:text-white flex items-center justify-center text-xs font-bold transition cursor-pointer"
                                title="Đóng thông báo"
                            >
                                ✕
                            </button>

                            {/* Tiêu đề & Icon nhận diện */}
                            <div className="flex flex-col items-center">
                                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#8E3038]/30 to-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center mb-3 shadow-inner">
                                    <i className="ph-fill ph-book-open-text text-3xl text-[#D4AF37]"></i>
                                </div>
                                <span className="px-3 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#D4AF37] text-[10px] font-outfit font-black uppercase tracking-widest mb-1.5">
                                    Hết Phần Đọc Thử Miễn Phí
                                </span>
                                <h3 className="font-serif font-black text-lg sm:text-xl text-[#F5F2EB] leading-snug">
                                    Bạn Đã Xem Hết {maxTrialPages} Trang Đọc Thử!
                                </h3>
                                <p className="text-xs text-[#9CA3AF] mt-1.5 line-clamp-2 px-2">
                                    Tác phẩm <span className="text-[#D4AF37] font-semibold">"{readerTitle}"</span> còn rất nhiều tri thức và chương sách hấp dẫn đang chờ bạn khám phá.
                                </p>
                            </div>

                            {/* Khung thông tin tóm tắt cuốn sách */}
                            <div className="p-3.5 rounded-2xl bg-[#171815] border border-[#2F322B] flex items-center gap-3.5 text-left">
                                <img 
                                    src={book?.img_url || book?.img || '/logo.png'} 
                                    alt={readerTitle} 
                                    className="w-12 h-16 object-cover rounded-lg shadow-md shrink-0 border border-white/10" 
                                    onError={(e) => { e.currentTarget.src = '/logo.png'; }}
                                />
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-serif font-bold text-xs text-[#EDE9DF] truncate">{readerTitle}</h4>
                                    <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{book?.author || 'HALM BOOK'}</p>
                                    <div className="flex items-center gap-2 mt-1.5 text-[11px]">
                                        <span className="text-[#D4AF37] font-outfit font-extrabold flex items-center gap-0.5">
                                            <i className="ph-fill ph-crown text-xs"></i> {fullPageCount || book?.totalPages ? (fullPageCount || book.totalPages) + ' trang' : 'Bản đầy đủ'}
                                        </span>
                                        <span className="text-emerald-400 font-semibold">• Đọc không giới hạn</span>
                                    </div>
                                </div>
                            </div>

                            {/* Danh sách đặc quyền khi thuê / mua sách */}
                            <div className="space-y-1.5 text-left px-2 text-[11px] text-[#A8A6A1]">
                                <div className="flex items-center gap-2">
                                    <i className="ph-bold ph-check-circle text-emerald-400 text-sm shrink-0"></i>
                                    <span>Mở khóa toàn bộ ấn phẩm bản quyền không giới hạn số trang.</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <i className="ph-bold ph-check-circle text-emerald-400 text-sm shrink-0"></i>
                                    <span>Tùy chỉnh cỡ chữ, font chữ, đổi nền giấy ngà/đêm dịu mắt.</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <i className="ph-bold ph-check-circle text-emerald-400 text-sm shrink-0"></i>
                                    <span>Đánh dấu trang, lưu trích dẫn và đồng bộ vào Tủ sách cá nhân.</span>
                                </div>
                            </div>

                            {/* Các nút hành động CTA */}
                            <div className="space-y-2 pt-1">
                                {!isTokenValid() ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsTrialModalOpen(false);
                                                openAuthModal({ 
                                                    mode: 'login', 
                                                    message: 'Vui lòng đăng nhập tài khoản để thuê hoặc mở khóa trọn vẹn tác phẩm!' 
                                                }, true);
                                            }}
                                            className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:brightness-110 text-white font-outfit font-black text-xs uppercase tracking-wider shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer group"
                                        >
                                            <i className="ph-bold ph-sign-in text-base text-amber-100 group-hover:scale-110 transition-transform"></i>
                                            <span>Đăng Nhập Để Thuê & Đọc Tiếp</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const targetId = bookId || book?.book_id || book?.id;
                                                if (targetId) {
                                                    navigate('/chitietsach/' + encodeURIComponent(targetId) + '?openRental=true');
                                                } else {
                                                    navigate('/chitietsach');
                                                }
                                            }}
                                            className="w-full py-2.5 px-4 rounded-xl bg-[#222420] hover:bg-[#2C2E29] text-[#EDE9DF] font-outfit font-bold text-xs border border-[#D4AF37]/40 hover:border-[#D4AF37] transition-all flex items-center justify-center gap-2 cursor-pointer"
                                        >
                                            <i className="ph-fill ph-shopping-bag-open text-sm text-[#D4AF37]"></i>
                                            <span>Xem Bảng Giá Gói Thuê (Chỉ từ 2 Khoai)</span>
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const targetId = bookId || book?.book_id || book?.id;
                                            if (targetId) {
                                                navigate('/chitietsach/' + encodeURIComponent(targetId) + '?openRental=true');
                                            } else {
                                                navigate('/chitietsach');
                                            }
                                        }}
                                        className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#8E3038] via-[#A83B46] to-[#8E3038] hover:brightness-110 text-white font-outfit font-black text-xs uppercase tracking-wider shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer group"
                                    >
                                        <i className="ph-fill ph-shopping-bag-open text-base text-amber-300 group-hover:scale-110 transition-transform"></i>
                                        <span>Thuê Hoặc Mua Sách Ngay (Chỉ từ 2 Khoai)</span>
                                    </button>
                                )}

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (readMode === 'epub') renditionRef.current?.display(0);
                                            setCurrentPage(1);
                                            setTextSubPageIndex(0);
                                            setIsTrialModalOpen(false);
                                            showToast("Đã quay về Trang 1 của bản đọc thử.");
                                        }}
                                        className="flex-1 py-2.5 px-3 rounded-xl bg-[#222420] hover:bg-[#2C2E29] text-[#EDE9DF] text-xs font-outfit font-bold border border-[#2F322B] transition cursor-pointer"
                                    >
                                        <i className="ph-bold ph-arrow-counter-clockwise mr-1 text-[#D4AF37]"></i> Đọc lại từ đầu
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            const targetId = bookId || book?.book_id || book?.id;
                                            if (targetId) {
                                                navigate('/chitietsach/' + encodeURIComponent(targetId));
                                            } else {
                                                navigate('/chitietsach');
                                            }
                                        }}
                                        className="flex-1 py-2.5 px-3 rounded-xl bg-transparent hover:bg-white/5 text-[#9CA3AF] hover:text-[#EDE9DF] text-xs font-outfit font-bold border border-[#2F322B] transition cursor-pointer"
                                    >
                                        Về trang chi tiết
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Toast Notification */}
                <div className={`fixed bottom-6 right-6 bg-[#1A1B18]/95 text-[#EDE9DF] border border-[#D4AF37]/50 px-4 py-2.5 rounded-xl shadow-2xl transition-all duration-300 z-[10000] text-xs font-outfit font-bold flex items-center gap-2 ${
                    toastMessage ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3 pointer-events-none'
                }`}>
                    <span className="w-2 h-2 rounded-full bg-[#D4AF37] shrink-0"></span>
                    <span>{toastMessage}</span>
                </div>

                {/* Audio element for relaxation sounds */}
                <audio ref={audioRef} loop preload="none" src={currentTrack?.src || '/audio/rain.mp3'} />

                {/* Popup Auth Modal cho khách vãng lai khi cần đăng nhập ngay tại màn hình đọc sách */}
                <AuthModal onClose={onAuthClose} />

            </div>
        </>
    );
}
