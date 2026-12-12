// ==UserScript==
// @name          AniList - Scores Everywhere
// @namespace     https://github.com/mysticflute
// @version       2.0
// @description   Shows colored native AniList scores on list cards, search cards, recommendations, relations, and headers.
// @author        me & assistant
// @match         https://anilist.co/*
// @connect       graphql.anilist.co
// @grant         GM_xmlhttpRequest
// @grant         GM.xmlHttpRequest
// @run-at        document-end
// @license       MIT
// ==/UserScript==

(function () {
  'use strict';

  // --- SVG Icons ---
  const svg = {
    smile: `<svg aria-hidden="true" focusable="false" role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 496 512" style="width: 13px; height: 13px; fill: currentColor; vertical-align: -1px; flex-shrink: 0;"><path fill="currentColor" d="M248 8C111 8 0 119 0 256s111 248 248 248 248-111 248-248S385 8 248 8zm0 448c-110.3 0-200-89.7-200-200S137.7 56 248 56s200 89.7 200 200-89.7 200-200 200zm-80-216c17.7 0 32-14.3 32-32s-14.3-32-32-32-32 14.3-32 32 14.3 32 32 32zm160 0c17.7 0 32-14.3 32-32s-14.3-32-32-32-32 14.3-32 32 14.3 32 32 32zm4 72.6c-20.8 25-51.5 39.4-84 39.4s-63.2-14.3-84-39.4c-8.5-10.2-23.7-11.5-33.8-3.1-10.2 8.5-11.5 23.6-3.1 33.8 30 36 74.1 56.6 120.9 56.6s90.9-20.6 120.9-56.6c8.5-10.2 7.1-25.3-3.1-33.8-10.1-8.4-25.3-7.1-33.8 3.1z"></path></svg>`,
    straight: `<svg aria-hidden="true" focusable="false" role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 496 512" style="width: 13px; height: 13px; fill: currentColor; vertical-align: -1px; flex-shrink: 0;"><path fill="currentColor" d="M248 8C111 8 0 119 0 256s111 248 248 248 248-111 248-248S385 8 248 8zm0 448c-110.3 0-200-89.7-200-200S137.7 56 248 56s200 89.7 200 200-89.7 200-200 200zm-80-216c17.7 0 32-14.3 32-32s-14.3-32-32-32-32 14.3-32 32 14.3 32 32 32zm160-64c-17.7 0-32 14.3-32 32s14.3 32 32 32 32-14.3 32-32-14.3-32-32-32zm8 144H160c-13.2 0-24 10.8-24 24s10.8 24 24 24h176c13.2 0 24-10.8 24-24s-10.8-24-24-24z"></path></svg>`,
    frown: `<svg aria-hidden="true" focusable="false" role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 496 512" style="width: 13px; height: 13px; fill: currentColor; vertical-align: -1px; flex-shrink: 0;"><path fill="currentColor" d="M248 8C111 8 0 119 0 256s111 248 248 248 248-111 248-248S385 8 248 8zm0 448c-110.3 0-200-89.7-200-200S137.7 56 248 56s200 89.7 200 200-89.7 200-200 200zm-80-216c17.7 0 32-14.3 32-32s-14.3-32-32-32-32 14.3-32 32 14.3 32 32 32zm160-64c-17.7 0-32 14.3-32 32s14.3 32 32 32 32-14.3 32-32-14.3-32-32-32zm-80 128c-40.2 0-78 17.7-103.8 48.6-8.5 10.2-7.1 25.3 3.1 33.8 10.2 8.4 25.3 7.1 33.8-3.1 16.6-19.9 41-31.4 66.9-31.4s50.3 11.4 66.9 31.4c8.1 9.7 23.1 11.9 33.8 3.1 10.2-8.5 11.5-23.6 3.1-33.8C326 321.7 288.2 304 248 304z"></path></svg>`
  };

  // --- Styles ---
  const style = document.createElement('style');
  style.textContent = `
    .custom-score-badge-card {
      position: absolute;
      top: 6px;
      left: 6px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 6px;
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      border-radius: 4px;
      background: rgba(11, 22, 34, 0.85);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.4);
      z-index: 5;
      pointer-events: none;
      user-select: none;
    }
    .custom-score-badge-inline {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 8px;
      padding: 2px 6px;
      font-size: 12px;
      font-weight: 700;
      line-height: 1;
      border-radius: 4px;
      background: rgba(11, 22, 34, 0.65);
      vertical-align: middle;
      white-space: nowrap;
      user-select: none;
    }
    .custom-score-header {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 10px;
      margin-right: 15px;
      font-size: 1.15rem;
      font-weight: 700;
      user-select: none;
    }
  `;
  document.head.appendChild(style);

  // In-memory cache
  const scoreCache = new Map();
  const pendingBatchIds = new Set();
  let isBatchFetching = false;
  let listFetchPromise = null;

  function getScoreTheme(score) {
    if (score >= 75) {
      return { color: 'rgb(var(--color-green, 123, 213, 85))', icon: svg.smile };
    } else if (score >= 60) {
      return { color: 'rgb(var(--color-orange, 247, 154, 99))', icon: svg.straight };
    } else {
      return { color: 'rgb(var(--color-red, 232, 93, 117))', icon: svg.frown };
    }
  }

  // --- Network Requester ---
  function requestGraphQL(query, variables) {
    return new Promise((resolve, reject) => {
      const fn = (typeof GM_xmlhttpRequest !== 'undefined') ? GM_xmlhttpRequest : GM.xmlHttpRequest;
      const dataStr = JSON.stringify({ query, variables });

      if (fn) {
        fn({
          url: 'https://graphql.anilist.co',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          data: dataStr,
          onload: res => {
            if (res.status === 200) {
              try { resolve(JSON.parse(res.responseText)); } catch (e) { reject(e); }
            } else {
              reject(new Error(`AniList returned HTTP ${res.status}`));
            }
          },
          onerror: err => reject(err),
          ontimeout: () => reject(new Error('Request timed out'))
        });
      } else {
        fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: dataStr
        }).then(r => r.json()).then(resolve).catch(reject);
      }
    });
  }

  // --- 1. User List Query ---
  async function loadUserListScores(userName, type) {
    const query = `
      query ($userName: String, $type: MediaType) {
        MediaListCollection(userName: $userName, type: $type) {
          lists {
            entries {
              mediaId
              media {
                averageScore
                meanScore
              }
            }
          }
        }
      }
    `;

    try {
      const json = await requestGraphQL(query, { userName, type });
      if (json.data?.MediaListCollection) {
        json.data.MediaListCollection.lists.forEach(list => {
          list.entries.forEach(entry => {
            const score = entry.media.averageScore || entry.media.meanScore;
            if (score) scoreCache.set(entry.mediaId, score);
          });
        });
      }
    } catch (e) {
      console.warn('[AniList Scores] List score request failed:', e.message);
    }
  }

  // --- 2. Search / Recommendation Batch Queue ---
  function queueBatchFetch(id) {
    pendingBatchIds.add(id);
    if (!isBatchFetching) {
      isBatchFetching = true;
      setTimeout(processBatchQueue, 400);
    }
  }

  async function processBatchQueue() {
    if (pendingBatchIds.size === 0) {
      isBatchFetching = false;
      return;
    }

    const idsToFetch = Array.from(pendingBatchIds).slice(0, 45);
    idsToFetch.forEach(id => pendingBatchIds.delete(id));

    const query = `
      query ($ids: [Int]) {
        Page(page: 1, perPage: 50) {
          media(id_in: $ids) {
            id
            averageScore
            meanScore
          }
        }
      }
    `;

    try {
      const json = await requestGraphQL(query, { ids: idsToFetch });
      const mediaList = json.data?.Page?.media || [];
      mediaList.forEach(m => {
        const score = m.averageScore || m.meanScore;
        if (score) scoreCache.set(m.id, score);
      });

      applyBadges(false);
    } catch (e) {
      console.warn('[AniList Scores] Batch search fetch failed:', e.message);
    } finally {
      setTimeout(() => {
        if (pendingBatchIds.size > 0) {
          processBatchQueue();
        } else {
          isBatchFetching = false;
        }
      }, 800);
    }
  }

  // --- 3. DOM Card Application ---
  function applyBadges(isListPage) {
    // Select list entries, search cards, recommendation cards, and relation cards
    const cards = document.querySelectorAll(
      '.entry-card, .list-entry, .media-card, .recommendation-card, .media-preview-card'
    );

    cards.forEach(card => {
      if (card.dataset.anilistScoreDone) return;

      const link = card.querySelector('a[href*="/anime/"], a[href*="/manga/"]');
      if (!link) return;

      const idMatch = link.href.match(/\/(anime|manga)\/(\d+)/i);
      if (!idMatch) return;

      const id = parseInt(idMatch[2], 10);

      if (!scoreCache.has(id)) {
        if (!isListPage) {
          queueBatchFetch(id);
        } else {
          card.dataset.anilistScoreDone = "true";
        }
        return;
      }

      card.dataset.anilistScoreDone = "true";
      const score = scoreCache.get(id);
      if (!score) return;

      const theme = getScoreTheme(score);
      const isInlineTableRow = card.classList.contains('row') && card.offsetWidth > 180;

      if (!isInlineTableRow) {
        // Overlay Badge on Cover (Top-Left)
        const coverEl = card.querySelector('.cover, .image') || card;
        if (getComputedStyle(coverEl).position === 'static') {
          coverEl.style.position = 'relative';
        }

        const badge = document.createElement('div');
        badge.className = 'custom-score-badge-card';
        badge.style.color = theme.color;
        badge.title = `AniList Score: ${score}%`;
        badge.innerHTML = `${theme.icon} <span>${score}%</span>`;

        coverEl.appendChild(badge);
      } else {
        // Table/Row View
        const titleEl = card.querySelector('.title');
        if (titleEl) {
          const badge = document.createElement('span');
          badge.className = 'custom-score-badge-inline';
          badge.style.color = theme.color;
          badge.title = `AniList Score: ${score}%`;
          badge.innerHTML = `${theme.icon} <span>${score}%</span>`;

          titleEl.appendChild(badge);
        }
      }
    });
  }

  // --- 4. Detail Page Header ---
  async function processDetailPage(type, id) {
    const query = `
      query ($id: Int, $type: MediaType) {
        Media (id: $id, type: $type) {
          averageScore
          meanScore
        }
      }
    `;

    try {
      const json = await requestGraphQL(query, { id: parseInt(id, 10), type: type.toUpperCase() });
      const media = json.data?.Media;
      if (!media) return;

      const score = media.averageScore || media.meanScore;
      if (!score) return;

      const headerContent = document.querySelector('.page-content .header .content');
      if (headerContent && !headerContent.querySelector('.custom-score-header')) {
        const theme = getScoreTheme(score);
        const titleEl = headerContent.querySelector('h1') || headerContent.firstElementChild;

        const scoreDiv = document.createElement('div');
        scoreDiv.className = 'custom-score-header';
        scoreDiv.style.color = theme.color;
        scoreDiv.title = `AniList Average Score: ${score}%`;
        scoreDiv.innerHTML = `
          ${theme.icon}
          <span style="font-weight: 800;">${score}%</span>
          <span style="font-size: 0.85em; opacity: 0.7; font-weight: 500; color: rgb(var(--color-text));">AniList</span>
        `;

        titleEl.insertAdjacentElement('afterend', scoreDiv);
      }
    } catch (e) {
      console.warn('[AniList Scores] Header score fetch failed:', e.message);
    }
  }

  // --- Router ---
  let lastListUser = '';
  async function routePage() {
    const path = window.location.pathname;

    // Route 1: List page
    const listMatch = path.match(/\/user\/([^\/]+)\/(animelist|mangalist)/i);
    if (listMatch) {
      const userKey = `${listMatch[1].toLowerCase()}_${listMatch[2].toLowerCase()}`;
      if (lastListUser !== userKey) {
        lastListUser = userKey;
        listFetchPromise = loadUserListScores(listMatch[1], listMatch[2].startsWith('anime') ? 'ANIME' : 'MANGA');
      }
      if (listFetchPromise) await listFetchPromise;
      applyBadges(true);
      return;
    }

    // Route 2: Detail page (Header + Relations & Recommendations)
    const detailMatch = path.match(/^\/(anime|manga)\/(\d+)/i);
    if (detailMatch) {
      processDetailPage(detailMatch[1], detailMatch[2]);
      // Continue to applyBadges() below so relations & recommendation cards get badged!
    }

    // Route 3: Search, Browse, Trending, Detail Page Sub-Cards
    applyBadges(false);
  }

  // Debounced Mutation Observer
  let debounceTimer = null;
  const observer = new MutationObserver((mutations) => {
    const isOurBadge = mutations.some(m =>
      Array.from(m.addedNodes).some(n => n.classList?.contains('custom-score-badge-card') || n.classList?.contains('custom-score-badge-inline'))
    );
    if (isOurBadge) return;

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(routePage, 150);
  });

  observer.observe(document.body, { childList: true, subtree: true });

  routePage();
})();
