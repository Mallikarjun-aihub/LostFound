// ALL calls to the backend go through this file.

const API = '/api'

export type User = {
  id: string
  display_name: string
  email: string
  email_verified: boolean
  role: string
  preferred_language: string
  preferred_timezone: string
  avatar_storage_key: string | null
  notification_preferences: Record<string, boolean>
  oauth_provider: string | null
  created_at: string
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  account_unavailable: 'This account is not available. Please contact support.',
  too_many_requests: 'Too many attempts. Please wait a few minutes and try again.',
  invalid_or_expired_token: 'This link is invalid or has expired.',
  wrong_password: 'That password is not correct.',
  not_authenticated: 'Please sign in to continue.',
  email_not_verified: 'Please verify your email first.',
  csrf_check_failed: 'Security check failed. Please refresh the page and try again.',
  category_not_allowed: 'This kind of item cannot be listed here. Please contact the local authorities or police.',
  category_invalid: 'Please choose a valid category.',
  question_required: 'Add at least one private verification question.',
  questions_only_for_found: 'Verification questions are only for found reports.',
  report_locked: 'This report cannot be changed right now.',
  has_active_claims: 'This report has active claims. Reject or wait for them first.',
  invalid_status_change: 'That action is not possible for this report right now.',
  reopen_window_passed: 'The time limit for reopening this report has passed.',
  images_not_allowed_for_category: 'Photos are not allowed for identity documents, cards or cash.',
  too_many_images: 'You reached the photo limit for this report.',
  image_too_large: 'That photo is too large (max 5 MB).',
  image_type_not_allowed: 'Only JPEG, PNG or WebP photos are allowed.',
  image_invalid: 'That file is not a valid image.',
  remove_photos_first: 'Remove the photos before choosing this category.',
  questions_locked: 'Questions cannot be changed while a claim is open.',
  claims_not_open: 'This report is not accepting claims.',
  own_item: 'You cannot do this on your own report.',
  claim_exists: 'You already have an active claim on this report.',
  answers_mismatch: 'Please answer every question.',
  invalid_claim_state: 'That is not possible for this claim right now.',
  already_approved: 'Another claim was already approved.',
  note_required: 'Please write a short reason.',
  conversation_closed: 'This conversation is closed.',
  responses_not_open: 'This report is not accepting responses.',
  found_item_invalid: 'Choose one of your own open found reports.',
  already_reported: 'You already reported this.',
  appeal_exists: 'You already sent an appeal.',
  already_reviewed: 'Someone already handled this.',
  forbidden: 'You are not allowed to do that.',
  not_found: 'We could not find that.',
  user_blocked: 'Messaging is unavailable because one user has blocked the other.',
  otp_invalid: 'That one-time passcode is incorrect.',
  otp_expired: 'That one-time passcode has expired. Generate a new one.',
  slug_taken: 'That organization URL slug is already in use.',
  user_not_found: 'No account was found with that email address.',
  google_oauth_not_configured: 'Google sign-in is not configured on this server.',
}

function buildError(status: number, body: unknown): ApiError {
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail === 'string') {
    return new ApiError(status, detail, MESSAGES[detail] ?? 'Something went wrong. Please try again.')
  }
  if (Array.isArray(detail) && detail.length > 0) {
    // Validation errors (422): show the first problem in plain words.
    const msg = String((detail[0] as { msg?: string }).msg ?? 'Please check your input.')
    return new ApiError(status, 'validation_error', msg.replace(/^Value error, /, ''))
  }
  return new ApiError(status, 'unknown', 'Something went wrong. Please try again.')
}

// If several requests fail at once, they all wait for ONE refresh call.
let refreshing: Promise<boolean> | null = null
function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${API}/auth/refresh`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'fetch' },
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null
      })
  }
  return refreshing
}

const getCache = new Map<string, { ts: number; data: unknown }>()
const inflightGet = new Map<string, Promise<unknown>>()
const CACHE_TTL_MS = 20_000

function isCacheableGet(path: string): boolean {
  return !path.startsWith('/users/me') && !path.startsWith('/notifications') && !path.startsWith('/conversations') && !path.startsWith('/claims') && !path.startsWith('/auth/')
}

export async function apiFetch<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
  canRetry = true,
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase()
  if (method !== 'GET') {
    getCache.clear()
  } else if (isCacheableGet(path)) {
    const hit = getCache.get(path)
    if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
      return hit.data as T
    }
    const existing = inflightGet.get(path)
    if (existing) return existing as Promise<T>
  }

  const run = (async (): Promise<T> => {
    let response: Response
    const isForm = options.body instanceof FormData
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: {
          'X-Requested-With': 'fetch', // CSRF defence: the backend requires this header
          // For file uploads the browser sets the Content-Type itself.
          ...(options.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
      })
    } catch {
      throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection.')
    }

    // Access token expired? Quietly get a new one and retry once.
    if (response.status === 401 && canRetry && !path.startsWith('/auth/')) {
      if (await refreshSession()) return apiFetch<T>(path, options, false)
    }

    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw buildError(response.status, body)
    }
    if (response.status === 204) return undefined as T
    const data = (await response.json()) as T
    if (method === 'GET' && isCacheableGet(path)) {
      getCache.set(path, { ts: Date.now(), data })
    }
    return data
  })()

  if (method === 'GET' && isCacheableGet(path)) {
    inflightGet.set(path, run)
    try {
      return await run
    } finally {
      inflightGet.delete(path)
    }
  }
  return run
}

type Message = { message: string }

export const api = {
  register: (data: { display_name: string; email: string; password: string }) =>
    apiFetch<Message>('/auth/register', { method: 'POST', body: data }),
  login: (data: { email: string; password: string }) =>
    apiFetch<User>('/auth/login', { method: 'POST', body: data }),
  logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
  verifyEmail: (token: string) => apiFetch<Message>('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerification: () => apiFetch<Message>('/auth/resend-verification', { method: 'POST' }),
  forgotPassword: (email: string) => apiFetch<Message>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token: string, new_password: string) =>
    apiFetch<Message>('/auth/reset-password', { method: 'POST', body: { token, new_password } }),
  me: () => apiFetch<User>('/users/me'),
  updateMe: (data: {
    display_name?: string
    preferred_timezone?: string
    preferred_language?: string
    notification_preferences?: Record<string, boolean>
  }) => apiFetch<User>('/users/me', { method: 'PATCH', body: data }),
  uploadAvatar: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return apiFetch<User>('/users/me/avatar', { method: 'POST', body: form })
  },
  deleteAvatar: () => apiFetch<User>('/users/me/avatar', { method: 'DELETE' }),
  changePassword: (current_password: string, new_password: string) =>
    apiFetch<Message>('/users/me/password', { method: 'POST', body: { current_password, new_password } }),
  deactivate: (password: string | null, permanent = false) =>
    apiFetch<void>('/users/me', { method: 'DELETE', body: { password, permanent } }),
  googleStatus: () => apiFetch<{ enabled: boolean; client_id: string | null }>('/auth/google/status'),
  googleLogin: (id_token: string) => apiFetch<User>('/auth/google', { method: 'POST', body: { id_token } }),
}


// ---------------------------------------------------------------- reports, claims, admin

export const mediaUrl = (path: string) => `${API}${path}`

export type Category = { id: number; name: string; parent_id: number | null; is_high_risk: boolean; is_blocked: boolean }
export type ImageT = { id: string; url: string; thumb_url: string; width: number; height: number }
export type ItemSummary = {
  id: string; report_type: 'LOST' | 'FOUND'; title: string; category_name: string; city: string
  country_code: string; event_at: string; status: string; created_at: string; thumb_url: string | null; is_mine: boolean
  latitude?: number | null; longitude?: number | null; distance_km?: number | null; qr_token?: string | null
}
export type Item = {
  id: string; report_type: 'LOST' | 'FOUND'; title: string; description: string; category: Category
  event_at: string; country_code: string; region: string | null; city: string
  approximate_location: string | null; venue: string | null; status: string; status_reason: string | null
  latitude?: number | null; longitude?: number | null; organization_id?: string | null
  qr_token?: string | null; reward_note?: string | null; risk_score?: number | null; risk_flags?: string[] | null
  created_at: string; updated_at: string; published_at: string | null; expires_at: string | null
  resolved_at: string | null; images: ImageT[]; is_mine: boolean
  private: { details: string | null; verification_questions: string[] } | null; active_claims: number | null
}
export type Page<T> = { items: T[]; total: number; page: number; page_size: number }
export type ItemInput = {
  report_type?: 'LOST' | 'FOUND'; title: string; description: string; category_id: number; event_at: string
  country_code: string; region: string | null; city: string; approximate_location: string | null
  venue: string | null; latitude?: number | null; longitude?: number | null
  organization_id?: string | null; reward_note?: string | null
  private_details: string | null; verification_questions: string[]
}
export type ClaimItemRef = { id: string; title: string; report_type: string; status: string; thumb_url: string | null }
export type ClaimSummary = {
  id: string; status: string; created_at: string; updated_at: string; claimant_display_name: string; item: ClaimItemRef
}
export type ClaimEvent = { event_type: string; note: string | null; actor_role: string; created_at: string }
export type Claim = ClaimSummary & {
  answers: { question: string; answer: string }[]; message: string | null; decision_reason: string | null
  viewer_role: 'finder' | 'claimant' | 'moderator'; events: ClaimEvent[]
  handover: {
    status: string; finder_confirmed_at: string | null; claimant_confirmed_at: string | null
    completed_at: string | null; otp_pending?: boolean; otp_verified_at?: string | null; otp_code?: string | null
  } | null
  conversation_id: string | null
}
export type ChatMessage = { id: string; body: string; created_at: string; mine: boolean; sender_role: string }
export type Conversation = {
  id: string; claim_id: string | null; item_id?: string | null; other_user_id?: string | null
  item_title: string; other_display_name: string; my_role: string
  last_message: string | null; last_message_at: string | null; unread: number; read_only: boolean
}
export type FinderResponse = {
  id: string; message: string; status: string; created_at: string; responder_display_name: string
  found_item: ItemSummary | null; image_url?: string | null
}
export type SearchParams = Partial<{
  q: string; type: string; category_id: string; country: string; city: string; date_from: string; date_to: string
  lat: string; lng: string; radius_km: string; organization_id: string
  status: string; include_resolved: string; sort: string; page: string; page_size: string
}>

const qs = (params: Record<string, string | undefined>) => {
  const u = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => v && u.set(k, v))
  const s = u.toString()
  return s ? `?${s}` : ''
}
const post = <T>(path: string, body?: unknown) => apiFetch<T>(path, { method: 'POST', body: body ?? {} })
const patch = <T>(path: string, body: unknown) => apiFetch<T>(path, { method: 'PATCH', body })

let cachedCategories: Promise<Category[]> | null = null

export const reports = {
  categories: () => {
    if (!cachedCategories) {
      cachedCategories = apiFetch<Category[]>('/categories').catch((e) => {
        cachedCategories = null
        throw e
      })
    }
    return cachedCategories
  },
  publicStats: () => apiFetch<{ active_lost: number; active_found: number; returned: number }>('/stats/public'),
  search: (p: SearchParams) => apiFetch<Page<ItemSummary>>(`/items${qs(p)}`),
  mine: (p: { type?: string; page?: string }) => apiFetch<Page<ItemSummary>>(`/items/mine${qs(p)}`),
  get: (id: string) => apiFetch<Item>(`/items/${id}`),
  getByQr: (token: string) => apiFetch<Item>(`/items/qr/${token}`),
  create: (data: ItemInput) => post<Item>('/items', data),
  update: (id: string, data: Partial<ItemInput>) => patch<Item>(`/items/${id}`, data),
  publish: (id: string) => post<Item>(`/items/${id}/publish`),
  close: (id: string) => post<Item>(`/items/${id}/close`, {}),
  resolve: (id: string) => post<Item>(`/items/${id}/resolve`, {}),
  reopen: (id: string) => post<Item>(`/items/${id}/reopen`),
  remove: (id: string) => apiFetch<void>(`/items/${id}`, { method: 'DELETE' }),
  uploadImage: (id: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return post<ImageT>(`/items/${id}/images`, form)
  },
  deleteImage: (id: string, imageId: string) => apiFetch<void>(`/items/${id}/images/${imageId}`, { method: 'DELETE' }),
  claimForm: (id: string) => apiFetch<{ questions: string[] }>(`/items/${id}/claim-form`),
  respond: (id: string, message: string, found_item_id: string | null) =>
    post<{ id: string }>(`/items/${id}/responses`, { message, found_item_id }),
  uploadResponseImage: (responseId: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return post<{ image_url: string }>(`/responses/${responseId}/image`, form)
  },
  responses: (id: string) => apiFetch<FinderResponse[]>(`/items/${id}/responses`),
  actOnResponse: (id: string, action: 'request_found_report' | 'dismiss') => patch<{ status: string }>(`/responses/${id}`, { action }),
  flag: (target_type: string, target_id: string, reason: string, details: string) =>
    post<{ message: string }>('/flags', { target_type, target_id, reason, details: details || null }),
  appeal: (item_id: string, message: string) => post<{ message: string }>('/appeals', { item_id, message }),
}

export const claimsApi = {
  create: (itemId: string, answers: string[], message: string) =>
    post<Claim>(`/items/${itemId}/claims`, { answers, message: message || null }),
  mine: () => apiFetch<ClaimSummary[]>('/claims/mine'),
  forItem: (itemId: string) => apiFetch<ClaimSummary[]>(`/items/${itemId}/claims`),
  get: (id: string) => apiFetch<Claim>(`/claims/${id}`),
  decide: (id: string, decision: 'approve' | 'reject' | 'request_info', note: string) =>
    patch<Claim>(`/claims/${id}/decision`, { decision, note: note || null }),
  respond: (id: string, message: string) => post<Claim>(`/claims/${id}/respond`, { message }),
  withdraw: (id: string) => post<Claim>(`/claims/${id}/withdraw`),
  confirmHandover: (id: string) => post<Claim>(`/claims/${id}/handover/confirm`),
  generateOtp: (id: string) => post<{ sent: boolean; expires_at: string }>(`/claims/${id}/handover/otp`),
  verifyOtp: (id: string, code: string) => post<Claim>(`/claims/${id}/handover/verify-otp`, { code }),
  conversations: () => apiFetch<Conversation[]>('/conversations'),
  messages: (convId: string) => apiFetch<ChatMessage[]>(`/conversations/${convId}/messages`),
  send: (convId: string, body: string) => post<ChatMessage>(`/conversations/${convId}/messages`, { body }),
}

export type AdminUser = { id: string; display_name: string; email: string; role: string; account_status: string; email_verified: boolean; created_at: string }
export type AdminFlag = {
  id: string; reason: string; details: string | null; status: string; resolution_note: string | null; created_at: string
  reporter: string; target: { type: string; id: string; label: string | null; status: string | null; snippet: string | null }
}
export type Analytics = {
  active_lost: number; active_found: number; returned: number; claims_awaiting_review: number; open_flags: number
  open_appeals: number; users_total: number; users_new_30d: number; avg_hours_to_resolution: number | null
  by_category: { name: string; count: number }[]; by_country: { country: string; count: number }[]
}
export type AuditRow = { id: string; actor: string; action: string; target_type: string; target_id: string; reason: string | null; created_at: string }
export type AdminAppeal = { id: string; message: string; status: string; created_at: string; user: string; item_id: string; item_title: string; item_status: string; item_status_reason: string | null }

export const adminApi = {
  analytics: () => apiFetch<Analytics>('/admin/analytics'),
  reports: (status: string, page: number) => apiFetch<Page<AdminFlag>>(`/admin/reports${qs({ status, page: String(page) })}`),
  reviewReport: (id: string, status: 'resolved' | 'dismissed', note: string) => patch<AdminFlag>(`/admin/reports/${id}`, { status, note }),
  items: (p: { q?: string; status?: string; flagged_only?: string; page?: string }) => apiFetch<Page<ItemSummary>>(`/admin/items${qs(p)}`),
  moderateItem: (id: string, action: 'hide' | 'restore' | 'remove', reason: string) =>
    patch<{ status: string }>(`/admin/items/${id}/status`, { action, reason }),
  users: (p: { q?: string; page?: string }) => apiFetch<Page<AdminUser>>(`/admin/users${qs(p)}`),
  setUserStatus: (id: string, account_status: 'active' | 'suspended', reason: string) =>
    patch<AdminUser>(`/admin/users/${id}/status`, { account_status, reason }),
  setUserRole: (id: string, role: string) => patch<AdminUser>(`/admin/users/${id}/role`, { role }),
  claims: (p: { status?: string; page?: string }) => apiFetch<Page<ClaimSummary>>(`/admin/claims${qs(p)}`),
  audit: (page: number) => apiFetch<Page<AuditRow>>(`/admin/audit-logs${qs({ page: String(page) })}`),
  appeals: (status: string) => apiFetch<AdminAppeal[]>(`/admin/appeals${qs({ status })}`),
  reviewAppeal: (id: string, status: 'accepted' | 'rejected', note: string) => patch<{ status: string }>(`/admin/appeals/${id}`, { status, note }),
  categories: () => apiFetch<(Category & { is_active: boolean; sort_order: number })[]>('/admin/categories'),
  createCategory: (data: { name: string; parent_id: number | null; is_high_risk: boolean; is_blocked: boolean; sort_order: number }) =>
    post<Category>('/admin/categories', data),
  updateCategory: (id: number, data: { name?: string; is_active?: boolean; is_high_risk?: boolean; is_blocked?: boolean }) =>
    patch<Category>(`/admin/categories/${id}`, data),
  createLocation: (data: { type: 'country' | 'region' | 'city'; name: string; country_code: string; timezone: string; latitude?: number | null; longitude?: number | null }) =>
    post<{ id: number }>('/admin/locations', data),
  settings: () => apiFetch<Record<string, Record<string, unknown>>>('/admin/settings'),
  setSetting: (key: string, value: Record<string, unknown>) => apiFetch<{ key: string; value: Record<string, unknown> }>(`/admin/settings/${key}`, { method: 'PUT', body: { value } }),
}

export type AppNotification = { id: string; type: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }
export type SavedSearch = { id: string; name: string; search_parameters: Record<string, string>; created_at: string }
export type PotentialMatch = { match_id: string; score: number; reasons: string[]; match_type: string; item: ItemSummary }
export type LocationRef = { id: number; parent_id: number | null; type: string; name: string; country_code: string; timezone: string; latitude: number | null; longitude: number | null }

export const discoveryApi = {
  locations: (country_code?: string) => apiFetch<LocationRef[]>(`/locations${qs({ country_code })}`),
  savedItems: () => apiFetch<ItemSummary[]>('/saved-items'),
  saveItem: (id: string) => post<{ saved: boolean }>(`/saved-items/${id}`),
  unsaveItem: (id: string) => apiFetch<void>(`/saved-items/${id}`, { method: 'DELETE' }),
  savedSearches: () => apiFetch<SavedSearch[]>('/saved-searches'),
  saveSearch: (name: string, search_parameters: Record<string, string>) =>
    post<SavedSearch>('/saved-searches', { name, search_parameters }),
  deleteSavedSearch: (id: string) => apiFetch<void>(`/saved-searches/${id}`, { method: 'DELETE' }),
  notifications: (unreadOnly = false) =>
    apiFetch<{ unread_count: number; items: AppNotification[] }>(`/notifications${unreadOnly ? '?unread_only=true' : ''}`),
  markRead: (id: string) => patch<{ id: string }>(`/notifications/${id}/read`, {}),
  markAllRead: () => post<{ marked: number }>('/notifications/read-all'),
  potentialMatches: (itemId: string) => apiFetch<PotentialMatch[]>(`/items/${itemId}/potential-matches`),
  matchFeedback: (matchId: string, status: 'dismissed' | 'reported_incorrect') =>
    post<{ status: string }>(`/matches/${matchId}/feedback`, { status }),
  blocks: () => apiFetch<{ user_id: string; display_name: string; created_at: string }[]>('/blocks'),
  block: (userId: string) => post<{ blocked: boolean }>(`/blocks/${userId}`),
  unblock: (userId: string) => apiFetch<void>(`/blocks/${userId}`, { method: 'DELETE' }),
  startConversation: (itemId: string) => post<Conversation>(`/items/${itemId}/conversations`),
}

export const aiApi = {
  suggestListing: (title: string, description: string) =>
    post<{ suggested_category: { id: number; name: string } | null; tips: string[]; suggested_questions: string[] }>('/ai/suggest-listing', { title, description }),
  help: (query: string) =>
    post<{ answer: string; suggested_links: { label: string; path: string }[] }>('/ai/help', { query }),
  similarVisual: (itemId: string) =>
    apiFetch<{ similarity: number; advisory_only: boolean; item: ItemSummary }[]>(`/ai/items/${itemId}/similar-visual`),
}

export type Organization = { id: string; name: string; slug: string; type: string; country_code: string; city: string; my_role?: string | null }
export const orgsApi = {
  list: () => apiFetch<Organization[]>('/organizations'),
  mine: () => apiFetch<Organization[]>('/organizations/mine'),
  create: (data: { name: string; slug: string; type: string; country_code: string; city: string }) =>
    post<Organization>('/organizations', data),
  get: (id: string) => apiFetch<Organization & { members: { user_id: string; display_name: string; email: string; role: string }[]; items: ItemSummary[] }>(`/organizations/${id}`),
  addMember: (id: string, email: string, role: string) => post<{ user_id: string }>(`/organizations/${id}/members`, { email, role }),
  removeMember: (id: string, userId: string) => apiFetch<void>(`/organizations/${id}/members/${userId}`, { method: 'DELETE' }),
  deleteOrg: (id: string) => apiFetch<void>(`/organizations/${id}`, { method: 'DELETE' }),
  exportUrl: (id: string) => `${API}/organizations/${id}/export`,
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
