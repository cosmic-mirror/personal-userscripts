// ==UserScript==
// @name         Gemini TTS Importer
// @namespace    https://aistudio.google.com/
// @version      1.1
// @description  Automates adding speech blocks and voice styles from JSON on Gemini TTS
// @author       You
// @match        https://aistudio.google.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // Verify we are on the TTS page (Google removed URL query params, so we check path & DOM)
    function isTargetModelPage() {
        const isSpeechPath = window.location.pathname.includes('/generate-speech');
        if (!isSpeechPath) return false;

        // Check if query param exists OR if model card on page indicates TTS
        const hasUrlParam = window.location.href.includes('gemini-3.8-flash-tts');
        const modelCard = document.querySelector('.model-selector-card, ms-model-selector');
        const hasModelInDOM = modelCard ? modelCard.textContent.toLowerCase().includes('3.8-flash-tts') : true;

        return hasUrlParam || hasModelInDOM;
    }

    let isAborted = false;
    const sleep = (ms) => new Promise(res => setTimeout(res, ms));

    // Force Angular's reactive form controls to detect inputs
    function setAngularValue(element, value) {
        const proto = element instanceof HTMLTextAreaElement
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        valueSetter.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
    }

    async function waitForSelector(selector, root = document, timeout = 3000) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
            const el = root.querySelector(selector);
            if (el) return el;
            await sleep(50);
        }
        return null;
    }

    async function populateBlock(card, item) {
        // 1. Spoken text field
        const textarea = card.querySelector('ms-autosize-textarea textarea, .textarea-wrapper textarea');
        if (textarea && item.text !== undefined) {
            textarea.focus();
            setAngularValue(textarea, item.text);
            textarea.dispatchEvent(new Event('blur', { bubbles: true }));
            await sleep(120);
        }

        // 2. Style field
        if (item.style) {
            const styleBtn = card.querySelector('ms-voice-style-dropdown button[aria-label="Style"], ms-voice-style-dropdown .attribute-chip');
            if (styleBtn) {
                styleBtn.click();
                const menu = await waitForSelector('.mat-mdc-menu-content');
                if (menu) {
                    await sleep(150);

                    // Check if style matches a preset option
                    const presets = Array.from(menu.querySelectorAll('.attribute-menu-item'));
                    const matchedPreset = presets.find(btn => {
                        const label = btn.querySelector('.preset-label')?.textContent?.trim().toLowerCase();
                        return label === item.style.trim().toLowerCase();
                    });

                    if (matchedPreset) {
                        matchedPreset.click();
                    } else {
                        // Custom style description
                        const customTextarea = menu.querySelector('textarea.daikon-custom-style-textarea');
                        if (customTextarea) {
                            customTextarea.focus();
                            setAngularValue(customTextarea, item.style);
                            customTextarea.dispatchEvent(new Event('blur', { bubbles: true }));
                            await sleep(100);
                        }

                        // Close dropdown overlay
                        const backdrop = document.querySelector('.cdk-overlay-backdrop');
                        if (backdrop) {
                            backdrop.click();
                        } else {
                            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
                        }
                    }
                    await sleep(250);
                }
            }
        }
    }

    async function runImport(data, setStatus) {
        isAborted = false;
        const total = data.length;

        for (let i = 0; i < total; i++) {
            if (isAborted) {
                setStatus('Stopped by user.', '#f2b8b5');
                return;
            }

            setStatus(`Processing block ${i + 1} of ${total}...`, '#a8c7fa');
            let cards = document.querySelectorAll('.speech-block-card');

            if (i >= cards.length) {
                const addBtn = document.querySelector('button.add-speech-block-button');
                if (!addBtn) throw new Error("Could not find 'Add speech block' button.");

                addBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                addBtn.click();

                let retries = 0;
                while (cards.length <= i && retries < 25) {
                    await sleep(100);
                    cards = document.querySelectorAll('.speech-block-card');
                    retries++;
                }
            }

            const currentCard = cards[i];
            if (!currentCard) throw new Error(`Could not find card index ${i}`);

            currentCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            await populateBlock(currentCard, data[i]);
            await sleep(100);
        }

        setStatus(`Finished! Loaded ${total} blocks.`, '#a8f5a2');
    }

    // Pure DOM UI creation (bypasses Google's TrustedHTML CSP restriction)
    function injectUI() {
        if (document.getElementById('tts-importer-box')) return;

        const box = document.createElement('div');
        box.id = 'tts-importer-box';
        box.style.cssText = 'position:fixed;bottom:24px;right:24px;width:340px;background:#1e1f20;border:1px solid #444746;border-radius:12px;padding:14px;z-index:2147483647;box-shadow:0 8px 32px rgba(0,0,0,0.7);font-family:Roboto,-apple-system,sans-serif;font-size:13px;color:#e3e3e3;';

        // Header
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:600;color:#c4eed0;';
        const title = document.createElement('span');
        title.textContent = 'Gemini 3.8 Flash TTS';

        const btnGroup = document.createElement('div');
        const minBtn = document.createElement('button');
        minBtn.textContent = '_';
        minBtn.title = 'Minimize';
        minBtn.style.cssText = 'background:transparent;border:none;color:#9aa0a6;font-size:16px;cursor:pointer;margin-left:8px;';
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '✕';
        closeBtn.title = 'Close';
        closeBtn.style.cssText = 'background:transparent;border:none;color:#9aa0a6;font-size:16px;cursor:pointer;margin-left:8px;';
        btnGroup.append(minBtn, closeBtn);
        head.append(title, btnGroup);

        // Body
        const body = document.createElement('div');

        const textarea = document.createElement('textarea');
        textarea.placeholder = '[\n  {"style": "Narration", "text": "Welcome to the story."},\n  {"style": "Whisper", "text": "Stay quiet."}\n]';
        textarea.style.cssText = 'width:100%;height:130px;background:#131314;color:#fff;border:1px solid #444746;border-radius:8px;padding:8px;font-family:monospace;font-size:11px;box-sizing:border-box;resize:vertical;';

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:8px;margin-top:10px;';

        const btnImport = document.createElement('button');
        btnImport.textContent = 'Insert Blocks';
        btnImport.style.cssText = 'flex:1;padding:8px;border-radius:6px;border:none;font-weight:500;cursor:pointer;background:#a8c7fa;color:#040e1b;';

        const btnStop = document.createElement('button');
        btnStop.textContent = 'Stop';
        btnStop.style.cssText = 'flex:1;padding:8px;border-radius:6px;border:none;font-weight:500;cursor:pointer;background:#3c4043;color:#f2b8b5;display:none;';

        actions.append(btnImport, btnStop);

        const status = document.createElement('div');
        status.textContent = 'Paste JSON above and click Insert Blocks';
        status.style.cssText = 'margin-top:8px;font-size:11px;color:#c4c7c5;min-height:14px;';

        body.append(textarea, actions, status);
        box.append(head, body);
        document.body.appendChild(box);

        minBtn.onclick = () => {
            const isHidden = body.style.display === 'none';
            body.style.display = isHidden ? 'block' : 'none';
            minBtn.textContent = isHidden ? '_' : '+';
        };

        closeBtn.onclick = () => box.remove();
        btnStop.onclick = () => { isAborted = true; };

        btnImport.onclick = async () => {
            let parsed;
            try {
                parsed = JSON.parse(textarea.value.trim());
            } catch (err) {
                status.textContent = "Error: Invalid JSON syntax.";
                status.style.color = "#f2b8b5";
                return;
            }

            btnImport.disabled = true;
            btnImport.style.background = '#3c4043';
            btnImport.style.color = '#80868b';
            btnStop.style.display = 'block';

            try {
                await runImport(parsed, (text, col = '#a8c7fa') => {
                    status.textContent = text;
                    status.style.color = col;
                });
            } catch (err) {
                status.textContent = "Error: " + err.message;
                status.style.color = "#f2b8b5";
            } finally {
                btnImport.disabled = false;
                btnImport.style.background = '#a8c7fa';
                btnImport.style.color = '#040e1b';
                btnStop.style.display = 'none';
            }
        };
    }

    // Monitor SPA navigation
    setInterval(() => {
        if (isTargetModelPage()) {
            injectUI();
        } else {
            const existing = document.getElementById('tts-importer-box');
            if (existing) existing.remove();
        }
    }, 1000);
})();
