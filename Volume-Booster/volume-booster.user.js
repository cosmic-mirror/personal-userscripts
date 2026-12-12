// ==UserScript==
// @name         Advanced Volume Booster
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Safely increases audio volume on any website. Features smooth fading, a built-in audio limiter, and custom hotkeys.
// @author       Assistant
// @match        https://*/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function() {
    'use strict';

    // --- CONFIGURATION & STORAGE ---
    const DEFAULT_SETTINGS = { maxGain: 10, useLimiter: true, showOverlay: true };

    class Store {
        static getSiteVol() { return parseFloat(localStorage.getItem(`vol_boost_${location.hostname}`)) || 1.0; }
        static setSiteVol(val) { localStorage.setItem(`vol_boost_${location.hostname}`, val.toFixed(2)); }
        static getSettings() {
            try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('vol_boost_settings')) }; }
            catch { return DEFAULT_SETTINGS; }
        }
        static setSettings(settings) { localStorage.setItem('vol_boost_settings', JSON.stringify(settings)); }
    }

    // --- USER INTERFACE (SHADOW DOM) ---
    class UIController {
        constructor(booster) {
            this.booster = booster;
            this.timer = null;
            this.setupDOM();
            this.bindEvents();
        }

        setupDOM() {
            this.container = document.createElement('div');
            this.container.id = 'vol-booster-root';
            this.container.style.cssText = 'position: absolute; z-index: 2147483647; pointer-events: none;';
            this.shadow = this.container.attachShadow({ mode: 'open' });

            // FIX 1: Helper function to build the UI manually.
            // This completely bypasses YouTube's strict "Trusted Types" policy which blocks .innerHTML
            const el = (tag, attrs, ...children) => {
                const node = document.createElement(tag);
                for (const [k, v] of Object.entries(attrs || {})) {
                    if (k === 'style') node.style.cssText = v;
                    else if (k === 'className') node.className = v;
                    else if (['type', 'id', 'min', 'max'].includes(k)) node.setAttribute(k, v);
                    else node[k] = v;
                }
                for (const child of children) {
                    if (typeof child === 'string') node.appendChild(document.createTextNode(child));
                    else node.appendChild(child);
                }
                return node;
            };

            const style = el('style', {}, `
                #overlay { position: fixed; top: 20px; right: 20px; background: rgba(15, 15, 15, 0.9); font-family: system-ui, sans-serif; padding: 12px 18px; border-radius: 8px; font-size: 16px; font-weight: bold; color: white; border: 2px solid #333; box-shadow: 0 4px 12px rgba(0,0,0,0.5); opacity: 0; transition: opacity 0.3s ease, transform 0.1s ease; transform: translateY(-10px); pointer-events: none; text-shadow: 1px 1px 2px #000; }
                #overlay.visible { opacity: 1; transform: translateY(0); }
                #settings { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: #1e1e1e; color: #fff; padding: 20px; border-radius: 10px; font-family: sans-serif; display: none; pointer-events: auto; box-shadow: 0 10px 30px rgba(0,0,0,0.8); border: 1px solid #444; width: 300px; }
                #settings.visible { display: block; }
                .row { margin-bottom: 15px; display: flex; justify-content: space-between; align-items: center; }
                button, input { background: #333; color: white; border: 1px solid #555; padding: 5px 10px; border-radius: 4px; }
                button:hover { background: #555; cursor: pointer; }
            `);

            this.overlay = el('div', { id: 'overlay' }, 'Volume: 100%');

            const h3 = el('h3', { style: 'margin-top:0; border-bottom:1px solid #444; padding-bottom:10px;' }, 'Booster Settings');

            const maxGainLabel = el('span', {}, 'Max Gain');
            const maxGainInput = el('input', { type: 'number', id: 'maxGain', min: '1', max: '20', style: 'width:50px;' });
            const row1 = el('div', { className: 'row' }, maxGainLabel, maxGainInput);

            const limiterLabel = el('span', {}, 'Use Limiter');
            const limiterInput = el('input', { type: 'checkbox', id: 'useLimiter' });
            const row2 = el('div', { className: 'row' }, limiterLabel, limiterInput);

            const btnSave = el('button', { id: 'btnSave', style: 'width:100%' }, 'Save & Reload');
            const row3 = el('div', { className: 'row' }, btnSave);

            const footer = el('div', { style: 'font-size: 11px; color:#aaa; margin-top:10px;' },
                'Hotkeys: Ctrl+Alt + / - / 0', el('br', {}), 'Mute: Ctrl+Alt+M | Menu: Ctrl+Alt+S'
            );

            this.settingsPanel = el('div', { id: 'settings' }, h3, row1, row2, row3, footer);

            this.shadow.appendChild(style);
            this.shadow.appendChild(this.overlay);
            this.shadow.appendChild(this.settingsPanel);

            // FIX 2: Safely append UI without letting YouTube's loader wipe it out
            const tryAppend = () => {
                if (document.body && !this.container.parentNode) {
                    document.body.appendChild(this.container);
                    return true;
                }
                return false;
            };

            if (!tryAppend()) {
                const obs = new MutationObserver(() => {
                    if (tryAppend()) obs.disconnect();
                });
                obs.observe(document.documentElement, { childList: true });
            }
        }

        getColor(vol) {
            if (vol <= 1) return '#00ff66';
            if (vol <= 3) return '#ffcc00';
            if (vol <= 5) return '#ff6600';
            return '#ff0033';
        }

        showOverlay(volume) {
            if (!Store.getSettings().showOverlay) return;
            if (volume === 0) {
                this.overlay.textContent = `🔇 Muted`;
                this.overlay.style.borderColor = '#888';
                this.overlay.style.color = '#aaa';
            } else {
                this.overlay.textContent = `🔊 Volume: ${Math.round(volume * 100)}%`;
                this.overlay.style.borderColor = this.getColor(volume);
                this.overlay.style.color = this.getColor(volume);
            }
            this.overlay.classList.add('visible');
            clearTimeout(this.timer);
            this.timer = setTimeout(() => this.overlay.classList.remove('visible'), 2000);
        }

        toggleSettings() {
            const isVisible = this.settingsPanel.classList.toggle('visible');
            if (isVisible) {
                const settings = Store.getSettings();
                this.shadow.querySelector('#maxGain').value = settings.maxGain;
                this.shadow.querySelector('#useLimiter').checked = settings.useLimiter;
            }
        }

        bindEvents() {
            this.shadow.querySelector('#btnSave').addEventListener('click', () => {
                let maxGainVal = parseFloat(this.shadow.querySelector('#maxGain').value);
                if (isNaN(maxGainVal)) maxGainVal = DEFAULT_SETTINGS.maxGain;
                maxGainVal = Math.min(20, Math.max(1, maxGainVal));

                Store.setSettings({
                    ...Store.getSettings(),
                    maxGain: maxGainVal,
                    useLimiter: this.shadow.querySelector('#useLimiter').checked
                });
                this.toggleSettings();
                location.reload();
            });

            document.addEventListener('fullscreenchange', () => {
                const fs = document.fullscreenElement;
                if (fs) fs.appendChild(this.container);
                else if (document.body) document.body.appendChild(this.container);
            });
        }
    }

    // --- AUDIO CORE ---
    class AudioEngine {
        constructor() {
            this.ctx = null;
            this.masterGain = null;
            this.limiter = null;
            this.hookedElements = new WeakSet();
            this.settings = Store.getSettings();
            this.currentVolume = Store.getSiteVol();
            this.preMuteVolume = null;

            // If the UI fails to initialize, everything else fails. It's now safe.
            this.ui = new UIController(this);

            this.setupHotkeys();
            this.initAutoHooking();
        }

        initContext() {
            if (this.ctx) return;
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioContext();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = this.currentVolume;

            if (this.settings.useLimiter) {
                this.limiter = this.ctx.createDynamicsCompressor();
                this.limiter.threshold.value = -3.0;
                this.limiter.knee.value = 8.0;
                this.limiter.ratio.value = 12.0;
                this.limiter.attack.value = 0.005;
                this.limiter.release.value = 0.1;
                this.masterGain.connect(this.limiter);
                this.limiter.connect(this.ctx.destination);
            } else {
                this.masterGain.connect(this.ctx.destination);
            }

            this.applyVolume(this.currentVolume, true);
        }

        hookElement(media) {
            if (this.hookedElements.has(media)) return;
            this.initContext();

            try {
                if (!media.getAttribute('crossorigin')) {
                    media.setAttribute('crossorigin', 'anonymous');
                }
                const source = this.ctx.createMediaElementSource(media);
                media._volBoosterSource = source; // Stop browser garbage collector from breaking audio
                source.connect(this.masterGain);
                this.hookedElements.add(media);
            } catch (err) {
                this.hookedElements.add(media);
            }
        }

        initAutoHooking() {
            const hookAll = () => document.querySelectorAll('video, audio').forEach(el => this.hookElement(el));

            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hookAll);
            else hookAll();

            const observer = new MutationObserver((mutations) => {
                for (const mutation of mutations) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            if (node.tagName === 'VIDEO' || node.tagName === 'AUDIO') this.hookElement(node);
                            else {
                                const nested = node.querySelectorAll('video, audio');
                                for (let i = 0; i < nested.length; i++) this.hookElement(nested[i]);
                            }
                        }
                    }
                }
            });
            observer.observe(document.documentElement, { childList: true, subtree: true });

            // Proxy to catch YouTube changing videos in the background
            const self = this;
            const originalPlay = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function() {
                self.hookElement(this);
                return originalPlay.apply(this, arguments);
            };

            const forceResume = () => {
                if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
            };
            document.addEventListener('click', forceResume, { passive: true, capture: true });
            document.addEventListener('keydown', forceResume, { passive: true, capture: true });
        }

        getStep(vol) {
            if (vol < 1.0) return 0.05;
            if (vol < 3.0) return 0.25;
            return 0.50;
        }

        changeVolume(direction) {
            this.initContext();
            if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});

            this.preMuteVolume = null;
            let step = this.getStep(this.currentVolume);
            let newVol = this.currentVolume + (direction * step);

            if (direction === 0) newVol = 1.0;
            newVol = Math.max(0, Math.min(newVol, this.settings.maxGain));

            this.applyVolume(newVol);
        }

        toggleMute() {
            this.initContext();
            if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});

            if (this.currentVolume > 0) {
                this.preMuteVolume = this.currentVolume;
                this.applyVolume(0);
            } else {
                const restoreVol = this.preMuteVolume !== null ? this.preMuteVolume : 1.0;
                this.preMuteVolume = null;
                this.applyVolume(restoreVol);
            }
        }

        applyVolume(newVol, silent = false) {
            this.currentVolume = newVol;
            Store.setSiteVol(newVol);

            if (this.masterGain) {
                const now = this.ctx.currentTime;
                this.masterGain.gain.cancelScheduledValues(now);
                this.masterGain.gain.setTargetAtTime(newVol, now, 0.05);
            }
            if (!silent) this.ui.showOverlay(newVol);
        }

        setupHotkeys() {
            document.addEventListener('keydown', (e) => {
                if (e.ctrlKey && e.altKey) {
                    switch(e.code) {
                        case 'Equal': case 'NumpadAdd': case 'NumpadEqual':
                            e.preventDefault(); e.stopPropagation(); this.changeVolume(1); break;
                        case 'Minus': case 'NumpadSubtract':
                            e.preventDefault(); e.stopPropagation(); this.changeVolume(-1); break;
                        case 'Digit0': case 'Numpad0':
                            e.preventDefault(); e.stopPropagation(); this.changeVolume(0); break;
                        case 'KeyM':
                            e.preventDefault(); e.stopPropagation(); this.toggleMute(); break;
                        case 'KeyS':
                            e.preventDefault(); e.stopPropagation(); this.ui.toggleSettings(); break;
                    }
                }
            }, true); // Setting this true (Capture Phase) ensures it fires before YouTube blocks it
        }
    }

    new AudioEngine();
})();
