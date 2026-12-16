import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { Shell } from './components/Shell';
import EnquiryDetail from './pages/EnquiryDetail';
import Evals from './pages/Evals';
import MailServer from './pages/MailServer';
import { AllEmails, EnquiryList, Outbox, ReviewQueue, SettingsPage } from './pages/Lists';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/mail" element={<MailServer />} />
        <Route element={<Shell />}>
          <Route index element={<Navigate to="/leads/enquiries/e1" replace />} />
          <Route path="/leads/enquiries" element={<EnquiryList title="Enquiries" />} />
          <Route path="/leads/enquiries/:id" element={<EnquiryDetail />} />
          <Route path="/leads/review" element={<ReviewQueue />} />
          <Route path="/leads/outbox" element={<Outbox />} />
          <Route path="/leads/rejected" element={<EnquiryList title="Rejected" filter="rejected" />} />
          <Route path="/leads/archive" element={<EnquiryList title="Archive" filter="archived" />} />
          <Route path="/leads/all-emails" element={<AllEmails />} />
          <Route path="/leads/settings" element={<SettingsPage />} />
          <Route path="/evals" element={<Evals />} />
          <Route path="*" element={<Navigate to="/leads/enquiries" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
