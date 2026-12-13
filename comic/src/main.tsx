import {browserLocaleBase} from '../../shared/i18n/routes.mjs';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import App from './App';
import './style.css';
createRoot(document.getElementById('root')!).render(<React.StrictMode><BrowserRouter basename={browserLocaleBase() || "/"}><App/></BrowserRouter></React.StrictMode>);
