'use strict';

import { createPopup, clearPopups } from './popups.js';

const themes = {
    /** @export */ default: '➡️💻 Follow system',
    /** @export */ dark: '🌑 Default dark',
    /** @export */ light: '☀️ Default light',
    /** @export */ 'solarized-dark': '🟦 Solarized dark',
    /** @export */ 'solarized-light': '🍨 Solarized light'
};

const currentTheme = () => {
    const saved = window.localStorage.getItem('theme');
    if (!saved) return 'default';
    return saved;
};

let timer;
const switchToTheme = (theme) => {
    for (const c of Array.from(document.documentElement.classList)) {
        if (c.startsWith('theme-')) document.documentElement.classList.remove(c);
    }

    clearTimeout(timer);
    document.documentElement.classList.add('transition-theme');
    timer = setTimeout(() => {
        document.documentElement.classList.remove('transition-theme');
    }, 200);

    if (theme === 'default') window.localStorage.removeItem('theme');
    else window.localStorage.setItem('theme', theme);

    window.dispatchEvent(new CustomEvent('themeChange'));
};

export function initThemes(onThemeApplied) {
    window.addEventListener('themeChange', () => {
        requestAnimationFrame(() => onThemeApplied?.());
    });

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (currentTheme() === 'default') {
            switchToTheme('default');
        }
    });

    const themeSwitchButton = document.getElementById('themeSwitch');
    if (!themeSwitchButton) return;

    themeSwitchButton.addEventListener('click', () => {
        const inner = document.createElement('div');
        const title = document.createElement('h3');

        inner.classList.add('themePopupInner');
        title.textContent = 'Theme';
        inner.appendChild(title);

        for (const theme in themes) {
            const btn = document.createElement('button');
            btn.classList.add('standardButton');
            btn.textContent = themes[theme];
            btn.dataset['theme'] = theme;
            inner.appendChild(btn);
        }

        const curr = inner.querySelector(`[data-theme="${currentTheme()}"]`);
        if (curr) {
            curr.classList.add('active');
            curr.textContent += ' - current';
        }

        inner.addEventListener('click', (e) => {
            const theme = e.target.closest('[data-theme]')?.dataset?.['theme'];
            if (theme) {
                switchToTheme(theme);
                clearPopups();
            }
        });

        createPopup(inner, {
            buttons: 'Exit',
            classes: ['themePopup'],
            beforeRender: (e) => {
                e.classList.remove('blur');
                const { bottom, right } = themeSwitchButton.getBoundingClientRect();
                e.firstElementChild.style.setProperty('--yOffset', `${window.innerHeight - bottom}px`);
                e.firstElementChild.style.setProperty('--xOffset', `${window.innerWidth - right}px`);
            }
        });
    });
}
