import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { catalog } from '../../../packages/policies/catalog.ts';
import { upgradeBundledCatalog } from './storage.ts';
import './style.css';

function render() { createRoot(document.getElementById('root')!).render(<App/>); }
void upgradeBundledCatalog(catalog.bundle_version).then(render, render);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
