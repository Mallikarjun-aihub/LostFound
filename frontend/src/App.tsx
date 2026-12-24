import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import Home from './pages/Home'
import Login from './pages/Login'
import Register from './pages/Register'
import Search from './pages/Search'

const ClaimDetail = lazy(() => import('./pages/ClaimDetail'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const HowItWorks = lazy(() => import('./pages/Info').then((m) => ({ default: m.HowItWorks })))
const Safety = lazy(() => import('./pages/Info').then((m) => ({ default: m.Safety })))
const About = lazy(() => import('./pages/Info').then((m) => ({ default: m.About })))
const Faq = lazy(() => import('./pages/Info').then((m) => ({ default: m.Faq })))
const Contact = lazy(() => import('./pages/Info').then((m) => ({ default: m.Contact })))
const Terms = lazy(() => import('./pages/Info').then((m) => ({ default: m.Terms })))
const Privacy = lazy(() => import('./pages/Info').then((m) => ({ default: m.Privacy })))
const ItemDetail = lazy(() => import('./pages/ItemDetail'))
const ItemForm = lazy(() => import('./pages/ItemForm'))
const MyReports = lazy(() => import('./pages/MyLists').then((m) => ({ default: m.MyReports })))
const MyClaims = lazy(() => import('./pages/MyLists').then((m) => ({ default: m.MyClaims })))
const Messages = lazy(() => import('./pages/MyLists').then((m) => ({ default: m.Messages })))
const NotFound = lazy(() => import('./pages/NotFound'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Organizations = lazy(() => import('./pages/Organizations'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const Saved = lazy(() => import('./pages/Saved'))
const Settings = lazy(() => import('./pages/Settings'))
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'))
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
