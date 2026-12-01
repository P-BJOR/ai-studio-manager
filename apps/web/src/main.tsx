import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { startSounds } from './audio/index.ts';
import { startShowcaseSync } from './data/showcase.ts';
import { connect } from './data/store.ts';
import './styles.css';

connect();
startSounds();
startShowcaseSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
