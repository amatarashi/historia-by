import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/manrope';
import './style.css';
import './journal.css';
import App from './App';

const cache = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:45_000,networkMode:'always'}}});
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={cache}><App /></QueryClientProvider></React.StrictMode>);
