export const cartThemeStyles = `
    html:not(.dark) .bg-paper-surface { background-color: #FFFEFA; }
    html:not(.dark) .bg-paper-200 { background-color: #EAE5D9; }
    html:not(.dark) .bg-paper { background-color: #F7F4EE; }
    html:not(.dark) .bg-wine { background-color: #8E3038; }
    html:not(.dark) .bg-gold { background-color: #B8860B; }
    html:not(.dark) .text-ink { color: #1E1F1D; }
    html:not(.dark) .text-ink-muted { color: #66645E; }
    html:not(.dark) .border-paper-border { border-color: #E3DDD0; }

    html.dark .bg-night-bg { background-color: #111210 !important; }
    html.dark .bg-night-surface { background-color: #181916 !important; }
    html.dark .bg-night-card { background-color: #20221E !important; }
    html.dark .border-night-border { border-color: #2C2E29 !important; }
    html.dark .text-night-text { color: #EDE9DF !important; }
    html.dark .text-night-muted { color: #96938B !important; }
    html.dark [class*="bg-paper-surface"] { background-color: #181916 !important; }
    html.dark [class*="text-ink"] { color: #EDE9DF !important; }
    html.dark [class*="border-paper-border"] { border-color: #2C2E29 !important; }
    .dark .dark\\:bg-paper-surface { background-color: #FFFEFA; }
    .dark .dark\\:bg-paper-200 { background-color: #EAE5D9; }
    .dark .dark\\:bg-night-surface { background-color: #181916; }
    .dark .dark\\:bg-night-card { background-color: #20221E; }
    .dark .dark\\:bg-night-bg { background-color: #111210; }
    .dark .dark\\:text-night-text { color: #EDE9DF; }
    .dark .dark\\:text-night-muted { color: #96938B; }
    .dark .dark\\:text-gold { color: #B8860B; }
    .dark .dark\\:bg-gold { background-color: #D4AF37; }
    .dark .dark\\:text-night-bg { color: #111210; }
    .dark .dark\\:border-night-border { border-color: #2C2E29; }

    html:not(.dark) #btn-checkout {
        background: linear-gradient(135deg, #8E3038 0%, #A83B46 100%) !important;
        color: #FFFFFF !important;
        border: 1px solid rgba(168, 59, 70, 0.45) !important;
    }
    html.dark #btn-checkout {
        background: linear-gradient(135deg, #D4AF37 0%, #E6C65C 50%, #C59B27 100%) !important;
        color: #141412 !important;
        border: 1px solid rgba(212, 175, 55, 0.55) !important;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45), 0 2px 6px rgba(212, 175, 55, 0.25) !important;
    }
    #btn-checkout:hover:not(:disabled) {
        filter: brightness(1.07);
    }
`;

export const cartStyles = "/* ========================================================\n           TYPOGRAPHY & CSS VARIABLES (STRICTLY IDENTICAL TO HOME)\n           ======================================================== */\n        :root {\n            --font-display: \"Inter\", sans-serif;\n            --font-ui: \"Inter\", sans-serif;\n            --font-metadata: \"Roboto\", sans-serif;\n            --font-editorial: \"Open Sans\", sans-serif;\n        }\n\n        html {\n            scroll-behavior: smooth;\n        }\n\n        body {\n            font-family: var(--font-ui);\n            background-color: #F7F4EE;\n            color: #1E1F1D;\n            overflow-x: hidden;\n            -webkit-font-smoothing: antialiased;\n            transition: background-color 0.4s ease, color 0.4s ease;\n        }\n\n        .dark body {\n            background-color: #111210;\n            color: #EDE9DF;\n        }\n\n        /* Subtle paper grain texture */\n        .paper-grain {\n            background-image: radial-gradient(rgba(30, 31, 29, 0.04) 1px, transparent 0);\n            background-size: 24px 24px;\n        }\n        .dark .paper-grain {\n            background-image: radial-gradient(rgba(237, 233, 223, 0.03) 1px, transparent 0);\n            background-size: 24px 24px;\n        }\n\n        /* Starry background in Dark Mode */\n        #starry-background {\n            position: fixed;\n            top: 0;\n            left: 0;\n            width: 100%;\n            height: 100%;\n            pointer-events: none;\n            z-index: 0;\n            opacity: 0;\n            transition: opacity 0.5s ease;\n        }\n        .dark #starry-background {\n            opacity: 1;\n        }\n        .star {\n            position: absolute;\n            background: white;\n            border-radius: 50%;\n            opacity: 0.3;\n            animation: twinkle var(--duration, 4s) infinite ease-in-out;\n        }\n        @keyframes twinkle {\n            0%, 100% { opacity: 0.2; transform: scale(0.8); }\n            50% { opacity: 0.8; transform: scale(1.2); }\n        }\n\n        /* Glassmorphism Navbar */\n        .glass-nav {\n            background: rgba(247, 244, 238, 0.88);\n            backdrop-filter: blur(14px);\n            -webkit-backdrop-filter: blur(14px);\n            border-color: rgba(227, 221, 208, 0.8);\n        }\n        .dark .glass-nav {\n            background: rgba(17, 18, 16, 0.90);\n            backdrop-filter: blur(14px);\n            -webkit-backdrop-filter: blur(14px);\n            border-color: rgba(44, 46, 41, 0.8);\n        }\n\n        /* Custom luxury checkbox matching theme */\n        .luxury-checkbox {\n            appearance: none;\n            -webkit-appearance: none;\n            width: 20px;\n            height: 20px;\n            border: 2px solid #C5B7A1;\n            border-radius: 5px;\n            outline: none;\n            cursor: pointer;\n            position: relative;\n            background-color: transparent;\n            transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);\n            display: inline-flex;\n            align-items: center;\n            justify-content: center;\n            flex-shrink: 0;\n        }\n        .dark .luxury-checkbox {\n            border-color: #4A5B74;\n        }\n        .luxury-checkbox:checked {\n            background-color: #8E3038;\n            border-color: #8E3038;\n        }\n        .dark .luxury-checkbox:checked {\n            background-color: #D4AF37;\n            border-color: #D4AF37;\n        }\n        .luxury-checkbox:checked::after {\n            content: '';\n            width: 5px;\n            height: 10px;\n            border: solid white;\n            border-width: 0 2px 2px 0;\n            transform: rotate(45deg) translate(-1px, -1px);\n            display: block;\n        }\n        .dark .luxury-checkbox:checked::after {\n            border-color: #111210;\n        }\n\n        /* Select option dark/light theme support */\n        select option {\n            background-color: #FFFEFA;\n            color: #111210;\n        }\n        .dark select option {\n            background-color: #181916;\n            color: #F5F2EB;\n        }\n\n        /* Horizontal Shelf Scrollbar Hidden */\n        .shelf-scroll-container {\n            display: flex;\n            gap: 1.25rem;\n            overflow-x: auto;\n            scroll-behavior: smooth;\n            -ms-overflow-style: none;\n            scrollbar-width: none;\n            padding: 0.25rem 0.25rem 0.75rem 0.25rem;\n        }\n        .shelf-scroll-container::-webkit-scrollbar {\n            display: none;\n        }\n\n        /* Gift Progress Animated Stripes */\n        .progress-striped {\n            background-image: repeating-linear-gradient(\n                45deg,\n                rgba(255, 255, 255, 0.18),\n                rgba(255, 255, 255, 0.18) 10px,\n                transparent 10px,\n                transparent 20px\n            );\n            background-size: 28px 28px;\n            animation: moveStripes 2s linear infinite;\n        }\n        @keyframes moveStripes {\n            from { background-position: 0 0; }\n            to { background-position: 28px 0; }\n        }\n\n        /* Toast notification */\n        #toast-notification {\n            position: fixed;\n            bottom: 28px;\n            right: 28px;\n            z-index: 100;\n            transform: translateY(120%);\n            opacity: 0;\n            transition: all 0.35s cubic-bezier(0.16, 1, 0.3, 1);\n            pointer-events: none;\n        }\n        #toast-notification.show {\n            transform: translateY(0);\n            opacity: 1;\n            pointer-events: auto;\n        }\n\n        /* Scroll to Top Floating Button */\n        #btnScrollToTop {\n            position: fixed;\n            bottom: 24px;\n            right: 84px;\n            width: 44px;\n            height: 44px;\n            border-radius: 9999px;\n            background-color: #8E3038;\n            color: #ffffff;\n            display: flex;\n            align-items: center;\n            justify-content: center;\n            box-shadow: 0 4px 14px rgba(142, 48, 56, 0.35);\n            cursor: pointer;\n            z-index: 40;\n            opacity: 0;\n            visibility: hidden;\n            pointer-events: none;\n            transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);\n        }\n        .dark #btnScrollToTop {\n            background-color: #D4AF37;\n            color: #111210;\n            box-shadow: 0 4px 14px rgba(212, 175, 55, 0.35);\n        }\n        #btnScrollToTop.visible {\n            opacity: 1;\n            visibility: visible;\n            pointer-events: auto;\n        }\n        #btnScrollToTop:hover {\n            transform: translateY(-3px);\n        }\n\n        /* Custom luxury scrollbar for cart items */\n        #cart-items-scroll-wrapper {\n            scrollbar-width: thin;\n            scrollbar-color: rgba(142, 48, 56, 0.3) transparent;\n            scrollbar-gutter: stable;\n            max-height: 604px;\n            padding-top: 2px;\n            padding-bottom: 8px;\n        }\n        .dark #cart-items-scroll-wrapper {\n            scrollbar-color: rgba(212, 175, 55, 0.3) transparent;\n        }\n        #cart-items-scroll-wrapper::-webkit-scrollbar {\n            width: 10px;\n        }\n        #cart-items-scroll-wrapper::-webkit-scrollbar-track {\n            background: transparent;\n        }\n        #cart-items-scroll-wrapper::-webkit-scrollbar-thumb {\n            background-color: rgba(142, 48, 56, 0.25);\n            border-radius: 9999px;\n            border: 2px solid transparent;\n            background-clip: content-box;\n        }\n        .dark #cart-items-scroll-wrapper::-webkit-scrollbar-thumb {\n            background-color: rgba(212, 175, 55, 0.25);\n        }\n        #cart-items-scroll-wrapper::-webkit-scrollbar-thumb:hover {\n            background-color: rgba(142, 48, 56, 0.5);\n        }\n        .dark #cart-items-scroll-wrapper::-webkit-scrollbar-thumb:hover {\n            background-color: rgba(212, 175, 55, 0.5);\n        }\n        #cart-toolbar {\n            width: calc(100% - 10px);\n        }\n\n        /* Book cover luxury styling with rounded corners on all 4 sides */\n        .cart-book-cover {\n            border-radius: 12px !important;\n            overflow: hidden !important;\n            isolation: isolate !important;\n            transform: translateZ(0);\n        }\n        .cart-book-cover img {\n            border-radius: 12px !important;\n            width: 100%;\n            height: 100%;\n            object-fit: cover;\n            display: block;\n        }\n\n        /* Chatbot widget */\n        #chatbot-container {\n            position: fixed;\n            bottom: 24px;\n            right: 24px;\n            z-index: 50;\n        }\n        #chat-window {\n            position: absolute;\n            bottom: 60px;\n            right: 0;\n            width: 380px;\n            height: 520px;\n            max-width: calc(100vw - 32px);\n            background: #FFFEFA;\n            border: 1px solid #E3DDD0;\n            border-radius: 18px;\n            box-shadow: 0 20px 45px rgba(0,0,0,0.18);\n            display: flex;\n            flex-direction: column;\n            overflow: hidden;\n            transform: scale(0.92) translateY(20px);\n            opacity: 0;\n            pointer-events: none;\n            transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);\n        }\n        .dark #chat-window {\n            background: #181916;\n            border-color: #2C2E29;\n            box-shadow: 0 20px 45px rgba(0,0,0,0.5);\n        }\n        #chat-window.open {\n            transform: scale(1) translateY(0);\n            opacity: 1;\n            pointer-events: auto;\n        }";

export const inlinePageStyle1 = `
                #trending-cart-shelf {
                    padding-top: 2rem !important;
                    padding-bottom: 1.5rem !important;
                    padding-left: 0.75rem !important;
                    padding-right: 0.75rem !important;
                    margin-top: -1rem;
                }
                #trending-cart-shelf > div {
                    position: relative;
                    z-index: 1;
                }
                #trending-cart-shelf > div:hover {
                    z-index: 25;
                }
                .trending-cart-card {
                    transform-origin: center bottom;
                }
            `;
