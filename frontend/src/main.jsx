import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './styles/base.css';
import './styles/pages.css';
import './styles/kds.css';
import { theme } from './lib/theme';
import { ApprovalProvider, AuthProvider, LiveProvider, SettingsProvider } from './components/Providers';
import App from './App';

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e.response?.status >= 400 && e.response.status < 500) } },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <MantineProvider theme={theme} forceColorScheme="light">
        <Notifications position="bottom-left" limit={3} zIndex={500} />
        <BrowserRouter>
          <AuthProvider>
            <SettingsProvider>
              <LiveProvider>
                <ApprovalProvider>
                  <App />
                </ApprovalProvider>
              </LiveProvider>
            </SettingsProvider>
          </AuthProvider>
        </BrowserRouter>
      </MantineProvider>
    </QueryClientProvider>
  </StrictMode>,
);
