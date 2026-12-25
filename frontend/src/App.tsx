import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import ClaimDetail from './pages/ClaimDetail'
import ForgotPassword from './pages/ForgotPassword'
import Home from './pages/Home'
import { About, Contact, Faq, HowItWorks, Privacy, Safety, Terms } from './pages/Info'
import ItemDetail from './pages/ItemDetail'
import ItemForm from './pages/ItemForm'
import Login from './pages/Login'
import { Messages, MyClaims, MyReports } from './pages/MyLists'
import NotFound from './pages/NotFound'
import Notifications from './pages/Notifications'
import Organizations from './pages/Organizations'
import Register from './pages/Register'
import ResetPassword from './pages/ResetPassword'
import Saved from './pages/Saved'
import Search from './pages/Search'
import Settings from './pages/Settings'
import VerifyEmail from './pages/VerifyEmail'

const AdminLayout = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminLayout })))
const AdminOverview = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminOverview })))
const AdminReports = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminReports })))
const AdminItems = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminItems })))
const AdminClaims = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminClaims })))
const AdminAppeals = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminAppeals })))
const AdminUsers = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminUsers })))
const AdminAudit = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminAudit })))
const AdminSettings = lazy(() => import('./pages/admin/AdminPages').then((m) => ({ default: m.AdminSettings })))

export default function App() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-slate-500">Loading…</div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/items/:id" element={<ItemDetail />} />
          <Route path="/register" element={<Register />} />
          <Route path="/login" element={<Login />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/how-it-works" element={<HowItWorks />} />
          <Route path="/safety" element={<Safety />} />
          <Route path="/about" element={<About />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route element={<RequireAuth />}>
            <Route path="/report/lost" element={<ItemForm type="LOST" />} />
            <Route path="/report/found" element={<ItemForm type="FOUND" />} />
            <Route path="/items/:id/edit" element={<ItemForm />} />
            <Route path="/my/reports" element={<MyReports />} />
            <Route path="/my/claims" element={<MyClaims />} />
            <Route path="/claims/:id" element={<ClaimDetail />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/saved" element={<Saved />} />
            <Route path="/organizations" element={<Organizations />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminOverview />} />
              <Route path="reports" element={<AdminReports />} />
              <Route path="items" element={<AdminItems />} />
              <Route path="claims" element={<AdminClaims />} />
              <Route path="appeals" element={<AdminAppeals />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="audit" element={<AdminAudit />} />
              <Route path="settings" element={<AdminSettings />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
