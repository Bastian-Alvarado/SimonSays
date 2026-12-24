/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
*/
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { watchBars } from './windowBars';

// Tailwind, the self-hosted fonts and the app's base styles. This used to be
// three <script>/<link> tags pointing at third-party CDNs in index.html; it is
// now compiled into the bundle so the UI and the OBS overlay render with no
// network access beyond this server.
import './styles.css';
// Simon Systems reskin: dashboard and docks only, never a stream overlay. See ss-ui.css.
import './ss-ui.css';
import './ss-concept.css';
// The dock's second style, Simon Systems Minimal: only where data-dock-style="minimal". See ss-minimal.css.
import './ss-minimal.css';
// After both of the dock's styles: more room for a finger, on touch screens only.
import './dock-touch.css';
const uiMode = new URLSearchParams(window.location.search).get('mode');
if (!uiMode || uiMode === 'dashboard' || uiMode === 'dock' || uiMode === 'dock-actions') {
  document.documentElement.classList.add('ss-ui');
  watchBars();
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
