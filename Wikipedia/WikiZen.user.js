// ==UserScript==
// @name        WikiZen: Wikipedia skin
// @namespace   https://github.com/ContextArchitect
// @description The definitive, scientifically-tuned dark reading experience for Wikipedia. Features a 2-channel text mixer, link rescue, and rigorous layout sanitation.
// @author      Yours
// @version     1.0.0
// @match       https://*.wikipedia.org/*
// @grant       GM_addStyle
// @run-at      document-start
// ==/UserScript==

(function() {
    'use strict';

    /* ==========================================================================
       1. ARCHITECTURE & CONFIGURATION
       ==========================================================================

       PHILOSOPHY:
       Standard Dark Modes fail because they treat all text equally.
       WikiZen treats the article as a "Soundboard" with distinct channels:
       1. Body Channel: The narrative text (Needs to be large, readable, serif).
       2. Data Channel: The density (Tables, Infoboxes, Sidebars). Needs to be compact sans-serif.
       3. Title Channel: Native (Left untouched to preserve semantic hierarchy).

       PALETTE THEORY:
       We avoid Pure Black (#000) and Pure White (#FFF).
       - Background: #1d2021 (Soft Charcoal) reduces "halation" (fuzziness) for astigmatism.
       - Text: #ebdbb2 (Warm Ivory) mimics the reflectance of book paper, reducing blue-light strain.
       - Links: #83a598 (Sage) avoids "chromatic aberration" common with blue links on dark backgrounds.
    */

    const STORAGE_KEY = 'wikizen_gold_settings';

    // The "Factory Settings" for the Reset button
    const DEFAULTS = {
        body: 18, // Pixels. Optimal for 60-70cm viewing distance.
        data: 14  // Pixels. Compact enough for complex tables.
    };

    const CONFIG = {
        fontBody: "'Merriweather', 'Georgia', serif", // High x-height serifs guide the eye horizontally.
        fontUI:   "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        layoutWidth: "1250px" // Constrains the eye-scanning width to prevent fatigue.
    };

    // Load User State or Fallback to Defaults
    let settings = JSON.parse(localStorage.getItem(STORAGE_KEY)) || { ...DEFAULTS };


    /* ==========================================================================
       2. THE STYLESHEET (The Engine)
       ========================================================================== */

    const ZEN_STYLES = `
        /* --- DYNAMIC VARIABLES ---
           These are updated in real-time by the Mixer Panel.
        */
        :root {
            --wz-body-px:   ${settings.body}px;
            --wz-data-px:   ${settings.data}px;
        }

        /* --- PALETTE INJECTION ---
           We override Wikipedia's CSS variables AND force values with !important
           to ensure our palette wins against their "Dark Mode" A/B tests.
        */
        :root {
            --background-color-base:       #1d2021 !important;
            --color-base:                  #ebdbb2 !important;
            --background-color-neutral-subtle: #282828 !important; /* Panel BG */
            --background-color-interactive-subtle: #32302f !important;
            --border-color-base:           #3c3836 !important;

            /* LINK RESCUE: Direct Hex Injection */
            --color-link:                  #83a598 !important;
            --color-link-visited:          #d3869b !important;
            --color-progressive:           #83a598 !important;
        }

        /* --- GLOBAL LINK ENFORCEMENT ---
           Wikipedia tables often hardcode link colors. We brute-force them back to Sage Green.
        */
        a,
        .mw-parser-output a.extiw,
        .mw-parser-output a.external,
        .sidebar a, .wikitable a, .infobox a {
            color: #83a598 !important;
        }
        a:visited, .sidebar a:visited, .wikitable a:visited {
            color: #d3869b !important;
        }

        /* --- THE SANITIZER ---
           Removes inline styles (e.g., style="background:#eaeaff") often found in
           older templates (like Logic/Math sidebars) that break dark mode.
        */
        .sidebar th, .sidebar td,
        .wikitable th, .wikitable td,
        .infobox th, .infobox td,
        .navbox th, .navbox td,
        .sidebar-heading, .sidebar-title {
            background-color: #282828 !important;
            background: #282828 !important;
            border-color: #3c3836 !important;
            background-image: none !important; /* Kills gradients */
            color: #ebdbb2 !important;
        }

        /* --- CHANNEL 1: BODY TEXT ---
           The main reading experience. Controlled by the "Body" slider.
        */
        .mw-body-content p,
        .mw-parser-output > ul,
        .mw-parser-output > ol,
        .mw-parser-output > dl {
            font-size: var(--wz-body-px) !important;
            line-height: 1.8; /* Generous spacing for readability */
            font-family: ${CONFIG.fontBody};
            color: #ebdbb2;
            max-width: 100% !important;
        }

        /* --- CHANNEL 2: DATA DENSITY ---
           Tables, Infoboxes, and Footnotes. Controlled by the "Data" slider.
           Kept smaller to preserve layout integrity.
        */
        .infobox, .wikitable, .thumbcaption, .reference-text, .reflist,
        .catlinks, .navbox, .sidebar, .sidebar-content, .sidebar-heading {
            font-size: var(--wz-data-px) !important;
            line-height: 1.5;
            font-family: ${CONFIG.fontUI} !important;
        }

        /* --- CHANNEL 3: TITLES (NATIVE) ---
           ARCHITECTURAL NOTE:
           The Titles aren't changing with sliders in this version.
           Earlier attempts to override headers broke the layout because modern Wikipedia
           uses highly specific nested selectors (Vector 2022).

           Future Improvement: Instead of a manual slider, future versions should bind
           Header sizes to the Body Text slider using a Modular Scale ratio (1.5x)
           to ensure typographic harmony without user intervention.
        */
        h1, h2, h3, h4, h5, h6, .mw-heading, #firstHeading {
            font-family: ${CONFIG.fontUI} !important;
            color: #fbf1c7 !important; /* Warm Header Color */
            font-weight: 600 !important;
            border-bottom: none !important;
            margin-top: 1.5em !important;
            line-height: 1.3 !important;
        }

        /* --- UI POLISH & ROUNDING --- */
        .mw-content-container, .mw-header .mw-header-container {
            max-width: ${CONFIG.layoutWidth} !important;
            margin: 0 auto !important;
        }

        /* Round all the sharp corners */
        .vector-menu-content, .mw-ui-button, .cdx-text-input__input,
        .infobox, .wikitable, .thumbinner, .toc, .catlinks, .navbox,
        .sidebar, .mwe-popups {
            border-radius: 8px !important;
            background-color: #282828 !important;
            border: 1px solid #3c3836 !important;
        }

        .cdx-search-input__input-wrapper {
            border-radius: 20px !important;
            background-color: #282828 !important;
            border: 1px solid #3c3836 !important;
        }

        /* Fix Popup Cards text color */
        .mwe-popups .mwe-popups-extract { color: #ebdbb2 !important; }

        /* Intelligent Image Dimming (Sepia) */
        .mw-file-element, .thumbimage {
            opacity: 0.9;
            transition: opacity 0.3s ease;
            border-radius: 6px;
            background: #fff;
            filter: sepia(10%); /* Blends images into the warm theme */
        }
        .mw-file-element:hover, .thumbimage:hover { opacity: 1; filter: sepia(0%); }

        /* --- MIXER PANEL UI --- */
        #wz-mixer-panel {
            position: fixed; bottom: 20px; right: 20px;
            background: #282828; padding: 15px; border-radius: 12px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.5);
            border: 1px solid #3c3836;
            z-index: 99999; font-family: ${CONFIG.fontUI}; color: #ebdbb2;
            width: 220px; opacity: 0.3; transition: opacity 0.3s;
            user-select: none;
        }
        #wz-mixer-panel:hover { opacity: 1; }

        /* Minimized State (The "Aa" Button) */
        #wz-mixer-panel.minimized {
            width: 40px; height: 40px; padding: 0;
            display: flex; align-items: center; justify-content: center;
            border-radius: 50%; cursor: pointer; overflow: hidden;
        }
        #wz-mixer-panel.minimized .wz-wrapper { display: none; }
        #wz-mixer-panel.minimized::after { content: "Aa"; font-weight: bold; }

        /* Panel Internals */
        .wz-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
        .wz-label { font-size: 0.85em; font-weight: bold; color: #928374; width: 50px;}
        .wz-val { font-size: 0.85em; width: 35px; text-align: right; color: #83a598;}

        input[type=range] { -webkit-appearance: none; background: transparent; width: 80px; }
        input[type=range]::-webkit-slider-thumb {
            -webkit-appearance: none; height: 14px; width: 14px;
            border-radius: 50%; background: #83a598; margin-top: -5px; cursor: pointer;
        }
        input[type=range]::-webkit-slider-runnable-track {
            width: 100%; height: 4px; background: #504945; border-radius: 2px;
        }

        .wz-head {
            font-size: 0.9em; text-transform: uppercase; letter-spacing: 1px;
            margin-bottom: 10px; padding-bottom: 5px; border-bottom: 1px solid #3c3836;
            color: #fbf1c7; display: flex; justify-content: space-between; cursor: pointer;
        }

        .wz-reset {
            text-align: center; font-size: 0.75em; color: #928374;
            cursor: pointer; margin-top: 15px; padding-top: 10px; border-top: 1px dashed #3c3836;
        }
        .wz-reset:hover { color: #d3869b; }
    `;

    GM_addStyle(ZEN_STYLES);


    /* ==========================================================================
       3. LOGIC & INTERACTION
       ========================================================================== */

    function init() {
        // Create the Panel UI
        const panel = document.createElement('div');
        panel.id = 'wz-mixer-panel';
        panel.className = 'minimized'; // Start small

        panel.innerHTML = `
            <div class="wz-wrapper">
                <div class="wz-head" id="wz-toggle">
                    <span>Mixer</span><span>&times;</span>
                </div>

                <!-- BODY SLIDER -->
                <div class="wz-row">
                    <span class="wz-label">Body</span>
                    <input type="range" id="wz-s-body" min="14" max="24" step="1" value="${settings.body}">
                    <span id="wz-v-body" class="wz-val">${settings.body}px</span>
                </div>

                <!-- DATA SLIDER -->
                <div class="wz-row">
                    <span class="wz-label">Data</span>
                    <input type="range" id="wz-s-data" min="10" max="18" step="1" value="${settings.data}">
                    <span id="wz-v-data" class="wz-val">${settings.data}px</span>
                </div>

                <!-- RESET BUTTON -->
                <div class="wz-reset" id="wz-btn-reset">Reset to Defaults</div>
            </div>
        `;
        document.body.appendChild(panel);

        // --- Interaction Handlers ---

        // 1. Toggle Min/Max state
        panel.addEventListener('click', (e) => {
            if (panel.classList.contains('minimized')) {
                panel.classList.remove('minimized');
            } else if (e.target.closest('#wz-toggle')) {
                panel.classList.add('minimized');
            }
        });

        // 2. Core Update Function
        // Applies changes to CSS Variables and saves to LocalStorage
        const updateState = (key, val) => {
            // Update Internal State
            settings[key] = parseInt(val, 10);

            // Update CSS Variable (Real-time render)
            let cssVar = key === 'body' ? '--wz-body-px' : '--wz-data-px';
            document.documentElement.style.setProperty(cssVar, settings[key] + 'px');

            // Update Panel Display Text
            const displayEl = document.getElementById(`wz-v-${key}`);
            if (displayEl) displayEl.innerText = settings[key] + 'px';

            // Save
            localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        };

        // 3. Reset Functionality
        document.getElementById('wz-btn-reset').addEventListener('click', () => {
            // Revert to DEFAULTS
            const bodyInput = document.getElementById('wz-s-body');
            const dataInput = document.getElementById('wz-s-data');

            // Force Input Values
            bodyInput.value = DEFAULTS.body;
            dataInput.value = DEFAULTS.data;

            // Trigger Updates
            updateState('body', DEFAULTS.body);
            updateState('data', DEFAULTS.data);
        });

        // 4. Input Listeners
        document.getElementById('wz-s-body').addEventListener('input', (e) => updateState('body', e.target.value));
        document.getElementById('wz-s-data').addEventListener('input', (e) => updateState('data', e.target.value));
    }

    // Launch when DOM is ready
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
