import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/inter';
import './ui/gume.css';

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('Falta o elemento #raiz em index.html');

createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
