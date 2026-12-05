import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { CreateTransactionPage } from './pages/CreateTransactionPage';
import { DashboardPage } from './pages/DashboardPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { TransactionDetailPage } from './pages/TransactionDetailPage';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        {/* /new before /:id so the literal segment is not read as an id. */}
        <Route path="/transactions/new" element={<CreateTransactionPage />} />
        <Route path="/transactions/:id" element={<TransactionDetailPage />} />
        <Route path="/transactions" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
