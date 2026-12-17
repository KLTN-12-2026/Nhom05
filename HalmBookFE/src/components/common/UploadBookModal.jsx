import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { savePersonalBook, generateCoverDataUrl } from '@/services/personalBookService';
import { getReaderOwner } from '@/services/readerOwner';
import { openAuthModal } from './AuthModal';

const CATEGORIES = [
    'Tài liệu cá nhân',
    'Học tập & Nghiên cứu',
    'Văn học & Tiểu thuyết',
    'Kỹ năng sống & Phát triển',
    'Kinh tế & Đầu tư',
    'Công nghệ & Lập trình',
    'Khác'
];

const COVER_THEMES = [
    { id: 'gold', name: 'Hoàng Kim', color: 'from-[#2A2312] to-[#12110D] border-amber-500 text-amber-300' },
    { id: 'wine', name: 'Rượu Vang', color: 'from-[#2B1015] to-[#140608] border-rose-500 text-rose-300' },
    { id: 'emerald', name: 'Ngọc Bích', color: 'from-[#0C2418] to-[#05120B] border-emerald-500 text-emerald-300' },
    { id: 'sapphire', name: 'Lam Tinh', color: 'from-[#101D30] to-[#070D17] border-blue-500 text-blue-300' }
];

export default function UploadBookModal({ isOpen, onClose }) {
    const navigate = useNavigate();
    const fileInputRef = useRef(null);
    const coverInputRef = useRef(null);

    const [file, setFile] = useState(null);
    const [title, setTitle] = useState('');
    const [author, setAuthor] = useState('');
    const [category, setCategory] = useState('Tài liệu cá nhân');
    const [description, setDescription] = useState('');
    const [coverTheme, setCoverTheme] = useState('gold');
    const [customCoverUrl, setCustomCoverUrl] = useState(null);

    const [isDragging, setIsDragging] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadedBook, setUploadedBook] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');

    // Reset form when modal opens or closes
    useEffect(() => {
        if (!isOpen) {
            setFile(null);
            setTitle('');
            setAuthor('');
            setCategory('Tài liệu cá nhân');
            setDescription('');
            setCoverTheme('gold');
            setCustomCoverUrl(null);
            setIsUploading(false);
            setUploadProgress(0);
            setUploadedBook(null);
            setErrorMsg('');
        }
    }, [isOpen]);

    // Handle ESC key
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && isOpen && !isUploading) {
                onClose?.();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isUploading, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    const handleFileSelected = (selectedFile) => {
        if (!selectedFile) return;
        const name = selectedFile.name.toLowerCase();
        const isValid = name.endsWith('.pdf') || name.endsWith('.epub') || selectedFile.type.includes('pdf') || selectedFile.type.includes('epub');

        if (!isValid) {
            setErrorMsg('Định dạng tệp không hợp lệ! Vui lòng chọn file PDF (.pdf) hoặc EPUB (.epub).');
            return;
        }

        // Limit to 100MB
        if (selectedFile.size > 100 * 1024 * 1024) {
            setErrorMsg('Dung lượng tệp vượt quá 100MB. Vui lòng chọn tệp nhỏ hơn.');
            return;
        }

        setErrorMsg('');
        setFile(selectedFile);

        // Pre-fill Title from File Name
        const autoTitle = selectedFile.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        if (!title.trim()) {
            setTitle(autoTitle);
        }
        if (!author.trim()) {
            setAuthor('Cá nhân');
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFileSelected(e.dataTransfer.files[0]);
        }
    };

    const handleCustomCoverChange = (e) => {
        const cFile = e.target.files?.[0];
        if (cFile && cFile.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = () => setCustomCoverUrl(reader.result);
            reader.readAsDataURL(cFile);
        }
    };

    const handleUploadSubmit = async (e) => {
        e.preventDefault();
        const owner = getReaderOwner();
        if (!owner) {
            openAuthModal({ mode: 'login', message: 'Vui lòng đăng nhập để tải sách vào tủ cá nhân.' });
            return;
        }
        if (!file) {
            setErrorMsg('Vui lòng chọn tệp sách (PDF hoặc EPUB) để tải lên!');
            return;
        }

        try {
            setIsUploading(true);
            setErrorMsg('');
            setUploadProgress(20);

            const progressInterval = setInterval(() => {
                setUploadProgress(prev => {
                    if (prev >= 85) {
                        clearInterval(progressInterval);
                        return 85;
                    }
                    return prev + 15;
                });
            }, 60);

            const saved = await savePersonalBook({
                title: title.trim(),
                author: author.trim(),
                category,
                file,
                coverUrl: customCoverUrl,
                coverTheme,
                description: description.trim()
            });

            clearInterval(progressInterval);
            if (getReaderOwner() !== owner) throw new Error('Tài khoản đã thay đổi. Vui lòng mở lại tủ sách.');
            setUploadProgress(100);

            setTimeout(() => {
                setIsUploading(false);
                if (getReaderOwner() === owner) setUploadedBook(saved);
            }, 250);

        } catch (err) {
            console.error('Lỗi khi tải sách lên:', err);
            setIsUploading(false);
            setUploadProgress(0);
            setErrorMsg(err.message || 'Có lỗi xảy ra khi tải sách lên. Vui lòng thử lại!');
        }
    };

    const handleReadNow = () => {
        if (!uploadedBook || uploadedBook.ownerId !== getReaderOwner()) return;
        onClose?.();
        navigate(`/docsach/${encodeURIComponent(uploadedBook.id)}`);
    };

    const handleGoToBookshelf = () => {
        onClose?.();
        navigate('/tusachcn?tab=personal');
    };

    const previewCoverUrl = customCoverUrl || generateCoverDataUrl(title || 'Sách Mới Tải Lên', author || 'Cá nhân', coverTheme);

    const modalContent = (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            {/* Backdrop Blur */}
            <div
                className="fixed inset-0 bg-black/75 backdrop-blur-md transition-opacity"
                onClick={() => !isUploading && onClose?.()}
                aria-hidden="true"
            />

            {/* Hidden File Inputs */}
            <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.epub,application/pdf,application/epub+zip"
                className="hidden"
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f);
                    e.target.value = '';
                }}
            />
            <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleCustomCoverChange}
            />

            {/* Modal Dialog Card */}
            <div
                className="relative w-full max-w-2xl rounded-3xl bg-[#181916] border border-[#2C2E29] shadow-2xl overflow-hidden z-10 transition-all my-auto text-[#EDE9DF]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header Gradient Accent */}
                <div className="h-1.5 w-full bg-gradient-to-r from-[#8E3038] via-[#D4AF37] to-[#8E3038]" />

                {/* Modal Title Bar */}
                <div className="px-6 py-5 sm:px-8 border-b border-[#2C2E29] flex items-center justify-between bg-[#141512]">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                            <i className="ph-bold ph-cloud-arrow-up text-xl"></i>
                        </div>
                        <div>
                            <h3 className="font-display font-black text-xl text-[#FAF7F0] tracking-tight">
                                Tải Lên Sách Cá Nhân
                            </h3>
                            <p className="font-metadata text-xs text-[#96938B]">
                                PDF & EPUB chỉ lưu trên trình duyệt này tại địa chỉ web hiện tại. Hãy giữ lại file gốc.
                            </p>
                        </div>
                    </div>
                    {!isUploading && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-full flex items-center justify-center bg-[#20221E] border border-[#2C2E29] text-[#96938B] hover:text-[#EDE9DF] hover:bg-[#282A24] transition-colors cursor-pointer"
                            aria-label="Đóng"
                        >
                            <i className="ph-bold ph-x text-base"></i>
                        </button>
                    )}
                </div>

                {/* ========================================================
                    TRƯỜNG HỢP 1: TẢI LÊN THÀNH CÔNG (SUCCESS STATE)
                   ======================================================== */}
                {uploadedBook ? (
                    <div className="p-8 text-center space-y-6">
                        <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-500 border border-emerald-500/40 flex items-center justify-center mx-auto text-3xl shadow-lg">
                            <i className="ph-bold ph-check"></i>
                        </div>

                        <div>
                            <span className="inline-block px-3 py-1 rounded-full text-xs font-bold font-metadata uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mb-2">
                                Tải lên thành công!
                            </span>
                            <h4 className="font-display font-black text-2xl text-[#FAF7F0]">
                                {uploadedBook.title}
                            </h4>
                            <p className="font-metadata text-xs text-[#96938B] mt-1">
                                Tác giả: <strong className="text-[#FAF7F0]">{uploadedBook.author}</strong> • Định dạng: <span className="font-bold text-[#D4AF37]">{uploadedBook.format}</span> ({uploadedBook.fileSize})
                            </p>
                        </div>

                        {/* Preview Card */}
                        <div className="flex items-center justify-center py-2">
                            <img
                                src={uploadedBook.coverUrl}
                                alt="Cover preview"
                                className="w-28 h-40 object-cover rounded-xl shadow-xl border border-[#2C2E29]"
                            />
                        </div>

                        <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center items-center">
                            <button
                                type="button"
                                onClick={handleReadNow}
                                style={{
                                    background: 'linear-gradient(135deg, #D4AF37 0%, #E6C65C 50%, #C59B27 100%)',
                                    color: '#141412',
                                    boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
                                }}
                                className="btn-gold w-full sm:w-auto px-6 py-3 rounded-2xl font-metadata font-black text-sm flex items-center justify-center gap-2 border border-[#D4AF37]/40 shadow-lg transition-transform hover:scale-105 cursor-pointer"
                            >
                                <i className="ph-bold ph-book-open text-lg"></i>
                                <span>Đọc Sách Ngay</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleGoToBookshelf}
                                className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-[#20221E] hover:bg-[#282A24] text-[#FAF7F0] border border-[#2C2E29] font-metadata font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                                <i className="ph-bold ph-books text-lg"></i>
                                <span>Vào Tủ Sách Cá Nhân</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setUploadedBook(null);
                                    setFile(null);
                                    setTitle('');
                                    setAuthor('');
                                    setCustomCoverUrl(null);
                                }}
                                className="w-full sm:w-auto px-4 py-3 rounded-2xl text-[#96938B] hover:text-[#FAF7F0] text-xs font-bold transition-colors cursor-pointer"
                            >
                                + Tải Thêm Sách Khác
                            </button>
                        </div>
                    </div>
                ) : (
                    /* ========================================================
                        TRƯỜNG HỢP 2: FORM TẢI LÊN FILE
                       ======================================================== */
                    <form onSubmit={handleUploadSubmit} className="p-6 sm:p-8 space-y-6">
                        {errorMsg && (
                            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-medium flex items-center gap-2.5">
                                <i className="ph-bold ph-warning-circle text-lg shrink-0"></i>
                                <span>{errorMsg}</span>
                            </div>
                        )}

                        {/* 1. Drag & Drop File Zone */}
                        <div
                            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={handleDrop}
                            onClick={() => fileInputRef.current?.click()}
                            className={`cursor-pointer rounded-2xl p-6 text-center border-2 border-dashed transition-all relative overflow-hidden group ${
                                isDragging
                                    ? 'border-[#D4AF37] bg-[#D4AF37]/10 scale-[1.01]'
                                    : file
                                    ? 'border-emerald-500/60 bg-emerald-500/10'
                                    : 'border-[#2C2E29] hover:border-[#D4AF37] bg-[#20221E]'
                            }`}
                        >
                            {file ? (
                                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-left">
                                    <div className="flex items-center gap-3.5">
                                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-white text-lg shrink-0 shadow-md ${
                                            file.name.toLowerCase().endsWith('.epub') ? 'bg-purple-600' : 'bg-rose-600'
                                        }`}>
                                            {file.name.toLowerCase().endsWith('.epub') ? 'EPUB' : 'PDF'}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="font-display font-bold text-sm text-[#FAF7F0] truncate max-w-xs sm:max-w-md">
                                                {file.name}
                                            </p>
                                            <p className="font-metadata text-xs text-[#96938B] mt-0.5">
                                                {(file.size / (1024 * 1024)).toFixed(2)} MB • Sẵn sàng nạp vào hệ thống
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            fileInputRef.current?.click();
                                        }}
                                        className="shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#141512] hover:bg-[#1C1E1A] text-[#FAF7F0] border border-[#2C2E29] transition-colors cursor-pointer"
                                    >
                                        Đổi tệp khác
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-2.5">
                                    <div className="w-14 h-14 rounded-2xl bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/40 flex items-center justify-center mx-auto text-2xl group-hover:scale-110 transition-transform">
                                        <i className="ph-bold ph-file-arrow-up"></i>
                                    </div>
                                    <div>
                                        <p className="font-display font-bold text-sm text-[#FAF7F0]">
                                            Kéo thả file sách vào đây hoặc <span className="text-[#D4AF37] underline underline-offset-4">duyệt từ máy tính</span>
                                        </p>
                                        <p className="font-metadata text-xs text-[#96938B] mt-1">
                                            Hỗ trợ định dạng <strong>.PDF</strong> và <strong>.EPUB</strong> (Tối đa 100MB)
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* 2. Metadata Inputs */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label className="block font-metadata text-xs font-bold text-[#FAF7F0]">
                                    Tên tác phẩm / Tiêu đề <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="VD: Hoàng Tử Bé, Lập trình React..."
                                    className="w-full px-4 py-2.5 rounded-xl text-xs font-medium bg-[#20221E] border border-[#2C2E29] focus:border-[#D4AF37] focus:outline-none text-[#FAF7F0] placeholder-[#807D75] transition-colors"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className="block font-metadata text-xs font-bold text-[#FAF7F0]">
                                    Tác giả
                                </label>
                                <input
                                    type="text"
                                    value={author}
                                    onChange={(e) => setAuthor(e.target.value)}
                                    placeholder="VD: Antoine de Saint-Exupéry hoặc Cá nhân"
                                    className="w-full px-4 py-2.5 rounded-xl text-xs font-medium bg-[#20221E] border border-[#2C2E29] focus:border-[#D4AF37] focus:outline-none text-[#FAF7F0] placeholder-[#807D75] transition-colors"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className="block font-metadata text-xs font-bold text-[#FAF7F0]">
                                    Thể loại / Chủ đề
                                </label>
                                <select
                                    value={category}
                                    onChange={(e) => setCategory(e.target.value)}
                                    className="w-full px-4 py-2.5 rounded-xl text-xs font-medium bg-[#20221E] border border-[#2C2E29] focus:border-[#D4AF37] focus:outline-none text-[#FAF7F0] transition-colors"
                                >
                                    {CATEGORIES.map((cat) => (
                                        <option key={cat} value={cat} className="bg-[#20221E] text-[#FAF7F0]">{cat}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-1.5">
                                <label className="block font-metadata text-xs font-bold text-[#FAF7F0]">
                                    Màu sắc bìa tự sinh (Theme)
                                </label>
                                <div className="grid grid-cols-4 gap-2 pt-0.5">
                                    {COVER_THEMES.map((th) => (
                                        <button
                                            key={th.id}
                                            type="button"
                                            onClick={() => {
                                                setCoverTheme(th.id);
                                                setCustomCoverUrl(null);
                                            }}
                                            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                                                coverTheme === th.id && !customCoverUrl
                                                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 shadow-sm text-[#D4AF37]'
                                                    : 'border-[#2C2E29] bg-[#20221E] text-[#96938B] hover:border-stone-500'
                                            }`}
                                        >
                                            <span className={`w-2.5 h-2.5 rounded-full bg-gradient-to-tr ${th.color}`}></span>
                                            <span className="truncate">{th.name}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* 3. Cover Preview & Custom Image Button */}
                        <div className="rounded-2xl p-4 bg-[#20221E] border border-[#2C2E29] flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <img
                                    src={previewCoverUrl}
                                    alt="Preview"
                                    className="w-12 h-16 object-cover rounded-lg shadow-sm border border-[#2C2E29]"
                                />
                                <div>
                                    <p className="font-metadata text-xs font-bold text-[#FAF7F0]">
                                        Ảnh bìa sách tự động
                                    </p>
                                    <p className="font-metadata text-[11px] text-[#96938B]">
                                        Tự sinh bìa sang trọng hoặc tải ảnh bìa riêng của bạn
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => coverInputRef.current?.click()}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[#2C2E29] bg-[#141512] hover:border-[#D4AF37] text-[#FAF7F0] transition-colors cursor-pointer"
                            >
                                {customCoverUrl ? 'Đổi ảnh bìa' : '+ Chọn ảnh riêng'}
                            </button>
                        </div>

                        {/* 4. Upload Progress Bar */}
                        {isUploading && (
                            <div className="space-y-2">
                                <div className="flex justify-between text-xs font-bold text-[#D4AF37]">
                                    <span>Đang nạp file vào thư viện cá nhân...</span>
                                    <span>{uploadProgress}%</span>
                                </div>
                                <div className="h-2 w-full rounded-full bg-[#141512] border border-[#2C2E29] overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-[#8E3038] via-[#D4AF37] to-[#F5D061] transition-all duration-200 rounded-full"
                                        style={{ width: `${uploadProgress}%` }}
                                    />
                                </div>
                            </div>
                        )}

                        {/* 5. Footer Buttons */}
                        <div className="pt-2 flex items-center justify-end gap-3 border-t border-[#2C2E29]">
                            <button
                                type="button"
                                disabled={isUploading}
                                onClick={onClose}
                                className="px-5 py-2.5 rounded-xl text-xs font-bold text-[#96938B] hover:text-[#FAF7F0] hover:bg-[#20221E] transition-colors cursor-pointer"
                            >
                                Hủy bỏ
                            </button>
                            <button
                                type="submit"
                                disabled={!file || isUploading}
                                style={{
                                    background: !file || isUploading ? undefined : 'linear-gradient(135deg, #D4AF37 0%, #E6C65C 50%, #C59B27 100%)',
                                    color: !file || isUploading ? undefined : '#141412',
                                    boxShadow: !file || isUploading ? undefined : '0 4px 14px rgba(0,0,0,0.4)',
                                }}
                                className={`px-6 py-2.5 rounded-xl font-metadata font-black text-xs flex items-center gap-2 transition-all cursor-pointer ${
                                    !file || isUploading
                                        ? 'bg-stone-800 text-stone-500 cursor-not-allowed border border-[#2C2E29]'
                                        : 'btn-gold border border-[#D4AF37]/40 hover:brightness-110 active:scale-95'
                                }`}
                            >
                                {isUploading ? (
                                    <>
                                        <div className="w-3.5 h-3.5 border-2 border-[#111210] border-t-transparent rounded-full animate-spin" />
                                        <span>Đang xử lý...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="ph-bold ph-check text-sm"></i>
                                        <span>Lưu & Tải Lên Tủ Sách</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}
