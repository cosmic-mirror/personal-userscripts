// ==UserScript==
// @name         Quick Prompt Menu (\) - ChatGPT & AI Studio
// @namespace    https://aistudio.google.com/prompts/1qB0xyh6bn4idQlAcfGTjzxmGziIePhT3
// @version      3.0.0
// @description  Raycast-style "\" prompt menu for ChatLLMs with title-first fuzzy search, {{cursor}} placement, and automatic rolling backups.
// @match        https://chatgpt.com/*
// @match        https://www.chatgpt.com/*
// @match        https://aistudio.google.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const STORAGE_KEY = 'universal_saved_prompts_v1';
  const SNAPSHOTS_KEY = 'universal_prompt_snapshots_v1';
  const META_KEY = 'universal_prompt_meta_v1';
  const MAX_SNAPSHOTS = 15;
  const CURSOR_TOKEN = '\uE000';

  const DEFAULT_PROMPTS = [
    {
      name: 'Code Review',
      contents:
        'Review the following code for bugs, edge cases, security issues, and performance improvements. Be concise and provide corrected snippets:\n\n{{cursor}}'
    },
    {
      name: 'Summarize Bullet Points',
      contents:
        'Summarize the following text into clear, structured bullet points highlighting key takeaways and action items:\n\n{{cursor}}'
    },
    {
      name: 'Step-by-Step Explain',
      contents:
        'Explain the following concept step-by-step from first principles, using concrete examples and avoiding unnecessary jargon:\n\n{{cursor}}'
    }
  ];

  // =========================================================================
  // 1. Storage, Usage Frecency & Automatic Rolling Backups
  // =========================================================================

  function normalizePrompts(raw) {
    if (!Array.isArray(raw)) return null;
    return raw
      .filter((item) => item && typeof item.name === 'string' && typeof item.contents === 'string')
      .map((item) => ({
        name: item.name.trim() || 'Untitled Prompt',
        contents: item.contents
      }));
  }

  function loadMeta() {
    const raw = GM_getValue(META_KEY, null);
    const base = {
      lastExportAt: 0,
      autoExportDays: 0, // 0 = off, 7, 14, 30
      usage: {}
    };
    if (!raw || typeof raw !== 'object') return base;
    return {
      lastExportAt: typeof raw.lastExportAt === 'number' ? raw.lastExportAt : 0,
      autoExportDays: typeof raw.autoExportDays === 'number' ? raw.autoExportDays : 0,
      usage: raw.usage && typeof raw.usage === 'object' ? raw.usage : {}
    };
  }

  function saveMeta(meta) {
    GM_setValue(META_KEY, meta);
  }

  function recordPromptUsage(name) {
    const meta = loadMeta();
    const prev = meta.usage[name] || { count: 0, lastUsed: 0 };
    meta.usage[name] = {
      count: (prev.count || 0) + 1,
      lastUsed: Date.now()
    };
    saveMeta(meta);
  }

  function getFrecencyScore(name, usageMap) {
    const u = usageMap[name];
    if (!u) return 0;
    const ageHours = Math.max(0, (Date.now() - (u.lastUsed || 0)) / 3600000);
    const recency = ageHours < 1 ? 60 : ageHours < 24 ? 40 : ageHours < 168 ? 20 : 5;
    const freq = Math.min(120, (u.count || 0) * 12);
    return freq + recency;
  }

  function loadSnapshots() {
    const raw = GM_getValue(SNAPSHOTS_KEY, []);
    return Array.isArray(raw) ? raw : [];
  }

  function createSnapshot(promptsList, reason) {
    const clean = normalizePrompts(promptsList);
    if (!clean) return;
    const serialized = JSON.stringify(clean);
    const snapshots = loadSnapshots();
    if (snapshots[0] && snapshots[0].serialized === serialized) return;

    snapshots.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      reason: reason || 'Auto-backup',
      count: clean.length,
      serialized,
      prompts: clean
    });
    if (snapshots.length > MAX_SNAPSHOTS) snapshots.length = MAX_SNAPSHOTS;
    GM_setValue(SNAPSHOTS_KEY, snapshots);
  }

  function loadPrompts() {
    const saved = GM_getValue(STORAGE_KEY, null);
    const norm = normalizePrompts(saved);
    if (!norm) {
      GM_setValue(STORAGE_KEY, DEFAULT_PROMPTS);
      createSnapshot(DEFAULT_PROMPTS, 'Initial prompts');
      return DEFAULT_PROMPTS.map((p) => ({ ...p }));
    }
    if (loadSnapshots().length === 0 && norm.length > 0) {
      createSnapshot(norm, 'Initial baseline');
    }
    return norm;
  }

  function savePromptsWithBackup(nextList, reason) {
    const current = loadPrompts();
    const cleanNext = normalizePrompts(nextList) || [];
    if (JSON.stringify(current) !== JSON.stringify(cleanNext)) {
      createSnapshot(current, reason || 'Before update');
    }
    GM_setValue(STORAGE_KEY, cleanNext);
    return cleanNext;
  }

  function exportPromptsDownload(promptsList = loadPrompts()) {
    const data = JSON.stringify(promptsList, null, 2) + '\n';
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `prompts-backup-${day}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const meta = loadMeta();
    meta.lastExportAt = Date.now();
    saveMeta(meta);
    return a.download;
  }

  function maybeAutoExportOnUserGesture() {
    const meta = loadMeta();
    if (!meta.autoExportDays || meta.autoExportDays <= 0) return null;
    const dueMs = meta.autoExportDays * 86400000;
    if (Date.now() - (meta.lastExportAt || 0) >= dueMs) {
      return exportPromptsDownload();
    }
    return null;
  }

  // =========================================================================
  // 2. Title-First Fuzzy & Acronym Search Engine
  // =========================================================================

  function getWordBoundarySet(str) {
    const bounds = new Set([0]);
    for (let i = 1; i < str.length; i++) {
      const prev = str[i - 1];
      const curr = str[i];
      if (/[\s\-_/.:]/.test(prev) && !/[\s\-_/.:]/.test(curr)) {
        bounds.add(i);
      } else if (/[a-z]/.test(prev) && /[A-Z]/.test(curr)) {
        bounds.add(i);
      }
    }
    return bounds;
  }

  function matchAcronym(title, qCompact) {
    if (qCompact.length < 2) return null;
    const bounds = Array.from(getWordBoundarySet(title)).sort((a, b) => a - b);
    if (bounds.length < 2) return null;

    const initials = bounds.map((idx) => title[idx].toLowerCase()).join('');
    if (initials.startsWith(qCompact)) {
      return {
        score: 7600 - bounds.length * 5,
        indices: bounds.slice(0, qCompact.length)
      };
    }

    // Subsequence across word-start initials
    let qi = 0;
    const matched = [];
    for (let bi = 0; bi < bounds.length && qi < qCompact.length; bi++) {
      if (initials[bi] === qCompact[qi]) {
        matched.push(bounds[bi]);
        qi++;
      }
    }
    if (qi === qCompact.length) {
      return {
        score: 7200 - (matched[matched.length - 1] - matched[0]),
        indices: matched
      };
    }
    return null;
  }

  function matchFuzzySubsequence(title, qCompact) {
    if (!qCompact) return null;
    const lower = title.toLowerCase();
    const bounds = getWordBoundarySet(title);

    // Quick feasibility check
    let checkPos = 0;
    for (let i = 0; i < qCompact.length; i++) {
      const found = lower.indexOf(qCompact[i], checkPos);
      if (found === -1) return null;
      checkPos = found + 1;
    }

    // Greedy with lookahead for boundary/consecutive preference
    const indices = [];
    let ti = 0;
    for (let qi = 0; qi < qCompact.length; qi++) {
      const ch = qCompact[qi];
      let bestIdx = -1;
      let bestLocal = -Infinity;

      for (let scan = ti; scan < lower.length; scan++) {
        if (lower[scan] !== ch) continue;
        // Verify remaining chars still fit after `scan`
        let rem = scan + 1;
        let fits = true;
        for (let r = qi + 1; r < qCompact.length; r++) {
          const nf = lower.indexOf(qCompact[r], rem);
          if (nf === -1) {
            fits = false;
            break;
          }
          rem = nf + 1;
        }
        if (!fits) break;

        let localScore = -scan;
        if (indices.length > 0 && scan === indices[indices.length - 1] + 1) localScore += 50;
        if (bounds.has(scan)) localScore += 40;
        if (localScore > bestLocal) {
          bestLocal = localScore;
          bestIdx = scan;
        }
      }
      if (bestIdx === -1) return null;
      indices.push(bestIdx);
      ti = bestIdx + 1;
    }

    let consecutive = 0;
    let boundaryHits = 0;
    for (let i = 0; i < indices.length; i++) {
      if (bounds.has(indices[i])) boundaryHits++;
      if (i > 0 && indices[i] === indices[i - 1] + 1) consecutive++;
    }
    const span = indices[indices.length - 1] - indices[0] + 1;
    const densityPenalty = (span - qCompact.length) * 18;
    const score = 4000 + consecutive * 140 + boundaryHits * 110 - densityPenalty - title.length * 4;
    if (qCompact.length >= 3 && score < 2400) return null;

    return { score, indices };
  }

  function matchTitleSingle(title, query) {
    const lower = title.toLowerCase();
    const q = query.trim().toLowerCase();
    if (!q) return { score: 0, indices: [] };

    const qCompact = q.replace(/\s+/g, '');
    const bounds = getWordBoundarySet(title);

    // 1. Exact
    if (lower === q) {
      return {
        score: 10000,
        indices: Array.from({ length: title.length }, (_, i) => i)
      };
    }

    // 2. Starts-with
    if (lower.startsWith(q)) {
      return {
        score: 9000 - title.length * 3,
        indices: Array.from({ length: q.length }, (_, i) => i)
      };
    }

    // 3. Word-boundary substring
    let searchFrom = 0;
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(q, searchFrom);
      if (idx === -1) break;
      if (bounds.has(idx)) {
        return {
          score: 8200 - idx * 8 - title.length * 2,
          indices: Array.from({ length: q.length }, (_, i) => idx + i)
        };
      }
      searchFrom = idx + 1;
    }

    // 4. Acronym / Initials
    const acronym = matchAcronym(title, qCompact);
    if (acronym) return acronym;

    // 5. Continuous substring anywhere in title
    const subIdx = lower.indexOf(q);
    if (subIdx !== -1) {
      return {
        score: 6500 - subIdx * 10 - title.length * 2,
        indices: Array.from({ length: q.length }, (_, i) => subIdx + i)
      };
    }

    // 6. Fuzzy subsequence in title
    return matchFuzzySubsequence(title, qCompact);
  }

  function matchTitle(title, query) {
    const single = matchTitleSingle(title, query);
    if (single) return single;

    // Multi-word out-of-order support ("rev code" -> "Code Review")
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length <= 1) return null;

    let total = 0;
    const idxSet = new Set();
    for (const tok of tokens) {
      const m = matchTitleSingle(title, tok);
      if (!m) return null;
      total += m.score;
      for (const idx of m.indices) idxSet.add(idx);
    }
    return {
      score: 5000 + Math.round(total / tokens.length / 4),
      indices: Array.from(idxSet).sort((a, b) => a - b)
    };
  }

  function buildBodySnippet(contents, needle) {
    const clean = contents.replace(/\s+/g, ' ').trim();
    const idx = clean.toLowerCase().indexOf(needle);
    if (idx === -1) return clean.slice(0, 90);
    const start = Math.max(0, idx - 26);
    const end = Math.min(clean.length, idx + needle.length + 54);
    return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
  }

  function searchPrompts(prompts, rawQuery) {
    const usage = loadMeta().usage;
    const q = rawQuery.trim().toLowerCase();

    if (!q) {
      return prompts
        .map((p, origIdx) => ({
          prompt: p,
          matchType: 'all',
          score: getFrecencyScore(p.name, usage) - origIdx * 0.01,
          indices: [],
          preview: p.contents.replace(/\s+/g, ' ').trim()
        }))
        .sort((a, b) => b.score - a.score);
    }

    // Phase 1: Search ONLY Titles
    const titleHits = [];
    for (const p of prompts) {
      const m = matchTitle(p.name, q);
      if (m) {
        titleHits.push({
          prompt: p,
          matchType: 'title',
          score: m.score + getFrecencyScore(p.name, usage),
          indices: m.indices,
          preview: p.contents.replace(/\s+/g, ' ').trim()
        });
      }
    }

    if (titleHits.length > 0) {
      return titleHits.sort((a, b) => b.score - a.score);
    }

    // Phase 2: Fallback to Contents ONLY if ZERO titles matched
    const tokens = q.split(/\s+/).filter(Boolean);
    const bodyHits = [];
    for (const p of prompts) {
      const bodyLower = p.contents.toLowerCase();
      const exactIdx = bodyLower.indexOf(q);
      if (exactIdx !== -1) {
        bodyHits.push({
          prompt: p,
          matchType: 'body',
          score: 500 - Math.min(300, exactIdx) + getFrecencyScore(p.name, usage) * 0.25,
          indices: [],
          preview: buildBodySnippet(p.contents, q)
        });
      } else if (tokens.length > 1 && tokens.every((t) => bodyLower.includes(t))) {
        const firstIdx = bodyLower.indexOf(tokens[0]);
        bodyHits.push({
          prompt: p,
          matchType: 'body',
          score: 250 - Math.min(200, firstIdx) + getFrecencyScore(p.name, usage) * 0.25,
          indices: [],
          preview: buildBodySnippet(p.contents, tokens[0])
        });
      }
    }

    return bodyHits.sort((a, b) => b.score - a.score);
  }

  // =========================================================================
  // 3. Site & Editor Detection
  // =========================================================================

  function isAllowedPage() {
    const host = location.hostname;
    if (host === 'chatgpt.com' || host === 'www.chatgpt.com') return true;
    if (host === 'aistudio.google.com') {
      return location.pathname.includes('/prompts');
    }
    return false;
  }

  function isVisible(el) {
    return (
      el instanceof Element &&
      getComputedStyle(el).display !== 'none' &&
      el.getClientRects().length > 0
    );
  }

  function getTargetEditor(target) {
    if (!(target instanceof Element) || !isAllowedPage()) return null;

    if (location.hostname.includes('chatgpt.com')) {
      const prose = target.closest(
        '#prompt-textarea, div.ProseMirror[contenteditable="true"], div.ProseMirror[contenteditable="plaintext-only"]'
      );
      if (prose && isVisible(prose)) return prose;
      if (target.tagName === 'TEXTAREA' && isVisible(target)) return target;
      return null;
    }

    if (location.hostname === 'aistudio.google.com') {
      if (target.tagName === 'TEXTAREA' && isVisible(target)) return target;
      const ce = target.closest('[contenteditable="true"]');
      if (ce && isVisible(ce)) return ce;
      return null;
    }

    return null;
  }

  function isDarkTheme() {
    return (
      document.documentElement.classList.contains('dark') ||
      document.body?.classList.contains('dark-theme') ||
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  }

  // =========================================================================
  // 4. Shadow DOM UI (TrustedHTML-Safe: Zero innerHTML)
  // =========================================================================

  const host = document.createElement('div');
  host.id = 'upm-shadow-host';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    }
    .upm-root {
      --bg: #ffffff;
      --bg-elev: #f7f7f8;
      --bg-hover: #ececf1;
      --bg-active: #e3ecff;
      --border: #d9d9e3;
      --text: #111827;
      --muted: #6b7280;
      --accent: #2563eb;
      --accent-text: #ffffff;
      --danger: #dc2626;
      --ok: #16a34a;
      --warn: #d97706;
      --mark-bg: rgba(37, 99, 235, 0.16);
      --mark-text: #1d4ed8;
      --shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
      color: var(--text);
    }
    .upm-root[data-theme="dark"] {
      --bg: #1f2023;
      --bg-elev: #2a2b30;
      --bg-hover: #34353c;
      --bg-active: #273859;
      --border: #3b3d45;
      --text: #f3f4f6;
      --muted: #9ca3af;
      --accent: #3b82f6;
      --accent-text: #ffffff;
      --danger: #ef4444;
      --ok: #22c55e;
      --warn: #f59e0b;
      --mark-bg: rgba(96, 165, 250, 0.25);
      --mark-text: #93c5fd;
      --shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
    }

    /* Floating "\" Menu */
    .upm-menu {
      position: fixed;
      pointer-events: auto;
      width: 360px;
      max-width: calc(100vw - 16px);
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: var(--shadow);
      overflow: hidden;
      display: none;
      flex-direction: column;
      font-size: 13px;
    }
    .upm-menu.open { display: flex; }

    .upm-menu-header {
      padding: 8px 12px;
      background: var(--bg-elev);
      border-bottom: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: var(--muted);
    }
    .upm-query-badge {
      color: var(--text);
      font-weight: 600;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      max-width: 190px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .upm-list {
      max-height: 290px;
      overflow-y: auto;
      padding: 4px;
    }
    .upm-item {
      padding: 8px 10px;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .upm-item:hover { background: var(--bg-hover); }
    .upm-item.active { background: var(--bg-active); }
    .upm-item-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .upm-item-name {
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
      min-width: 0;
    }
    .upm-mark {
      background: var(--mark-bg);
      color: var(--mark-text);
      border-radius: 3px;
      padding: 0 1px;
      font-weight: 700;
    }
    .upm-tag {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--muted);
      background: var(--bg-elev);
      flex-shrink: 0;
    }
    .upm-item-preview {
      font-size: 11.5px;
      color: var(--muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.35;
    }
    .upm-empty-box {
      padding: 14px 12px;
      text-align: center;
      color: var(--muted);
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      align-items: center;
    }
    .upm-footer {
      padding: 6px 10px;
      border-top: 1px solid var(--border);
      background: var(--bg-elev);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: var(--muted);
    }
    .upm-link-btn {
      background: none;
      border: none;
      color: var(--accent);
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 4px;
      border-radius: 4px;
    }
    .upm-link-btn:hover { text-decoration: underline; }

    /* Modal */
    .upm-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      pointer-events: auto;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .upm-backdrop.open { display: flex; }

    .upm-modal {
      width: 840px;
      max-width: 100%;
      height: 580px;
      max-height: 92vh;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 14px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .upm-modal-top {
      padding: 12px 16px;
      background: var(--bg-elev);
      border-bottom: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .upm-modal-title { font-size: 15px; font-weight: 700; }
    .upm-storage-bar {
      padding: 6px 16px;
      border-bottom: 1px solid var(--border);
      font-size: 11.5px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      background: var(--bg);
    }
    .upm-storage-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .upm-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ok);
      display: inline-block;
    }
    .upm-dot.warn { background: var(--warn); }
    .upm-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      align-items: center;
    }
    .upm-btn {
      padding: 6px 11px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .upm-btn:hover { background: var(--bg-hover); }
    .upm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .upm-btn.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text);
    }
    .upm-btn.primary:hover:not(:disabled) { filter: brightness(1.08); }
    .upm-btn.danger {
      color: var(--danger);
      border-color: var(--danger);
    }

    /* Inline Confirm / Banner Strip */
    .upm-banner {
      padding: 8px 16px;
      background: var(--bg-active);
      border-bottom: 1px solid var(--border);
      display: none;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      font-size: 12px;
    }
    .upm-banner.open { display: flex; }

    /* Editor View */
    .upm-modal-body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 255px 1fr;
    }
    .upm-sidebar-col {
      border-right: 1px solid var(--border);
      background: var(--bg-elev);
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .upm-sidebar-search-wrap {
      padding: 8px;
      border-bottom: 1px solid var(--border);
    }
    .upm-sidebar-search {
      width: 100%;
      box-sizing: border-box;
      padding: 6px 9px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 12px;
      outline: none;
    }
    .upm-sidebar-search:focus { border-color: var(--accent); }
    .upm-sidebar {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .upm-side-item {
      padding: 8px 10px;
      border-radius: 7px;
      cursor: pointer;
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .upm-side-item:hover { background: var(--bg-hover); }
    .upm-side-item.active { background: var(--bg-active); font-weight: 600; }
    .upm-editor-pane {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-height: 0;
    }
    .upm-field-label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
    }
    .upm-hint-inline { font-weight: 400; font-size: 11px; }
    .upm-input, .upm-textarea, .upm-select {
      background: var(--bg-elev);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      font-family: inherit;
      font-size: 13px;
      outline: none;
    }
    .upm-input, .upm-textarea { width: 100%; box-sizing: border-box; }
    .upm-input:focus, .upm-textarea:focus, .upm-select:focus { border-color: var(--accent); }
    .upm-textarea-wrap {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .upm-textarea { flex: 1; resize: none; line-height: 1.45; }
    .upm-editor-foot {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .upm-status {
      font-size: 12px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 8px;
    }

    /* Backups View */
    .upm-backups-view {
      flex: 1;
      min-height: 0;
      display: none;
      flex-direction: column;
      padding: 16px;
      gap: 14px;
      overflow: hidden;
    }
    .upm-backups-view.open { display: flex; }
    .upm-backup-settings {
      padding: 12px 14px;
      background: var(--bg-elev);
      border: 1px solid var(--border);
      border-radius: 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 12.5px;
    }
    .upm-snapshot-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .upm-snap-list {
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow-y: auto;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .upm-snap-row {
      padding: 9px 10px;
      border-radius: 8px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }
    .upm-snap-row:hover { background: var(--bg-hover); }
    .upm-snap-row.active { background: var(--bg-active); }
    .upm-snap-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .upm-snap-reason {
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .upm-snap-sub { font-size: 11px; color: var(--muted); }
    .upm-snap-preview {
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--bg-elev);
      padding: 10px 12px;
      overflow-y: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      white-space: pre-wrap;
      line-height: 1.45;
    }
  `;
  shadow.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'upm-root';
  shadow.appendChild(root);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function appendHighlightedText(container, text, indices) {
    if (!indices || indices.length === 0) {
      container.textContent = text;
      return;
    }
    const set = new Set(indices);
    let buf = '';
    let inMark = false;
    const flush = () => {
      if (!buf) return;
      if (inMark) container.appendChild(el('mark', 'upm-mark', buf));
      else container.appendChild(document.createTextNode(buf));
      buf = '';
    };
    for (let i = 0; i < text.length; i++) {
      const want = set.has(i);
      if (want !== inMark) {
        flush();
        inMark = want;
      }
      buf += text[i];
    }
    flush();
  }

  // Floating Menu
  const menuEl = el('div', 'upm-menu');
  const menuHeader = el('div', 'upm-menu-header');
  const menuTitle = el('span', '', 'Saved Prompts');
  const queryBadge = el('span', 'upm-query-badge', '\\');
  menuHeader.append(menuTitle, queryBadge);

  const listEl = el('div', 'upm-list');

  const menuFooter = el('div', 'upm-footer');
  const hintsEl = el('span', '', '↑↓ select · ↵ insert · esc close');
  const manageBtn = el('button', 'upm-link-btn', 'Manage');
  manageBtn.type = 'button';
  manageBtn.addEventListener('mousedown', (e) => e.preventDefault());
  manageBtn.addEventListener('click', () => {
    closeMenu();
    openManagerModal();
  });
  menuFooter.append(hintsEl, manageBtn);

  menuEl.append(menuHeader, listEl, menuFooter);
  root.appendChild(menuEl);

  // =========================================================================
  // 5. Caret Coordinates & Safe DOM Replacement (+ {{cursor}} support)
  // =========================================================================

  function getTextareaCaretRect(textarea, pos) {
    const cs = getComputedStyle(textarea);
    const mirror = document.createElement('div');
    const props = [
      'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
      'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize',
      'lineHeight', 'fontFamily', 'letterSpacing', 'textTransform', 'textIndent'
    ];
    mirror.style.position = 'fixed';
    mirror.style.top = '-9999px';
    mirror.style.left = '-9999px';
    mirror.style.visibility = 'hidden';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordWrap = 'break-word';
    mirror.style.overflowWrap = 'break-word';
    for (const p of props) mirror.style[p] = cs[p];

    mirror.textContent = textarea.value.slice(0, pos);
    const span = document.createElement('span');
    span.textContent = '\u200b';
    mirror.appendChild(span);
    document.body.appendChild(mirror);

    const taRect = textarea.getBoundingClientRect();
    const spanRect = span.getBoundingClientRect();
    const mirRect = mirror.getBoundingClientRect();
    mirror.remove();

    const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3 || 20;
    const left = taRect.left + (spanRect.left - mirRect.left) - textarea.scrollLeft;
    const top = taRect.top + (spanRect.top - mirRect.top) - textarea.scrollTop;

    return {
      left: Math.max(taRect.left, Math.min(left, taRect.right)),
      top: Math.max(taRect.top, Math.min(top, taRect.bottom)),
      bottom: Math.max(taRect.top, Math.min(top + lineH, taRect.bottom))
    };
  }

  function getContentEditableCaretRect(range, fallbackEl) {
    let rect = range.getBoundingClientRect();
    if (rect && (rect.width > 0 || rect.height > 0)) return rect;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect && (rect.width > 0 || rect.height > 0)) return rect;
    }
    return fallbackEl.getBoundingClientRect();
  }

  function positionMenu(anchorRect) {
    menuEl.style.visibility = 'hidden';
    menuEl.classList.add('open');

    const menuRect = menuEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;

    const spaceBelow = vh - anchorRect.bottom - gap;
    const spaceAbove = anchorRect.top - gap;

    let top;
    if (spaceBelow < menuRect.height && spaceAbove > spaceBelow) {
      top = Math.max(8, anchorRect.top - menuRect.height - gap);
    } else {
      top = Math.min(vh - menuRect.height - 8, anchorRect.bottom + gap);
    }

    const left = Math.max(8, Math.min(anchorRect.left, vw - menuRect.width - 8));
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
    menuEl.style.visibility = 'visible';
  }

  function buildBackwardRange(block, endContainer, endOffset, charCount) {
    const boundary = document.createRange();
    boundary.setStart(endContainer, endOffset);
    boundary.collapse(true);

    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const slices = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node === endContainer) {
        slices.push({ node, len: endOffset });
        break;
      }
      if (boundary.comparePoint(node, node.length) <= 0) {
        slices.push({ node, len: node.length });
      }
    }

    let remaining = charCount;
    for (let i = slices.length - 1; i >= 0; i--) {
      const s = slices[i];
      if (s.len >= remaining) {
        const range = document.createRange();
        range.setStart(s.node, s.len - remaining);
        range.setEnd(endContainer, endOffset);
        return range;
      }
      remaining -= s.len;
    }
    return null;
  }

  function expandDynamicTokens(raw) {
    let text = raw.replace(/\r\n/g, '\n');
    const today = new Date().toISOString().slice(0, 10);
    text = text.replace(/\{\{date\}\}/gi, today);

    const cursorMatch = /\{\{cursor\}\}/i.exec(text);
    const hasCursor = Boolean(cursorMatch);
    if (hasCursor) {
      let usedFirst = false;
      text = text.replace(/\{\{cursor\}\}/gi, () => {
        if (!usedFirst) {
          usedFirst = true;
          return CURSOR_TOKEN;
        }
        return '';
      });
    }
    return { text, hasCursor };
  }

  function replaceInTextarea(textarea, start, end, rawContents) {
    const { text: tokenized, hasCursor } = expandDynamicTokens(rawContents);
    const cursorOffset = hasCursor ? tokenized.indexOf(CURSOR_TOKEN) : -1;
    const finalText = hasCursor ? tokenized.replace(CURSOR_TOKEN, '') : tokenized;

    const prev = textarea.value;
    const expected = prev.slice(0, start) + finalText + prev.slice(end);

    textarea.focus();
    textarea.setSelectionRange(start, end);

    let ok = false;
    try {
      ok = document.execCommand('insertText', false, finalText);
    } catch {
      ok = false;
    }

    if (!ok || textarea.value !== expected) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(textarea, expected);
      textarea.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: finalText
        })
      );
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const caret = cursorOffset !== -1 ? start + cursorOffset : start + finalText.length;
    textarea.setSelectionRange(caret, caret);
  }

  function placeCaretAtToken(editor, token) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.nodeValue.indexOf(token);
      if (idx !== -1) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + token.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);

        let deleted = false;
        try {
          deleted = document.execCommand('delete', false);
        } catch {
          deleted = false;
        }
        if (!deleted || (node.isConnected && node.nodeValue.includes(token))) {
          range.deleteContents();
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          editor.dispatchEvent(
            new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' })
          );
        }
        return true;
      }
    }
    return false;
  }

  function replaceInContentEditable(editor, replaceRange, rawContents) {
    const { text, hasCursor } = expandDynamicTokens(rawContents);

    editor.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(replaceRange);

    let ok = false;
    try {
      ok = document.execCommand('insertText', false, text);
    } catch {
      ok = false;
    }

    if (!ok) {
      replaceRange.deleteContents();
      const frag = document.createDocumentFragment();
      const lines = text.split('\n');
      let lastNode = null;
      lines.forEach((line, idx) => {
        if (idx > 0) {
          lastNode = document.createElement('br');
          frag.appendChild(lastNode);
        }
        if (line.length > 0) {
          lastNode = document.createTextNode(line);
          frag.appendChild(lastNode);
        }
      });
      replaceRange.insertNode(frag);
      if (lastNode) {
        const after = document.createRange();
        after.setStartAfter(lastNode);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: text
        })
      );
    }

    if (hasCursor) {
      placeCaretAtToken(editor, CURSOR_TOKEN);
    }
  }

  // =========================================================================
  // 6. Menu State & Interaction
  // =========================================================================

  const state = {
    open: false,
    editor: null,
    isTextarea: false,
    taAnchorIndex: -1,
    taEndIndex: -1,
    ceBlock: null,
    ceAnchorCharIndex: -1,
    ceReplaceRange: null,
    query: '',
    results: [],
    selectedIndex: 0
  };

  function closeMenu() {
    state.open = false;
    state.editor = null;
    state.ceBlock = null;
    state.ceReplaceRange = null;
    menuEl.classList.remove('open');
  }

  function insertSelectedPrompt(promptObj) {
    if (!state.open || !state.editor || !promptObj) return;
    const editor = state.editor;
    recordPromptUsage(promptObj.name);

    if (state.isTextarea) {
      const start = state.taAnchorIndex;
      const end = state.taEndIndex;
      closeMenu();
      replaceInTextarea(editor, start, end, promptObj.contents);
    } else {
      const range = state.ceReplaceRange;
      closeMenu();
      if (range) replaceInContentEditable(editor, range, promptObj.contents);
    }
  }

  function updateActiveHighlight() {
    Array.from(listEl.children).forEach((child, idx) => {
      if (child.classList.contains('upm-item')) {
        child.classList.toggle('active', idx === state.selectedIndex);
      }
    });
    const activeNode = listEl.children[state.selectedIndex];
    if (activeNode) activeNode.scrollIntoView({ block: 'nearest' });
  }

  function renderMenu(anchorRect) {
    root.dataset.theme = isDarkTheme() ? 'dark' : 'light';
    queryBadge.textContent = `\\${state.query}`;

    state.results = searchPrompts(loadPrompts(), state.query);
    if (state.selectedIndex >= state.results.length) {
      state.selectedIndex = Math.max(0, state.results.length - 1);
    }

    listEl.replaceChildren();
    if (state.results.length === 0) {
      const box = el('div', 'upm-empty-box');
      box.appendChild(el('span', '', `No prompt found matching "${state.query}"`));
      const cleanName = state.query.trim();
      if (cleanName) {
        const quickAdd = el('button', 'upm-btn primary', `+ Create "${cleanName}"`);
        quickAdd.type = 'button';
        quickAdd.addEventListener('mousedown', (e) => e.preventDefault());
        quickAdd.addEventListener('click', () => {
          closeMenu();
          openManagerModal(cleanName);
        });
        box.appendChild(quickAdd);
      }
      listEl.appendChild(box);
    } else {
      state.results.forEach((hit, idx) => {
        const item = el('div', 'upm-item' + (idx === state.selectedIndex ? ' active' : ''));
        const topRow = el('div', 'upm-item-top');
        const nameEl = el('div', 'upm-item-name');
        appendHighlightedText(nameEl, hit.prompt.name, hit.indices);
        topRow.appendChild(nameEl);

        if (hit.matchType === 'body') {
          topRow.appendChild(el('span', 'upm-tag', 'in body'));
        }
        item.appendChild(topRow);
        item.appendChild(el('div', 'upm-item-preview', hit.preview));

        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('mouseenter', () => {
          state.selectedIndex = idx;
          updateActiveHighlight();
        });
        item.addEventListener('click', () => insertSelectedPrompt(hit.prompt));
        listEl.appendChild(item);
      });
    }

    positionMenu(anchorRect);
    const activeNode = listEl.children[state.selectedIndex];
    if (activeNode) activeNode.scrollIntoView({ block: 'nearest' });
  }

  function verifyCaretStillAnchored() {
    if (!state.open || !state.editor) return;
    if (!isVisible(state.editor)) {
      closeMenu();
      return;
    }

    if (state.isTextarea) {
      if (document.activeElement !== state.editor) return;
      const start = state.editor.selectionStart;
      const end = state.editor.selectionEnd;
      if (
        start !== end ||
        start <= state.taAnchorIndex ||
        start > state.taEndIndex ||
        state.editor.value[state.taAnchorIndex] !== '\\'
      ) {
        closeMenu();
      }
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !state.editor.contains(sel.anchorNode)) {
      closeMenu();
      return;
    }
    const r = sel.getRangeAt(0);
    const startNodeEl =
      r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentElement : r.startContainer;
    const block = startNodeEl?.closest('p, li, blockquote, pre, div') || state.editor;
    if (block !== state.ceBlock) {
      closeMenu();
      return;
    }
    const preRange = document.createRange();
    preRange.selectNodeContents(block);
    preRange.setEnd(r.startContainer, r.startOffset);
    const txt = preRange.toString();
    if (txt.length <= state.ceAnchorCharIndex || txt[state.ceAnchorCharIndex] !== '\\') {
      closeMenu();
    }
  }

  function handleInput(e) {
    if (e.isComposing) return;
    const editor = getTargetEditor(e.target);
    if (!editor) {
      if (state.open) closeMenu();
      return;
    }

    const inputType = e.inputType || '';
    const isPaste =
      inputType.startsWith('insertFromPaste') || inputType.startsWith('insertFromDrop');
    const typedBackslash = !isPaste && e.data === '\\';

    if (editor.tagName === 'TEXTAREA') {
      const pos = editor.selectionStart;
      const val = editor.value;

      if (typedBackslash && pos > 0 && val[pos - 1] === '\\') {
        state.open = true;
        state.editor = editor;
        state.isTextarea = true;
        state.taAnchorIndex = pos - 1;
        state.taEndIndex = pos;
        state.query = '';
        state.selectedIndex = 0;
        renderMenu(getTextareaCaretRect(editor, pos));
        return;
      }

      if (state.open && state.editor === editor && state.isTextarea) {
        if (pos <= state.taAnchorIndex || val[state.taAnchorIndex] !== '\\') {
          closeMenu();
          return;
        }
        const query = val.slice(state.taAnchorIndex + 1, pos);
        if (query.includes('\n')) {
          closeMenu();
          return;
        }
        state.taEndIndex = pos;
        state.query = query;
        state.selectedIndex = 0;
        renderMenu(getTextareaCaretRect(editor, pos));
      }
      return;
    }

    // ContentEditable (ChatGPT ProseMirror)
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      if (state.open) closeMenu();
      return;
    }
    const caretRange = sel.getRangeAt(0);
    if (!editor.contains(caretRange.startContainer)) {
      if (state.open) closeMenu();
      return;
    }

    const startNodeEl =
      caretRange.startContainer.nodeType === Node.TEXT_NODE
        ? caretRange.startContainer.parentElement
        : caretRange.startContainer;
    const block = startNodeEl?.closest('p, li, blockquote, pre, div') || editor;

    const preRange = document.createRange();
    preRange.selectNodeContents(block);
    preRange.setEnd(caretRange.startContainer, caretRange.startOffset);
    const textBefore = preRange.toString();

    if (typedBackslash && textBefore.endsWith('\\')) {
      const replaceRange = buildBackwardRange(
        block,
        caretRange.startContainer,
        caretRange.startOffset,
        1
      );
      if (!replaceRange) return;
      state.open = true;
      state.editor = editor;
      state.isTextarea = false;
      state.ceBlock = block;
      state.ceAnchorCharIndex = textBefore.length - 1;
      state.ceReplaceRange = replaceRange;
      state.query = '';
      state.selectedIndex = 0;
      renderMenu(getContentEditableCaretRect(replaceRange, editor));
      return;
    }

    if (state.open && state.editor === editor && !state.isTextarea) {
      if (
        block !== state.ceBlock ||
        textBefore.length <= state.ceAnchorCharIndex ||
        textBefore[state.ceAnchorCharIndex] !== '\\'
      ) {
        closeMenu();
        return;
      }
      const query = textBefore.slice(state.ceAnchorCharIndex + 1);
      if (query.includes('\n')) {
        closeMenu();
        return;
      }
      const replaceRange = buildBackwardRange(
        block,
        caretRange.startContainer,
        caretRange.startOffset,
        1 + query.length
      );
      if (!replaceRange) {
        closeMenu();
        return;
      }
      state.ceReplaceRange = replaceRange;
      state.query = query;
      state.selectedIndex = 0;
      renderMenu(getContentEditableCaretRect(replaceRange, editor));
    }
  }

  function handleKeyDownCapture(e) {
    if (managerBackdrop.classList.contains('open')) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!backupsView.classList.contains('open')) saveCurrentPrompt();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeManagerModal();
      }
      return;
    }

    if (!state.open) return;

    if (e.key === 'ArrowDown') {
      if (state.results.length > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        state.selectedIndex = (state.selectedIndex + 1) % state.results.length;
        updateActiveHighlight();
      }
    } else if (e.key === 'ArrowUp') {
      if (state.results.length > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        state.selectedIndex =
          (state.selectedIndex - 1 + state.results.length) % state.results.length;
        updateActiveHighlight();
      }
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (state.results.length > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        insertSelectedPrompt(state.results[state.selectedIndex].prompt);
      } else {
        closeMenu();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeMenu();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      setTimeout(verifyCaretStillAnchored, 0);
    }
  }

  // =========================================================================
  // 7. Prompt Manager + Automatic Backups View
  // =========================================================================

  const managerBackdrop = el('div', 'upm-backdrop');
  const modalEl = el('div', 'upm-modal');

  const modalTop = el('div', 'upm-modal-top');
  const modalTitle = el('div', 'upm-modal-title', 'Manage Saved Prompts');

  const modalActions = el('div', 'upm-actions');
  const btnNew = el('button', 'upm-btn primary', '+ New');
  const btnDuplicate = el('button', 'upm-btn', 'Duplicate');
  const btnBackups = el('button', 'upm-btn', 'Backups');
  const btnImport = el('button', 'upm-btn', 'Import JSON');
  const btnExport = el('button', 'upm-btn', 'Export JSON');
  const btnClose = el('button', 'upm-btn', 'Close');
  modalActions.append(btnNew, btnDuplicate, btnBackups, btnImport, btnExport, btnClose);
  modalTop.append(modalTitle, modalActions);

  const storageBar = el('div', 'upm-storage-bar');
  const storagePill = el('span', 'upm-storage-pill');
  const storageDot = el('span', 'upm-dot');
  const storageText = el('span', '', 'Extension Storage · Rolling auto-backups active');
  storagePill.append(storageDot, storageText);
  const backupStatusRight = el('span', '', '');
  storageBar.append(storagePill, backupStatusRight);

  // Inline Banner (used for Import Merge/Replace or Unsaved prompt warning)
  const bannerEl = el('div', 'upm-banner');
  const bannerMsg = el('span', '', '');
  const bannerBtns = el('div', 'upm-actions');
  bannerEl.append(bannerMsg, bannerBtns);

  // Editor Body
  const modalBody = el('div', 'upm-modal-body');
  const sidebarCol = el('div', 'upm-sidebar-col');
  const searchWrap = el('div', 'upm-sidebar-search-wrap');
  const sidebarSearch = el('input', 'upm-sidebar-search');
  sidebarSearch.type = 'search';
  sidebarSearch.placeholder = 'Filter prompts...';
  searchWrap.appendChild(sidebarSearch);
  const sidebarEl = el('div', 'upm-sidebar');
  sidebarCol.append(searchWrap, sidebarEl);

  const editorPane = el('div', 'upm-editor-pane');
  const nameGroup = el('div');
  const nameLabel = el('label', 'upm-field-label');
  nameLabel.appendChild(el('span', '', 'Prompt Name'));
  nameLabel.appendChild(el('span', 'upm-hint-inline', 'Supports acronym search (e.g. \\cr)'));
  const nameInput = el('input', 'upm-input');
  nameInput.type = 'text';
  nameInput.placeholder = 'e.g. Code Review';
  nameGroup.append(nameLabel, nameInput);

  const contentGroup = el('div', 'upm-textarea-wrap');
  const contentLabel = el('label', 'upm-field-label');
  contentLabel.appendChild(el('span', '', 'Prompt Contents'));
  contentLabel.appendChild(el('span', 'upm-hint-inline', 'Tokens: {{cursor}} · {{date}}'));
  const contentInput = el('textarea', 'upm-textarea');
  contentInput.placeholder = 'Enter the full prompt text... Use {{cursor}} to set caret spot.';
  contentGroup.append(contentLabel, contentInput);

  const editorFoot = el('div', 'upm-editor-foot');
  const statusEl = el('div', 'upm-status');
  const footBtns = el('div', 'upm-actions');
  const btnDelete = el('button', 'upm-btn danger', 'Delete');
  const btnSave = el('button', 'upm-btn primary', 'Save (⌘S)');
  footBtns.append(btnDelete, btnSave);
  editorFoot.append(statusEl, footBtns);

  editorPane.append(nameGroup, contentGroup, editorFoot);
  modalBody.append(sidebarCol, editorPane);

  // Backups View
  const backupsView = el('div', 'upm-backups-view');
  const backupSettings = el('div', 'upm-backup-settings');
  const autoExportWrap = el('div', 'upm-actions');
  autoExportWrap.appendChild(el('span', '', 'Auto-download JSON backup to Downloads:'));
  const autoSelect = el('select', 'upm-select');
  [
    { v: '0', l: 'Off (manual Export only)' },
    { v: '7', l: 'Every 7 days' },
    { v: '14', l: 'Every 14 days' },
    { v: '30', l: 'Every 30 days' }
  ].forEach((opt) => {
    const o = el('option', '', opt.l);
    o.value = opt.v;
    autoSelect.appendChild(o);
  });
  autoExportWrap.appendChild(autoSelect);

  const snapActionsWrap = el('div', 'upm-actions');
  const btnRestoreSnap = el('button', 'upm-btn primary', 'Restore Selected Snapshot');
  const btnBackToEditor = el('button', 'upm-btn', '← Back to Editor');
  snapActionsWrap.append(btnRestoreSnap, btnBackToEditor);
  backupSettings.append(autoExportWrap, snapActionsWrap);

  const snapGrid = el('div', 'upm-snapshot-grid');
  const snapListEl = el('div', 'upm-snap-list');
  const snapPreviewEl = el('div', 'upm-snap-preview', 'Select a snapshot to preview.');
  snapGrid.append(snapListEl, snapPreviewEl);
  backupsView.append(backupSettings, snapGrid);

  modalEl.append(modalTop, storageBar, bannerEl, modalBody, backupsView);
  managerBackdrop.appendChild(modalEl);
  root.appendChild(managerBackdrop);

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.style.display = 'none';
  root.appendChild(fileInput);

  let modalPrompts = [];
  let activeModalIdx = -1;
  let modalDirty = false;
  let lastDeletedBackup = null;
  let activeSnapIdx = 0;

  function showBanner(msg, buttons) {
    bannerMsg.textContent = msg;
    bannerBtns.replaceChildren();
    buttons.forEach((b) => {
      const btn = el('button', 'upm-btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), b.label);
      btn.addEventListener('click', b.onClick);
      bannerBtns.appendChild(btn);
    });
    bannerEl.classList.add('open');
  }

  function hideBanner() {
    bannerEl.classList.remove('open');
    bannerBtns.replaceChildren();
  }

  function setStatus(msg, undoLabel, onUndo) {
    statusEl.replaceChildren();
    statusEl.appendChild(el('span', '', msg));
    if (undoLabel && onUndo) {
      const u = el('button', 'upm-link-btn', undoLabel);
      u.addEventListener('click', onUndo);
      statusEl.appendChild(u);
    }
  }

  function refreshBackupStatusBar() {
    const meta = loadMeta();
    const snaps = loadSnapshots();
    btnBackups.textContent = `Backups (${snaps.length})`;

    let exportMsg = 'Last JSON export: Never';
    if (meta.lastExportAt > 0) {
      const days = Math.floor((Date.now() - meta.lastExportAt) / 86400000);
      exportMsg = days === 0 ? 'Last JSON export: Today' : `Last JSON export: ${days}d ago`;
      storageDot.className = days > 14 ? 'upm-dot warn' : 'upm-dot';
    } else {
      storageDot.className = 'upm-dot warn';
    }
    backupStatusRight.textContent = `${modalPrompts.length} prompts · ${exportMsg}`;
  }

  function markUnsaved() {
    if (activeModalIdx >= 0) {
      modalDirty = true;
      setStatus('Unsaved changes (click Save or press ⌘S)');
    }
  }

  nameInput.addEventListener('input', markUnsaved);
  contentInput.addEventListener('input', markUnsaved);
  sidebarSearch.addEventListener('input', () => renderModalList());

  function switchPromptSelection(idx) {
    if (idx === activeModalIdx) return;
    if (modalDirty) {
      showBanner('You have unsaved changes to the current prompt.', [
        {
          label: 'Save & Switch',
          primary: true,
          onClick: () => {
            saveCurrentPrompt();
            hideBanner();
            activeModalIdx = idx;
            modalDirty = false;
            renderModalList();
          }
        },
        {
          label: 'Discard',
          danger: true,
          onClick: () => {
            hideBanner();
            activeModalIdx = idx;
            modalDirty = false;
            setStatus('');
            renderModalList();
          }
        },
        { label: 'Cancel', onClick: hideBanner }
      ]);
      return;
    }
    activeModalIdx = idx;
    setStatus('');
    renderModalList();
  }

  function renderModalList() {
    refreshBackupStatusBar();
    sidebarEl.replaceChildren();

    const filter = sidebarSearch.value.trim().toLowerCase();
    const indexed = modalPrompts
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => !filter || p.name.toLowerCase().includes(filter));

    if (modalPrompts.length === 0) {
      sidebarEl.appendChild(el('div', 'upm-empty-box', 'No prompts yet. Click "+ New".'));
      nameInput.value = '';
      contentInput.value = '';
      nameInput.disabled = true;
      contentInput.disabled = true;
      btnSave.disabled = true;
      btnDelete.disabled = true;
      btnDuplicate.disabled = true;
      return;
    }

    nameInput.disabled = false;
    contentInput.disabled = false;
    btnSave.disabled = false;
    btnDelete.disabled = false;
    btnDuplicate.disabled = false;

    if (activeModalIdx < 0 || activeModalIdx >= modalPrompts.length) {
      activeModalIdx = 0;
    }

    if (indexed.length === 0) {
      sidebarEl.appendChild(el('div', 'upm-empty-box', 'No matching prompt names.'));
    } else {
      indexed.forEach(({ p, idx }) => {
        const item = el('div', 'upm-side-item' + (idx === activeModalIdx ? ' active' : ''), p.name);
        item.addEventListener('click', () => switchPromptSelection(idx));
        sidebarEl.appendChild(item);
      });
    }

    if (!modalDirty) {
      const cur = modalPrompts[activeModalIdx];
      nameInput.value = cur.name;
      contentInput.value = cur.contents;
    }
  }

  function saveCurrentPrompt() {
    if (activeModalIdx < 0 || !modalPrompts[activeModalIdx]) return;
    const prevName = modalPrompts[activeModalIdx].name;
    modalPrompts[activeModalIdx] = {
      name: nameInput.value.trim() || 'Untitled Prompt',
      contents: contentInput.value
    };
    modalPrompts = savePromptsWithBackup(modalPrompts, `Before edit: "${prevName}"`);
    modalDirty = false;
    hideBanner();
    const autoFile = maybeAutoExportOnUserGesture();
    setStatus(autoFile ? `Saved! Auto-backup exported: ${autoFile}` : 'Saved!');
    renderModalList();
  }

  function openBackupsView() {
    hideBanner();
    modalBody.style.display = 'none';
    backupsView.classList.add('open');
    modalTitle.textContent = 'Automatic Backups & History';
    btnNew.style.display = 'none';
    btnDuplicate.style.display = 'none';
    btnBackups.style.display = 'none';

    const meta = loadMeta();
    autoSelect.value = String(meta.autoExportDays || 0);
    activeSnapIdx = 0;
    renderBackupsList();
  }

  function closeBackupsView() {
    backupsView.classList.remove('open');
    modalBody.style.display = 'grid';
    modalTitle.textContent = 'Manage Saved Prompts';
    btnNew.style.display = '';
    btnDuplicate.style.display = '';
    btnBackups.style.display = '';
    renderModalList();
  }

  function renderBackupsList() {
    const snaps = loadSnapshots();
    snapListEl.replaceChildren();

    if (snaps.length === 0) {
      snapListEl.appendChild(el('div', 'upm-empty-box', 'No snapshots recorded yet.'));
      snapPreviewEl.textContent = 'Snapshots are created automatically whenever you edit, delete, or import.';
      btnRestoreSnap.disabled = true;
      return;
    }

    btnRestoreSnap.disabled = false;
    if (activeSnapIdx >= snaps.length) activeSnapIdx = 0;

    snaps.forEach((s, idx) => {
      const row = el('div', 'upm-snap-row' + (idx === activeSnapIdx ? ' active' : ''));
      const metaCol = el('div', 'upm-snap-meta');
      metaCol.appendChild(el('div', 'upm-snap-reason', s.reason));
      metaCol.appendChild(
        el('div', 'upm-snap-sub', `${new Date(s.ts).toLocaleString()} · ${s.count} prompts`)
      );
      row.appendChild(metaCol);
      row.addEventListener('click', () => {
        activeSnapIdx = idx;
        renderBackupsList();
      });
      snapListEl.appendChild(row);
    });

    const selected = snaps[activeSnapIdx];
    snapPreviewEl.textContent = selected
      ? JSON.stringify(selected.prompts, null, 2)
      : '';
  }

  function openManagerModal(initialNewName = '') {
    root.dataset.theme = isDarkTheme() ? 'dark' : 'light';
    closeBackupsView();
    hideBanner();
    sidebarSearch.value = '';
    modalDirty = false;
    modalPrompts = loadPrompts();

    if (initialNewName) {
      modalPrompts.push({ name: initialNewName, contents: '' });
      modalPrompts = savePromptsWithBackup(modalPrompts, `Before quick-create: "${initialNewName}"`);
      activeModalIdx = modalPrompts.length - 1;
      setStatus(`Created "${initialNewName}". Add contents and click Save.`);
    } else {
      activeModalIdx = modalPrompts.length > 0 ? 0 : -1;
      const autoFile = maybeAutoExportOnUserGesture();
      setStatus(autoFile ? `Auto-backup exported: ${autoFile}` : '');
    }

    renderModalList();
    managerBackdrop.classList.add('open');
    if (initialNewName) contentInput.focus();
  }

  function closeManagerModal() {
    hideBanner();
    managerBackdrop.classList.remove('open');
  }

  btnNew.addEventListener('click', () => {
    if (modalDirty) saveCurrentPrompt();
    modalPrompts.push({ name: 'New Prompt', contents: '' });
    activeModalIdx = modalPrompts.length - 1;
    modalPrompts = savePromptsWithBackup(modalPrompts, 'Before creating prompt');
    modalDirty = false;
    setStatus('Created new prompt.');
    renderModalList();
    nameInput.focus();
    nameInput.select();
  });

  btnDuplicate.addEventListener('click', () => {
    if (activeModalIdx < 0 || !modalPrompts[activeModalIdx]) return;
    if (modalDirty) saveCurrentPrompt();
    const src = modalPrompts[activeModalIdx];
    modalPrompts.splice(activeModalIdx + 1, 0, {
      name: `${src.name} (Copy)`,
      contents: src.contents
    });
    activeModalIdx += 1;
    modalPrompts = savePromptsWithBackup(modalPrompts, `Before duplicating "${src.name}"`);
    modalDirty = false;
    setStatus('Duplicated prompt.');
    renderModalList();
    nameInput.focus();
    nameInput.select();
  });

  btnSave.addEventListener('click', saveCurrentPrompt);

  btnDelete.addEventListener('click', () => {
    if (activeModalIdx < 0) return;
    const removed = modalPrompts[activeModalIdx];
    const removedIdx = activeModalIdx;
    lastDeletedBackup = modalPrompts.map((p) => ({ ...p }));

    modalPrompts.splice(activeModalIdx, 1);
    activeModalIdx = Math.min(activeModalIdx, modalPrompts.length - 1);
    modalPrompts = savePromptsWithBackup(modalPrompts, `Before delete: "${removed.name}"`);
    modalDirty = false;
    hideBanner();
    renderModalList();

    setStatus(`Deleted "${removed.name}".`, 'Undo', () => {
      if (!lastDeletedBackup) return;
      modalPrompts = savePromptsWithBackup(lastDeletedBackup, 'Before undo delete');
      activeModalIdx = Math.min(removedIdx, modalPrompts.length - 1);
      lastDeletedBackup = null;
      setStatus(`Restored "${removed.name}".`);
      renderModalList();
    });
  });

  btnBackups.addEventListener('click', openBackupsView);
  btnBackToEditor.addEventListener('click', closeBackupsView);

  autoSelect.addEventListener('change', () => {
    const meta = loadMeta();
    meta.autoExportDays = parseInt(autoSelect.value, 10) || 0;
    saveMeta(meta);
    refreshBackupStatusBar();
  });

  btnRestoreSnap.addEventListener('click', () => {
    const snaps = loadSnapshots();
    const target = snaps[activeSnapIdx];
    if (!target) return;
    modalPrompts = savePromptsWithBackup(
      target.prompts,
      `Before restoring snapshot (${new Date(target.ts).toLocaleTimeString()})`
    );
    activeModalIdx = modalPrompts.length > 0 ? 0 : -1;
    modalDirty = false;
    closeBackupsView();
    setStatus(`Restored ${target.count} prompts from snapshot.`);
  });

  btnExport.addEventListener('click', () => {
    const filename = exportPromptsDownload(loadPrompts());
    refreshBackupStatusBar();
    setStatus(`Exported ${filename} to Downloads.`);
  });

  btnImport.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = normalizePrompts(parsed);
      if (!incoming) {
        setStatus('Invalid JSON: expected [{ "name": "...", "contents": "..." }]');
        return;
      }

      if (backupsView.classList.contains('open')) closeBackupsView();

      showBanner(`Loaded ${incoming.length} prompts from "${file.name}". How should they be imported?`, [
        {
          label: 'Merge Safely',
          primary: true,
          onClick: () => {
            const byName = new Map(modalPrompts.map((p) => [p.name, p]));
            let added = 0;
            let updated = 0;
            for (const p of incoming) {
              if (byName.has(p.name)) updated++;
              else added++;
              byName.set(p.name, p);
            }
            modalPrompts = savePromptsWithBackup(
              Array.from(byName.values()),
              `Before merge import (${file.name})`
            );
            activeModalIdx = modalPrompts.length > 0 ? 0 : -1;
            modalDirty = false;
            hideBanner();
            renderModalList();
            setStatus(`Merged (${added} added, ${updated} updated).`);
          }
        },
        {
          label: 'Replace All',
          danger: true,
          onClick: () => {
            modalPrompts = savePromptsWithBackup(incoming, `Before replace import (${file.name})`);
            activeModalIdx = modalPrompts.length > 0 ? 0 : -1;
            modalDirty = false;
            hideBanner();
            renderModalList();
            setStatus(`Replaced with ${incoming.length} prompts (backup snapshot saved).`);
          }
        },
        { label: 'Cancel', onClick: hideBanner }
      ]);
    } catch {
      setStatus('Failed to parse JSON file.');
    }
  });

  btnClose.addEventListener('click', closeManagerModal);
  managerBackdrop.addEventListener('mousedown', (e) => {
    if (e.target === managerBackdrop) closeManagerModal();
  });

  // =========================================================================
  // 8. Global Listeners
  // =========================================================================

  document.addEventListener('input', handleInput, true);
  window.addEventListener('keydown', handleKeyDownCapture, true);
  document.addEventListener('mouseup', () => {
    if (state.open) setTimeout(verifyCaretStillAnchored, 0);
  });
  document.addEventListener('mousedown', (e) => {
    if (state.open && !e.composedPath().includes(host)) closeMenu();
  });
  window.addEventListener('scroll', () => {
    if (state.open) closeMenu();
  }, true);
  window.addEventListener('resize', () => {
    if (state.open) closeMenu();
  });

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Manage Saved Prompts', () => openManagerModal(''));
  }
})();
