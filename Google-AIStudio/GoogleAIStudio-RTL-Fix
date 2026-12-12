// ==UserScript==
// @name         Google AI Studio RTL Universal Fix
// @namespace    https://aistudio.google.com/
// @version      3.2.0
// @description  Precision bidirectional (RTL/LTR) engine for AI Studio. Formats chat messages, speech blocks, and markdown without breaking headers, icons, or code blocks.
// @author       Architecture & Strategy Unit
// @match        https://aistudio.google.com/*
// @grant        GM_addStyle
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  // Arabic, Hebrew, Persian/Farsi, Urdu, Syriac, Thaana
  const RTL_CHAR_REGEX = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
  const LATIN_CHAR_REGEX = /[A-Za-z]/;

  // Isolate pure text/content nodes only (Excludes chat-turn shells and toolbars)
  const TEXT_TARGETS = [
    'ms-text-chunk',
    'ms-cmark-node',
    'ms-autosize-textarea',
    'textarea',
    'input'
  ].join(',');

  const CSS = `
    /* Directional text containers */
    .ai-studio-rtl {
      direction: rtl !important;
      text-align: right !important;
    }
    .ai-studio-ltr {
      direction: ltr !important;
      text-align: left !important;
    }

    /* Paragraph & list flow inside markdown */
    ms-cmark-node.ai-studio-rtl p,
    ms-text-chunk.ai-studio-rtl p {
      direction: rtl !important;
      text-align: right !important;
    }
    ms-cmark-node.ai-studio-rtl ul,
    ms-cmark-node.ai-studio-rtl ol {
      padding-right: 28px !important;
      padding-left: 0 !important;
      direction: rtl !important;
      text-align: right !important;
    }

    /* Code blocks MUST stay strictly LTR */
    .ai-studio-rtl pre,
    .ai-studio-rtl code,
    ms-cmark-node pre,
    ms-cmark-node code,
    ms-code-block {
      direction: ltr !important;
      text-align: left !important;
      unicode-bidi: isolate !important;
    }

    /* Text inputs & Speech Playground */
    textarea[dir="auto"],
    input[dir="auto"] {
      unicode-bidi: plaintext !important;
      text-align: start !important;
    }

    ms-autosize-textarea.has-rtl textarea,
    textarea.has-rtl {
      direction: rtl !important;
      text-align: right !important;
    }

    /* Keep speech block tags like <gasp> isolated */
    ms-speech-block .tag-brackets,
    ms-autosize-textarea .tag-brackets {
      direction: ltr !important;
      unicode-bidi: isolate !important;
    }
  `;

  if (typeof GM_addStyle === 'function') {
    GM_addStyle(CSS);
  } else {
    const style = document.createElement('style');
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function evaluateDirection(text) {
    if (!text) return null;
    const sample = text.trim().slice(0, 600);
    for (let i = 0; i < sample.length; i++) {
      if (RTL_CHAR_REGEX.test(sample[i])) return 'rtl';
      if (LATIN_CHAR_REGEX.test(sample[i])) return 'ltr';
    }
    return null;
  }

  function processElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;

    // 1. Textarea & Inputs
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      if (el.getAttribute('dir') !== 'auto') {
        el.setAttribute('dir', 'auto');
      }
      const dir = evaluateDirection(el.value);
      const parent = el.closest('ms-autosize-textarea') || el;
      if (dir === 'rtl') {
        parent.classList.add('has-rtl');
        parent.classList.remove('has-ltr');
      } else if (dir === 'ltr') {
        parent.classList.add('has-ltr');
        parent.classList.remove('has-rtl');
      }
      return;
    }

    // 2. Protect Code and UI controls
    if (el.closest('pre, code, ms-code-block, button, mat-icon, .block-header')) return;

    // 3. Process Content Nodes (ms-text-chunk, ms-cmark-node)
    const text = el.innerText || el.textContent;
    const dir = evaluateDirection(text);

    if (dir === 'rtl') {
      el.classList.add('ai-studio-rtl');
      el.classList.remove('ai-studio-ltr');
    } else if (dir === 'ltr') {
      el.classList.add('ai-studio-ltr');
      el.classList.remove('ai-studio-rtl');
    }
  }

  function scanNode(root) {
    if (!root || root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches && root.matches(TEXT_TARGETS)) {
      processElement(root);
    }
    const nodes = root.querySelectorAll(TEXT_TARGETS);
    for (let i = 0; i < nodes.length; i++) {
      processElement(nodes[i]);
    }
  }

  // Handle typing inside prompt textareas immediately
  window.addEventListener('input', (e) => {
    if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) {
      processElement(e.target);
    }
  }, true);

  // Batched observer for streaming tokens & dynamic navigation
  let rafId = null;
  const dirtyNodes = new Set();

  function flush() {
    dirtyNodes.forEach(node => {
      if (node.isConnected) scanNode(node);
    });
    dirtyNodes.clear();
    rafId = null;
  }

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      const mut = mutations[i];
      if (mut.type === 'childList') {
        for (let j = 0; j < mut.addedNodes.length; j++) {
          if (mut.addedNodes[j].nodeType === Node.ELEMENT_NODE) {
            dirtyNodes.add(mut.addedNodes[j]);
          }
        }
      } else if (mut.type === 'characterData' && mut.target.parentElement) {
        const target = mut.target.parentElement.closest(TEXT_TARGETS);
        if (target) dirtyNodes.add(target);
      }
    }
    if (!rafId && dirtyNodes.size > 0) {
      rafId = requestAnimationFrame(flush);
    }
  });

  function init() {
    const root = document.body || document.documentElement;
    if (root) {
      scanNode(root);
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
