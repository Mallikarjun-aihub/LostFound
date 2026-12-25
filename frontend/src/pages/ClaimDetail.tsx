import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { claimsApi, errorMessage, type Claim } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Button } from '../components/ui'
import { ConfirmButton, Panel, ReportButton, Spinner, TextAreaField } from '../components/shared'
import { formatDateTime } from '../format'
import { useApi } from '../useApi'
import { ClaimStatus } from './MyLists'

const EVENT_LABELS: Record<string, string> = {
  submitted: 'Claim submitted', info_requested: 'More information requested', info_provided: 'Information provided',
  approved: 'Claim approved', rejected: 'Claim not approved', withdrawn: 'Claim withdrawn',
  handover_completed: 'Handover confirmed', handover_otp_generated: 'Handover passcode generated',
  handover_otp_verified: 'Handover passcode verified',
}

export default function ClaimDetail() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const { data: claim, error, loading, reload } = useApi(() => claimsApi.get(id), [id])
  const [actionError, setActionError] = useState('')
  const [note, setNote] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpSentMsg, setOtpSentMsg] = useState('')
  const [otpMsg, setOtpMsg] = useState('')
  const tz = user?.preferred_timezone ?? 'UTC'

  const arranging = claim?.status === 'approved' && claim?.handover?.status === 'arranging'
  const done = claim?.handover?.status === 'completed'

  useEffect(() => {
    const onFocus = () => reload()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload])

  useEffect(() => {
    if (!arranging || done) return
    const timer = setInterval(() => reload(), 5000)
    return () => clearInterval(timer)
  }, [arranging, done, reload])

  if (loading) return <Spinner />
  if (error || !claim) return <Alert kind="error">{error ?? 'Claim not found.'}</Alert>

  const run = (fn: () => Promise<unknown>) => async () => {
    setActionError('')
    try { await fn(); setNote(''); reload() } catch (e) { setActionError(errorMessage(e)) }
  }
  const reviewer = claim.viewer_role === 'finder' || claim.viewer_role === 'moderator'
  const claimant = claim.viewer_role === 'claimant'
  const active = ['pending', 'info_requested', 'approved'].includes(claim.status)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <Link to={`/items/${claim.item.id}`} className="text-sm font-semibold text-brand-700 underline">← {claim.item.title}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Claim</h1>
          <ClaimStatus status={claim.status} />
        </div>
        <p className="text-slate-600">
          {claimant ? 'You claimed this item.' : `Claimed by ${claim.claimant_display_name}.`}
        </p>
      </header>

      {actionError && <Alert kind="error">{actionError}</Alert>}
      {done && <Alert kind="success">Handover confirmed. This report is resolved. Thank you!</Alert>}
      {claim.status === 'rejected' && claim.decision_reason && <Alert kind="info">Reason: {claim.decision_reason}</Alert>}

      <Panel title={reviewer ? 'Their answers' : 'Your answers'}>
        <ol className="space-y-3">
          {claim.answers.map((a) => (
            <li key={a.question}>
              <p className="text-sm text-slate-500">{a.question}</p>
              <p className="whitespace-pre-wrap font-medium">{a.answer}</p>
            </li>
          ))}
        </ol>
        {claim.message && <p className="mt-4 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm">{claim.message}</p>}
      </Panel>

      {reviewer && ['pending', 'info_requested', 'approved'].includes(claim.status) && !done && (
        <Panel title="Your decision">
          <div className="space-y-3">
            {claim.status === 'info_requested' && <p className="text-sm text-slate-600">Waiting for the claimant to answer your question.</p>}
            {claim.status !== 'approved' && claim.status !== 'info_requested' && (
              <p className="text-sm text-slate-600">Compare these answers with your private details. If unsure, ask a follow-up question.</p>
            )}
            <TextAreaField label={claim.status === 'approved' ? 'Reason to cancel the approval' : 'Note (needed to reject or ask a question)'} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {claim.status === 'pending' && (
                <>
                  <Button onClick={run(() => claimsApi.decide(claim.id, 'approve', note))}>Approve</Button>
                  <Button variant="secondary" disabled={!note.trim()} onClick={run(() => claimsApi.decide(claim.id, 'request_info', note))}>Ask for more information</Button>
                </>
              )}
              {claim.status === 'info_requested' && <Button onClick={run(() => claimsApi.decide(claim.id, 'approve', note))}>Approve anyway</Button>}
              <Button variant="danger" disabled={!note.trim()} onClick={run(() => claimsApi.decide(claim.id, 'reject', note))}>
                {claim.status === 'approved' ? 'Cancel approval' : 'Reject'}
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {claimant && claim.status === 'info_requested' && <RespondBox claim={claim} onDone={reload} />}

      {arranging && (
        <Panel title="Arrange the handover" tone="info">
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>Meet in a public place with staff or people around, like a police station lobby, mall help desk or transit office.</li>
            <li>Bring a friend if you can, and meet in daylight.</li>
            <li>Check the item together before you confirm.</li>
            <li>Never share passwords, PINs, bank codes or card details.</li>
          </ul>
          {claim.conversation_id && <Thread conversationId={claim.conversation_id} />}
          <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Handover one-time passcode</h3>
                <p className="text-xs text-slate-600">
                  {claim.handover?.otp_verified_at
                    ? 'Passcode verified in person.'
                    : reviewer
                      ? 'Click Generate OTP to send a 6-digit code to the owner, then ask them for the code at meetup.'
                      : 'Tell your 6-digit passcode to the finder in person so they can verify and confirm handover.'}
                </p>
              </div>
              {reviewer && !claim.handover?.otp_verified_at && (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    setActionError(''); setOtpMsg(''); setOtpSentMsg('')
                    try {
                      await claimsApi.generateOtp(claim.id)
                      setOtpSentMsg('6-digit passcode sent to the owner. Ask them for the code at meetup and enter it below.')
                      reload()
                    } catch (e) { setActionError(errorMessage(e)) }
                  }}
                >
                  {claim.handover?.otp_pending ? 'Regenerate OTP' : 'Generate OTP'}
                </Button>
              )}
            </div>

            {reviewer && otpSentMsg && (
              <Alert kind="info">{otpSentMsg}</Alert>
            )}

            {reviewer && claim.handover?.otp_pending && !claim.handover?.otp_verified_at && (
              <div className="flex flex-wrap items-end gap-2">
                <input
                  type="text"
                  maxLength={6}
                  placeholder="Enter 6-digit code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
                />
                <Button
                  variant="secondary"
                  disabled={otpCode.length !== 6}
                  onClick={async () => {
                    setActionError(''); setOtpMsg('')
                    try {
                      await claimsApi.verifyOtp(claim.id, otpCode)
                      setOtpCode(''); setOtpSentMsg(''); setOtpMsg('Passcode verified! You can now confirm handover.')
                      reload()
                    } catch (e) { setActionError(errorMessage(e)) }
                  }}
                >
                  Verify OTP
                </Button>
              </div>
            )}

            {claimant && claim.handover?.otp_code && !claim.handover?.otp_verified_at && (
              <Alert kind="info">
                Your 6-digit handover passcode: <strong className="font-mono text-base">{claim.handover.otp_code}</strong> (valid for 15 minutes). Tell this code to the finder in person when collecting the item.
              </Alert>
            )}

            {claimant && !claim.handover?.otp_pending && !claim.handover?.otp_verified_at && (
              <p className="text-xs text-slate-600">
                Waiting for the finder to generate an OTP or confirm handover in person.
              </p>
            )}

            {otpMsg && <Alert kind="success">{otpMsg}</Alert>}
          </div>
          {reviewer && (
            <div className="mt-4">
              <ConfirmButton label="Confirm handover" confirmLabel="Yes, it was handed over" message="Confirm the item changed hands? This resolves the report and cannot be undone."
                onConfirm={run(() => claimsApi.confirmHandover(claim.id))} />
            </div>
          )}
        </Panel>
      )}
      {(done || claim.status === 'rejected') && claim.conversation_id && (
        <Panel title="Past conversation"><Thread conversationId={claim.conversation_id} readOnly /></Panel>
      )}

      {claimant && active && !done && (
        <ConfirmButton label="Withdraw claim" message="Withdraw your claim? You can claim again later." onConfirm={run(() => claimsApi.withdraw(claim.id))} />
      )}

      <Panel title="History">
        <ol className="space-y-3 text-sm">
          {claim.events.map((e, i) => (
            <li key={i}>
              <span className="font-medium">{EVENT_LABELS[e.event_type] ?? e.event_type}</span>
              <span className="text-slate-500"> · {e.actor_role} · {formatDateTime(e.created_at, tz)}</span>
              {e.note && <p className="mt-0.5 text-slate-700">{e.note}</p>}
            </li>
          ))}
        </ol>
      </Panel>
      <ReportButton targetType="claim" targetId={claim.id} />
    </div>
  )
}

function RespondBox({ claim, onDone }: { claim: Claim; onDone: () => void }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const last = [...claim.events].reverse().find((e) => e.event_type === 'info_requested')
  return (
    <Panel title="The finder asked a question" tone="warn">
      {last?.note && <p className="mb-3 font-medium">{last.note}</p>}
      {error && <Alert kind="error">{error}</Alert>}
      <TextAreaField label="Your answer" maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="mt-3">
        <Button disabled={!message.trim()} onClick={async () => {
          try { await claimsApi.respond(claim.id, message.trim()); onDone() } catch (e) { setError(errorMessage(e)) }
        }}>Send answer</Button>
      </div>
    </Panel>
  )
}

function Thread({ conversationId, readOnly = false }: { conversationId: string; readOnly?: boolean }) {
  const { data, reload } = useApi(() => claimsApi.messages(conversationId), [conversationId])
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  // Simple polling: a new message appears within 10 seconds (real-time chat comes in Release 2).
  useEffect(() => {
    if (readOnly) return
    const timer = setInterval(reload, 10000)
    return () => clearInterval(timer)
  }, [reload, readOnly])
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [data?.length])

  async function send() {
    setBusy(true)
    setError('')
    try { await claimsApi.send(conversationId, body.trim()); setBody(''); reload() } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <div>
      <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg bg-white p-3 ring-1 ring-[#E2E8F0]" aria-live="polite" aria-label="Messages">
        {!data || data.length === 0 ? <p className="text-sm text-[#64748B]">No messages yet. Say hello and suggest a public place.</p> : data.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <p className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.mine ? 'bg-[#0F766E] text-white' : 'bg-[#F8FAFC] text-[#0F172A]'}`}>
              <span className="sr-only">{m.mine ? 'You' : m.sender_role}: </span>{m.body}
            </p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {!readOnly && (
        <div className="mt-3 space-y-2">
          {error && <Alert kind="error">{error}</Alert>}
          <TextAreaField label="Message" rows={2} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} hint="Text only. Do not share phone numbers or passwords." />
          <Button loading={busy} disabled={!body.trim()} onClick={() => void send()}>Send message</Button>
        </div>
      )}
    </div>
  )
}
