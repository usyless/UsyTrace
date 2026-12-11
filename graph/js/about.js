'use strict';

import { createPopup } from './popups.js';

export function initAbout() {
    const aboutBtn = document.getElementById('about');
    if (!aboutBtn) return;

    aboutBtn.addEventListener('click', () => {
        const wrapper = document.createElement('div');
        wrapper.classList.add('popupInner', 'about');

        const logoWrapper = document.createElement('div');
        let logoWrapperRect = null;
        const logo = document.createElement('div');
        logo.classList.add('logo');
        logoWrapper.appendChild(logo);
        logoWrapper.classList.add('logoWrapper');

        const wall1 = document.createElement('div');
        const wall2 = document.createElement('div');
        const wall3 = document.createElement('div');
        wall1.classList.add('wall');
        wall2.classList.add('wall');
        wall3.classList.add('wall');

        const lineWrapper = document.createElement('div');
        for (let i = 0; i < 16; ++i) {
            const line = document.createElement('div');
            line.style.setProperty('--i', i.toString());
            lineWrapper.appendChild(line);
        }
        lineWrapper.classList.add('line');

        logo.append(wall1, wall2, wall3, lineWrapper);

        let timer, transitioned;
        logoWrapper.addEventListener('pointermove', (e) => {
            if (e.target === e.currentTarget) {
                clearTimeout(timer);
                logoWrapperRect = logoWrapperRect ?? logoWrapper.getBoundingClientRect();
                logo.style.setProperty('--dy', `${((e.clientX - logoWrapperRect.left) - (logoWrapperRect.width / 2)) / 5}deg`);
                logo.style.setProperty('--dx', `${((logoWrapperRect.height / 2) - (e.clientY - logoWrapperRect.top)) / 5}deg`);
                if (transitioned == null) {
                    logo.classList.add('quick');
                    transitioned = setTimeout(() => {
                        logo.classList.add('no-transition');
                        logo.classList.remove('quick');
                    }, 200);
                }
            }
        });
        logoWrapper.addEventListener('pointerleave', () => {
            clearTimeout(transitioned);
            transitioned = null;
            timer = setTimeout(() => {
                logo.classList.remove('quick');
                logo.classList.remove('no-transition');
                logo.style.removeProperty('--dx');
                logo.style.removeProperty('--dy');
            }, 100);
        });

        const innerWrapper = document.createElement('div');
        innerWrapper.classList.add('popupInner');

        const title = document.createElement('h2');
        title.textContent = 'UsyGraph';
        const subtitle = document.createElement('h3');
        subtitle.textContent = 'Online Frequency Response Grapher';

        const desc = document.createElement('div');
        desc.textContent = 'All processing is performed locally in your browser.';

        const tips = document.createElement('h6');
        tips.append('Companion tool to ');
        const traceLink = document.createElement('a');
        traceLink.href = 'https://usyless.uk/trace/';
        traceLink.target = '_blank';
        traceLink.rel = 'noopener';
        traceLink.textContent = 'UsyTrace';
        tips.append(traceLink, '. Supports FR curves, targets, preference bounds, L+R auto-grouping, compensation, tilt, and smoothing.');

        innerWrapper.append(title, subtitle, desc, tips);
        wrapper.append(logoWrapper, innerWrapper);

        createPopup(wrapper, {
            listeners: [
                {
                    target: window,
                    type: 'resize',
                    listener: () => {
                        logoWrapperRect = logoWrapper.getBoundingClientRect();
                    }
                }
            ]
        });
    });
}
