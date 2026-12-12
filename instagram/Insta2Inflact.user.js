// ==UserScript==
// @name         Insta2Inflact
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Adds a native-looking button next to Instagram profile actions to analyze the profile on Inflact
// @author       You
// @match        https://www.instagram.com/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // List of common Instagram paths that are NOT user profiles
    const excludedPaths = [
        'p', 'reels', 'explore', 'direct', 'stories', 'tv', 'reel',
        'about', 'legal', 'settings', 'developer', 'directory',
        'accounts', 'language', 'your_activity'
    ];

    // Extract the username from the current URL
    function getUsername() {
        const path = window.location.pathname;
        const parts = path.split('/').filter(Boolean);

        if (parts.length > 0 && !excludedPaths.includes(parts[0])) {
            return parts[0];
        }
        return null;
    }

    // Function to inject the custom button
    function injectButton() {
        const username = getUsername();
        if (!username) return; // Stop if not on a profile page

        if (document.getElementById('inflact-analyzer-btn')) return; // Stop if button already exists

        // 1. Locate the "Similar accounts" icon, or "Options" gear icon (if on your own profile)
        let targetNode = document.querySelector('header section svg[aria-label="Similar accounts"]') ||
                         document.querySelector('header section svg[aria-label="Options"]');

        let clickableElement = null;

        if (targetNode) {
            // Find the clickable wrapper of the SVG
            clickableElement = targetNode.closest('[role="button"], button');
        } else {
            // Fallback: If neither exist, find the Follow/Message button
            clickableElement = document.querySelector('header section [role="button"], header section button');
        }

        if (!clickableElement) return;

        // 2. Identify the wrappers
        const templateNode = clickableElement.parentElement; // The div immediately wrapping the button
        const insertContainer = templateNode.parentElement;  // The flex row containing all buttons

        if (!templateNode || !insertContainer) return;

        // 3. Clone the node so it perfectly matches Instagram's native styling/classes
        const clonedWrapper = templateNode.cloneNode(true);
        const newClickable = clonedWrapper.querySelector('[role="button"], button');

        if (!newClickable) return;

        // Add a unique ID so we don't inject multiple times
        newClickable.id = 'inflact-analyzer-btn';

        // 4. Swap out the inside with an Analytics Bar Chart icon (matches Instagram's SVG styling)
        newClickable.innerHTML = `
            <div class="x6s0dn4 x78zum5 xdt5ytf xl56j7k">
                <svg aria-label="Analyze on Inflact" class="x1lliihq x1n2onr6 x5n08af" fill="currentColor" height="16" role="img" viewBox="0 0 24 24" width="16">
                    <title>Analyze on Inflact</title>
                    <path d="M4 18h2v-6H4v6zm6 0h2v-10h-2v10zm6 0h2V6h-2v12zM2 20h20v2H2v-2z" fill="currentColor"></path>
                </svg>
            </div>
        `;

        // Reset inline opacity incase it was cloned while fading out
        newClickable.style.opacity = '1';

        // 5. Add our custom click action
        newClickable.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            window.open(`https://inflact.com/tools/profile-analyzer/?profile=${username}`, '_blank');
        });

        // Add a simple hover effect (re-creating the native feel since cloning strips React's hover events)
        newClickable.addEventListener('mouseenter', () => newClickable.style.opacity = '0.6');
        newClickable.addEventListener('mouseleave', () => newClickable.style.opacity = '1');

        // 6. Append our new button next to the others
        insertContainer.appendChild(clonedWrapper);
    }

    // Instagram is a Single Page Application (SPA), so the page doesn't fully reload when clicking around.
    // We check every 500ms to see if the button is missing and needs to be re-added.
    setInterval(() => {
        // If we are on a profile page AND our button isn't in the DOM, inject it.
        if (getUsername() && !document.getElementById('inflact-analyzer-btn')) {
            injectButton();
        }
    }, 500);

})();
