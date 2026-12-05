import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AppProvider } from './context/AppContext.jsx';
import { VendorReplyPage } from './pages/VendorReplyPage.jsx';
import './index.css';

// The vendor reply page is public: no sidebar, no login, no mock-mode switch, no app context.
const isVendorPage = window.location.pathname.replace(/\/+$/, '') === '/vendor-reply';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {isVendorPage ? (
      <VendorReplyPage />
    ) : (
      <BrowserRouter future={{ v7_relativeSplatPath: true }}>
        <AppProvider>
          <App />
        </AppProvider>
      </BrowserRouter>
    )}
  </React.StrictMode>
);
