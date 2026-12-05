import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSandboxHost } from './api/sandbox';
import './styles/index.css';

// The mock has no backend to take commands from.
if (import.meta.env.MODE !== 'mock') startSandboxHost();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
