// ==UserScript==
// @name         IG Premium Outlier Deck (Micro-HUD + Loop Update)
// @namespace    http://tampermonkey.net/
// @version      15.0
// @description  Hunts down unmounted React nodes, features a micro-HUD, and bridges the video player directly back to the outlier list.
// @match        https://www.instagram.com/*/reels/
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // --- 1. Global State Vault ---
    const harvestedReels = new Map();
    let globalHarvestCounter = 0;
    let activeOutlierList = [];
    let activeOutlierIndex = -1;

    // --- 2. Inject Premium CSS ---
    const style = document.createElement('style');
    style.innerHTML = `
        /* Deck Styles */
        .ig-outlier-deck {
            transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s ease;
            transform: translateY(0);
        }
        .ig-deck-hidden { transform: translateY(-100%) !important; }
        .ig-deck-scroll::-webkit-scrollbar { height: 8px; }
        .ig-deck-scroll::-webkit-scrollbar-track { background: transparent; }
        .ig-deck-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.2); border-radius: 10px; }
        .ig-deck-scroll::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.4); }
        .ig-outlier-card {
            transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.3s ease;
            cursor: pointer;
        }
        .ig-outlier-card:hover {
            transform: translateY(-6px) scale(1.02);
            box-shadow: 0 16px 32px rgba(0,0,0,0.6);
        }
        #ig-toast {
            position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
            background: rgba(0,0,0,0.9); color: white; padding: 12px 24px;
            border-radius: 30px; z-index: 9999; font-family: system-ui;
            font-weight: 600; display: none; box-shadow: 0 4px 15px rgba(0,0,0,0.5);
            border: 1px solid rgba(255,255,255,0.2);
        }
        @keyframes subtlePulse {
            0% { box-shadow: 0 0 0 0 rgba(255, 8, 68, 0.4); }
            70% { box-shadow: 0 0 0 10px rgba(255, 8, 68, 0); }
            100% { box-shadow: 0 0 0 0 rgba(255, 8, 68, 0); }
        }

        /* Micro-HUD Styles */
        #ig-outlier-nav {
            position: fixed; top: 16px; left: 16px;
            z-index: 10000; display: none; background: rgba(0,0,0,0.85);
            padding: 8px 14px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.2);
            backdrop-filter: blur(10px); gap: 10px; align-items: center; color: white;
            box-shadow: 0 4px 20px rgba(0,0,0,0.6); font-family: system-ui; font-size: 13px;
        }
        .ig-nav-btn {
            background: transparent; border: none; color: white; font-weight: bold;
            cursor: pointer; font-size: 14px; display: flex; align-items: center; justify-content: center;
            padding: 4px; transition: color 0.2s, transform 0.1s;
        }
        .ig-nav-btn:hover:not(:disabled) { color: #ff0844; transform: scale(1.15); }
        .ig-nav-btn:disabled { color: rgba(255,255,255,0.2); cursor: not-allowed; }
        .ig-nav-divider { width: 1px; height: 16px; background: rgba(255,255,255,0.2); margin: 0 2px; }
        #ig-nav-status { font-weight: 700; width: 45px; text-align: center; font-variant-numeric: tabular-nums; }
    `;
    document.head.appendChild(style);

    // --- 3. Utilities ---
    function extractReelId(url) {
        const match = url.match(/\/reel\/([A-Za-z0-9_-]+)/);
        return match ? match[1] : null;
    }

    function parseIGNumber(str) {
        if (!str) return 0;
        str = str.replace(/,/g, '').trim().toUpperCase();
        let multiplier = 1;
        if (str.endsWith('K')) multiplier = 1000;
        if (str.endsWith('M')) multiplier = 1000000;
        return Math.round(parseFloat(str) * multiplier) || 0;
    }

    function getMedian(arr) {
        if (arr.length === 0) return 0;
        const sorted = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function showToast(message, duration = 2000) {
        let toast = document.getElementById('ig-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'ig-toast';
            document.body.appendChild(toast);
        }
        toast.innerText = message;
        toast.style.display = 'block';
        if (duration > 0) setTimeout(() => toast.style.display = 'none', duration);
    }

    function simulateReactClick(element) {
        const events = ['mousedown', 'mouseup', 'click'];
        events.forEach(eventType => {
            const event = new MouseEvent(eventType, {
                view: window, bubbles: true, cancelable: true, buttons: 1
            });
            element.dispatchEvent(event);
        });
    }

    function closeIGPopup() {
        const closeIcon = document.querySelector('svg[aria-label="Close"]');
        if (closeIcon && closeIcon.closest('button')) {
            simulateReactClick(closeIcon.closest('button'));
        } else {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
        }
    }

    // --- 4. Main UI Elements (Deck & Identify Button) ---
    const btn = document.createElement('button');
    Object.assign(btn.style, {
        position: 'fixed', bottom: '24px', left: '24px', zIndex: '101',
        background: 'linear-gradient(135deg, #ff0844 0%, #ffb199 100%)', color: '#fff',
        border: '1px solid rgba(255,255,255,0.2)', padding: '14px 28px', borderRadius: '30px',
        fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: '15px',
        fontWeight: '700', cursor: 'pointer', backdropFilter: 'blur(10px)',
        animation: 'subtlePulse 3s infinite'
    });
    btn.innerHTML = `<span style="margin-right:8px; font-size:18px;">✨</span> Identify Outliers (0)`;
    document.body.appendChild(btn);

    const deckWrapper = document.createElement('div');
    deckWrapper.className = 'ig-outlier-deck ig-deck-hidden';
    Object.assign(deckWrapper.style, {
        position: 'fixed', top: '0', left: '0', width: '100vw',
        background: 'rgba(15, 15, 15, 0.85)', borderBottom: '1px solid rgba(255,255,255,0.1)',
        zIndex: '100', display: 'none', flexDirection: 'column',
        backdropFilter: 'blur(20px) saturate(150%)', padding: '24px 0',
        boxShadow: '0 10px 40px rgba(0,0,0,0.8)'
    });

    const deckHeader = document.createElement('div');
    Object.assign(deckHeader.style, {
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: '0 40px', marginBottom: '20px', fontFamily: 'system-ui, -apple-system, sans-serif'
    });
    deckWrapper.appendChild(deckHeader);

    const deckScroll = document.createElement('div');
    deckScroll.className = 'ig-deck-scroll';
    Object.assign(deckScroll.style, {
        display: 'flex', overflowX: 'auto', gap: '20px', padding: '10px 40px 20px 40px',
        alignItems: 'center', scrollBehavior: 'smooth'
    });
    deckWrapper.appendChild(deckScroll);
    document.body.appendChild(deckWrapper);

    // --- 5. Micro-HUD Elements ---
    const navHud = document.createElement('div');
    navHud.id = 'ig-outlier-nav';
    // Using simple icons with title attributes for hover-tooltips
    navHud.innerHTML = `
        <button class="ig-nav-btn" id="ig-nav-prev" title="Previous (Option+O)">◄</button>
        <span id="ig-nav-status"></span>
        <button class="ig-nav-btn" id="ig-nav-next" title="Next (Option+P)">►</button>
        <div class="ig-nav-divider"></div>
        <button class="ig-nav-btn" id="ig-nav-list" title="Back to List" style="font-size:18px;">≣</button>
        <div class="ig-nav-divider"></div>
        <button class="ig-nav-btn" id="ig-nav-close-mode" title="Close Video" style="color:#ffb199; font-size:16px;">✕</button>
    `;
    document.body.appendChild(navHud);

    const btnPrev = document.getElementById('ig-nav-prev');
    const btnNext = document.getElementById('ig-nav-next');
    const txtStatus = document.getElementById('ig-nav-status');

    function updateHudUI() {
        navHud.style.display = 'flex';
        txtStatus.innerText = `${activeOutlierIndex + 1}/${activeOutlierList.length}`;
        btnPrev.disabled = (activeOutlierIndex <= 0);
        btnNext.disabled = (activeOutlierIndex >= activeOutlierList.length - 1);
    }

    function navigateToAdjacentOutlier(direction) {
        const newIndex = activeOutlierIndex + direction;
        if (newIndex < 0 || newIndex >= activeOutlierList.length) return;

        btnPrev.disabled = true;
        btnNext.disabled = true;

        closeIGPopup();

        setTimeout(() => {
            activeOutlierIndex = newIndex;
            locateAndClickReel(activeOutlierList[activeOutlierIndex]);
            updateHudUI();
        }, 350);
    }

    btnPrev.addEventListener('click', () => navigateToAdjacentOutlier(-1));
    btnNext.addEventListener('click', () => navigateToAdjacentOutlier(1));

    // [NEW] Back to List bridging
    document.getElementById('ig-nav-list').addEventListener('click', () => {
        navHud.style.display = 'none';
        closeIGPopup();
        // Re-open the deck smoothly
        deckWrapper.style.display = 'flex';
        setTimeout(() => deckWrapper.classList.remove('ig-deck-hidden'), 10);
    });

    // Pure close
    document.getElementById('ig-nav-close-mode').addEventListener('click', () => {
        navHud.style.display = 'none';
        closeIGPopup();
    });

    document.addEventListener('keydown', (e) => {
        if (navHud.style.display === 'flex') {
            if (e.altKey && (e.code === 'KeyO' || e.key === 'o' || e.key === 'O')) {
                e.preventDefault();
                if (!btnPrev.disabled) btnPrev.click();
            } else if (e.altKey && (e.code === 'KeyP' || e.key === 'p' || e.key === 'P')) {
                e.preventDefault();
                if (!btnNext.disabled) btnNext.click();
            }
        }
    });

    // --- 6. Background Harvester ---
    function harvestDOM() {
        const reelLinks = document.querySelectorAll('a[href*="/reel/"]');
        let newReelsFound = false;

        reelLinks.forEach(link => {
            const reelId = extractReelId(link.href);
            if (!reelId) return;

            if (!harvestedReels.has(reelId)) {
                const viewSvg = link.querySelector('svg[aria-label="View Count Icon"]');
                if (viewSvg) {
                    const text = viewSvg.parentElement.nextElementSibling?.textContent || "0";
                    const views = parseIGNumber(text);
                    if (views > 0) {
                        const visualClone = link.cloneNode(true);
                        harvestedReels.set(reelId, {
                            id: reelId, views, visualClone, orderIndex: globalHarvestCounter++
                        });
                        newReelsFound = true;
                    }
                }
            }
        });

        if (newReelsFound) {
            btn.innerHTML = `<span style="margin-right:8px; font-size:18px;">✨</span> Identify Outliers (${harvestedReels.size})`;
        }
    }
    setInterval(harvestDOM, 500);

    // --- 7. Smart Scroll Auto-Hide ---
    let lastScrollTop = 0;
    const scrollThreshold = 40;
    window.addEventListener('scroll', function(e) {
        if (deckWrapper.style.display === 'none') return;
        let st = e.target === document ? window.scrollY || document.documentElement.scrollTop : e.target.scrollTop;
        if (st === undefined) return;
        let diff = st - lastScrollTop;

        if (st <= 10) deckWrapper.classList.remove('ig-deck-hidden');
        else if (diff > scrollThreshold) deckWrapper.classList.add('ig-deck-hidden');
        else if (diff < -scrollThreshold) deckWrapper.classList.remove('ig-deck-hidden');
    }, true);

    // --- 8. The Hunter Algorithm (Auto-Scroll & Click) ---
    function locateAndClickReel(targetReel) {
        const targetId = targetReel.id;
        let liveNode = document.querySelector(`a[href*="/reel/${targetId}"]`);

        if (liveNode) {
            liveNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => simulateReactClick(liveNode), 300);
            return;
        }

        showToast("Hunting down video...", 0);

        const visibleLinks = document.querySelectorAll('a[href*="/reel/"]');
        let currentOrderIndex = 0;

        if (visibleLinks.length > 0) {
            const visibleId = extractReelId(visibleLinks[0].href);
            if (harvestedReels.has(visibleId)) {
                currentOrderIndex = harvestedReels.get(visibleId).orderIndex;
            }
        }

        const scrollDirection = targetReel.orderIndex > currentOrderIndex ? 1 : -1;
        const scrollStep = scrollDirection * window.innerHeight * 0.8;

        let attempts = 0;
        const hunterInterval = setInterval(() => {
            liveNode = document.querySelector(`a[href*="/reel/${targetId}"]`);

            if (liveNode) {
                clearInterval(hunterInterval);
                document.getElementById('ig-toast').style.display = 'none';
                liveNode.scrollIntoView({ behavior: 'auto', block: 'center' });
                setTimeout(() => simulateReactClick(liveNode), 150);
            } else {
                window.scrollBy(0, scrollStep);
                attempts++;

                if (attempts > 30) {
                    clearInterval(hunterInterval);
                    showToast("Could not locate video in grid.", 300);
                }
            }
        }, 150);
    }

    // --- 9. Core Execution Engine ---
    btn.addEventListener('click', () => {
        const reelsData = Array.from(harvestedReels.values());

        if (reelsData.length === 0) {
            alert("No videos harvested yet! Please scroll down the page to load videos.");
            return;
        }

        const medianViews = getMedian(reelsData.map(r => r.views));
        reelsData.forEach(r => r.score = medianViews > 0 ? (r.views / medianViews) : 0);
        reelsData.sort((a, b) => b.score - a.score);

        const topOutliers = reelsData.filter(r => r.score >= 1.5);
        if (topOutliers.length === 0) topOutliers.push(...reelsData.slice(0, 5));

        deckScroll.innerHTML = '';

        deckHeader.innerHTML = `
            <div>
                <h2 style="margin: 0; font-size: 22px; color: #fff; font-weight: 700; letter-spacing: -0.5px;">Top Viral Outliers</h2>
                <div style="color: #a8a8a8; margin-top: 4px; font-size: 14px; font-weight: 500;">
                    Found <span style="color:#fff">${topOutliers.length}</span> outliers from ${reelsData.length} videos •
                    Baseline: <span style="color:#fff">${(medianViews/1000).toFixed(1)}k</span> views
                </div>
            </div>
            <button id="close-deck" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 8px 16px; border-radius: 20px; font-weight: 600; cursor: pointer; transition: background 0.2s;">✕ Close</button>
        `;

        document.getElementById('close-deck').onclick = () => {
            deckWrapper.classList.add('ig-deck-hidden');
            setTimeout(() => deckWrapper.style.display = 'none', 300);
        };

        activeOutlierList = topOutliers;

        topOutliers.forEach((reel, index) => {
            const clone = reel.visualClone;
            clone.removeAttribute('href');
            clone.style.pointerEvents = 'none';

            const wrapper = document.createElement('div');
            wrapper.className = 'ig-outlier-card';
            Object.assign(wrapper.style, {
                minWidth: '180px', width: '180px', position: 'relative',
                borderRadius: '12px', overflow: 'hidden', flexShrink: '0',
                border: '1px solid rgba(255,255,255,0.1)', background: '#000'
            });

            const badge = document.createElement('div');
            const isViral = reel.score >= 3.0;
            Object.assign(badge.style, {
                position: 'absolute', top: '10px', left: '10px', zIndex: '10',
                background: isViral ? 'linear-gradient(135deg, #ff0844 0%, #ffb199 100%)' : 'rgba(255,255,255,0.9)',
                color: isViral ? '#fff' : '#000',
                padding: '4px 10px', borderRadius: '20px', fontFamily: 'system-ui',
                fontSize: '13px', fontWeight: '800', boxShadow: '0 4px 10px rgba(0,0,0,0.3)'
            });
            badge.innerText = `#${index + 1} • ${reel.score.toFixed(1)}x`;

            wrapper.appendChild(clone);
            wrapper.appendChild(badge);

            wrapper.addEventListener('click', (e) => {
                e.preventDefault();
                deckWrapper.classList.add('ig-deck-hidden');
                setTimeout(() => deckWrapper.style.display = 'none', 300);

                activeOutlierIndex = index;
                updateHudUI();

                locateAndClickReel(reel);
            });

            deckScroll.appendChild(wrapper);
        });

        deckWrapper.style.display = 'flex';
        setTimeout(() => deckWrapper.classList.remove('ig-deck-hidden'), 10);
    });
})();
