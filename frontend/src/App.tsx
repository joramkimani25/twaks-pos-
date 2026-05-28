import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import LoginPage       from './pages/LoginPage';
import BranchPickerPage from './pages/BranchPickerPage';
import Layout          from './components/Layout';
import BackOfficeLayout from './components/BackOfficeLayout';
import POSPage         from './pages/pos/POSPage';
import InventoryPage   from './pages/inventory/InventoryPage';
import TransferLogsPage from './pages/inventory/TransferLogsPage';
import BranchUsersPage from './pages/branch/BranchUsersPage';
import PurchasesPage   from './pages/purchases/PurchasesPage';
import ReportsPage     from './pages/reports/ReportsPage';
import AdminPage       from './pages/admin/AdminPage';
import SalesHistoryPage from './pages/sales/SalesHistoryPage';
import SalesReportPage from './pages/sales/SalesReportPage';
import CreditsPage from './pages/credits/CreditsPage';
import ExpensesPage from './pages/expenses/ExpensesPage';
import BackOfficeDashboard from './pages/backoffice/BackOfficeDashboard';
import BackOfficeReports from './pages/backoffice/BackOfficeReports';
import BackOfficeInventory from './pages/backoffice/BackOfficeInventory';
import BackOfficeMegapay from './pages/backoffice/BackOfficeMegapay';
import BackOfficeLogs from './pages/backoffice/BackOfficeLogs';
import BackOfficeReceiptSettings from './pages/backoffice/BackOfficeReceiptSettings';
import { isHardwoodSite } from './config/site';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { token, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!token)  return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (user?.role !== 'admin') return <Navigate to="/branch" replace />;
  return <>{children}</>;
}

function RequireBranch({ children }: { children: React.ReactNode }) {
  const { branch, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!branch) return <Navigate to="/branch" replace />;
  return <>{children}</>;
}

function FullScreenLoader() {
  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-brand-dark">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
        <span className="text-gray-400 text-sm">Loading…</span>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login"  element={<LoginPage />} />
      <Route path="/branch" element={<RequireAuth><BranchPickerPage /></RequireAuth>} />
      {!isHardwoodSite && (
        <>
          <Route path="/admin" element={<RequireAuth><Navigate to="/back-office/users" replace /></RequireAuth>} />
          <Route path="/back-office" element={<RequireAuth><RequireAdmin><BackOfficeLayout /></RequireAdmin></RequireAuth>}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<BackOfficeDashboard />} />
            <Route path="reports" element={<BackOfficeReports />} />
            <Route path="inventory" element={<BackOfficeInventory />} />
            <Route path="users" element={<AdminPage />} />
            <Route path="logs" element={<BackOfficeLogs />} />
            <Route path="megapay" element={<BackOfficeMegapay />} />
            <Route path="receipt-settings" element={<BackOfficeReceiptSettings />} />
          </Route>
        </>
      )}

      <Route element={<RequireAuth><RequireBranch><Layout /></RequireBranch></RequireAuth>}>
        <Route index              element={<Navigate to="/pos"       replace />} />
        <Route path="/pos"        element={<POSPage />} />
        <Route path="/sales"      element={<SalesHistoryPage />} />
        <Route path="/sales-report" element={<SalesReportPage />} />
        <Route path="/credits"    element={<CreditsPage />} />
        <Route path="/expenses"   element={<ExpensesPage />} />
        <Route path="/inventory"  element={<InventoryPage />} />
        <Route path="/transfer-logs" element={<TransferLogsPage />} />
        <Route path="/branch-users"  element={<BranchUsersPage />} />
        <Route path="/purchases"  element={<PurchasesPage />} />
        <Route path="/reports"    element={<ReportsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
