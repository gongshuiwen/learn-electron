import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './app/App'
import { ErrorBoundary } from './app/ErrorBoundary'
import './styles/index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The desktop backend remains reachable without an Internet connection.
      networkMode: 'always',
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    mutations: { networkMode: 'always', retry: false, gcTime: 0 },
  },
})

const container = document.getElementById('root')

if (!container) {
  throw new Error('Root element was not found')
}

const root = createRoot(container)

function mountProductionApp() {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  )
}

if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
  void import('@/features/dev').then(
    ({ DevHost }) => {
      root.render(
        <StrictMode>
          <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
              <DevHost queryClient={queryClient}>
                {({
                  dataEpoch,
                  readOnlyProjects,
                  suppressAutoOpenWorkbenchIds,
                  renderDevLeading,
                }) => (
                  <App
                    key={dataEpoch}
                    readOnlyProjects={readOnlyProjects}
                    suppressAutoOpenWorkbenchIds={suppressAutoOpenWorkbenchIds}
                    renderDevLeading={renderDevLeading}
                  />
                )}
              </DevHost>
            </QueryClientProvider>
          </ErrorBoundary>
        </StrictMode>,
      )
    },
    () => mountProductionApp(),
  )
} else {
  mountProductionApp()
}
