import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/entity.css';
import './styles/shell.css';
import { App } from './App.tsx';
import { installScaleControls } from './lib/scale.ts';
import { ErrorBoundary } from './ui/Feedback.tsx';

installScaleControls();

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><ErrorBoundary label="Plotbadger"><App /></ErrorBoundary></StrictMode>);
