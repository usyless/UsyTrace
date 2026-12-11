'use strict';

import { state } from './state.js';

const popupMap = new Map();

export async function createPopup(content, { listeners = [], buttons, classes = [], onclose, beforeRender, overlay } = {}) {
    if (!overlay) clearPopups();
    state.disableKeyBinds();
    return new Promise((resolve) => {
        const centerDiv = document.createElement('div');
        const mainDiv = document.createElement('div');
        const innerDiv = document.createElement('div');

        centerDiv.setAttribute('usy-overlay', '');
        centerDiv.classList.add('fullscreen', 'blur');
        mainDiv.classList.add('popupOuter', ...classes);
        innerDiv.classList.add('popupInner', ...classes);

        const innerContent = [];
        if (typeof content === 'string') {
            const textDiv = document.createElement('div');
            textDiv.classList.add('popupText');
            textDiv.textContent = content;
            innerContent.push(textDiv);
        } else if (Array.isArray(content)) {
            innerContent.push(...content);
        } else {
            innerContent.push(content);
        }

        mainDiv.appendChild(innerDiv);

        let buttonsDiv;
        if (typeof buttons === 'string' || buttons == null) {
            buttonsDiv = document.createElement('div');
            buttonsDiv.classList.add('popupButtons');
            const okButton = document.createElement('button');
            okButton.classList.add('standardButton');
            okButton.textContent = buttons ?? 'Ok';
            buttonsDiv.appendChild(okButton);

            okButton.addEventListener('click', () => {
                const value = content.serialise?.();
                if (overlay) clearPopups(null, centerDiv);
                else clearPopups();
                resolve(value ?? true);
            });
        } else {
            buttonsDiv = buttons;
        }

        innerDiv.append(...innerContent, buttonsDiv);

        centerDiv.addEventListener('click', (e) => {
            if (e.target === e.currentTarget) {
                if (overlay) clearPopups(null, centerDiv);
                else clearPopups();
                resolve(false);
            }
        });

        centerDiv.appendChild(mainDiv);

        const popupListeners = [
            ...listeners,
            {
                target: window,
                type: 'keydown',
                listener: (e) => {
                    if (e.key.toLowerCase() === 'escape') centerDiv.click();
                }
            }
        ];

        for (const listener of popupListeners) {
            listener.target.addEventListener(listener.type, listener.listener);
        }

        popupMap.set(centerDiv, { listeners: popupListeners, onclose });
        beforeRender?.(centerDiv);
        document.body.appendChild(centerDiv);
    });
}

function removePopupInstance(centerDiv) {
    const data = popupMap.get(centerDiv);
    if (data) {
        if (data.listeners) {
            for (const listener of data.listeners) {
                listener.target?.removeEventListener?.(listener.type, listener.listener);
            }
        }
        try {
            data.onclose?.();
        } catch (err) {
            console.error('Error in popup onclose:', err);
        }
        popupMap.delete(centerDiv);
    }
    centerDiv.remove();
}

export function clearPopups(_ = null, specific = null) {
    if (specific) {
        removePopupInstance(specific);
    } else {
        const allPopups = Array.from(document.querySelectorAll('[usy-overlay]'));
        for (const popup of allPopups) {
            removePopupInstance(popup);
        }
        for (const [elem] of popupMap) {
            removePopupInstance(elem);
        }
        popupMap.clear();
    }

    if (document.querySelectorAll('[usy-overlay]').length === 0) {
        state.enableKeyBinds();
    }
}
