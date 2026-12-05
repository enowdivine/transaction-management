import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { createQueryClient } from './queries/queryClient';

const rootElement = document.getElementById('root');
// Fail loudly: a missing root means index.html and this entry disagree, and a
// blank page with no explanation is the worst possible way to find that out.
if (!rootElement) throw new Error('Root element #root was not found in index.html');

const queryClient = createQueryClient();

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
