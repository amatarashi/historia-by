import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/manrope';
import './style.css';
import './journal.css';
import App from './App';

class AppErrorBoundary extends React.Component<{children: React.ReactNode}, {failed: boolean}> {
  state = {failed: false};

  static getDerivedStateFromError() {
    return {failed: true};
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="content quiz-shell">
      <h1 className="page-title">Не удалось открыть экран</h1>
      <p className="notice" role="alert">Обновите приложение, чтобы продолжить.</p>
      <button type="button" className="btn accent" onClick={()=>window.location.reload()}>Обновить приложение</button>
    </main>;
  }
}

const cache = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:45_000,networkMode:'always'}}});
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={cache}>
  <AppErrorBoundary><App /></AppErrorBoundary>
</QueryClientProvider></React.StrictMode>);
