import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { aiApi, errorMessage } from '../api'
import { Alert, Button, TextField } from '../components/ui'
import { Panel } from '../components/shared'

function Doc({ title, children, draft = false }: { title: string; children: ReactNode; draft?: boolean }) {
  return (
    <article className="mx-auto max-w-2xl space-y-4 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc [&_p]:leading-relaxed">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {draft && (
        <p role="note" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <strong>Draft for the pilot.</strong> This text must be reviewed by a lawyer for each launch region before public launch.
        </p>
      )}
      {children}
    </article>
  )
}

export function HowItWorks() {
  return (
    <Doc title="How it works">
      <h2>If you lost something</h2>
      <p>Search the found reports first. If nothing matches, <Link className="font-semibold text-brand-700 underline" to="/report/lost">report it</Link>. Finders can message you through the site without seeing your email or phone number. When you see your item, submit a claim and answer the finder&apos;s private questions.</p>
      <h2>If you found something</h2>
      <p><Link className="font-semibold text-brand-700 underline" to="/report/found">Report it</Link> with a photo and general details. Keep unique details private and add 1 to 3 questions only the owner could answer. You review each claim and decide.</p>
      <h2>Getting it back</h2>
      <p>After a claim is approved, you chat in a private handover thread to agree a safe place and time. Once the item changes hands, either of you confirms, and the report is resolved.</p>
    </Doc>
  )
}

export function Safety() {
  return (
    <Doc title="Safety guide">
      <h2>Meeting in person</h2>
      <ul>
        <li>Meet in a public place with staff or people around, like a police station lobby, a mall help desk or a transit office.</li>
        <li>Go in daylight and bring a friend if you can.</li>
        <li>Do not go to a stranger&apos;s home or invite them to yours.</li>
      </ul>
      <h2>Protect your information</h2>
      <ul>
        <li>Never share passwords, PINs, bank one-time codes or full card numbers. We will never ask for them.</li>
        <li>Cover ID numbers, addresses and card numbers in photos.</li>
        <li>Keep unique details private. Share them only as answers to verification questions.</li>
      </ul>
      <h2>Special items</h2>
      <ul>
        <li><strong>Identity documents and payment cards:</strong> do not post them. Return them to the issuing authority, a police station or a staffed lost-property office.</li>
        <li><strong>Cash and valuables:</strong> share only a general description and hand over at a staffed location.</li>
        <li><strong>Weapons, drugs and dangerous items:</strong> do not list them. Contact the local police.</li>
      </ul>
      <h2>See something wrong?</h2>
      <p>Use &quot;Report a problem&quot; on any report or claim. Moderators review reports and can hide content or suspend accounts.</p>
    </Doc>
  )
}

export function Terms() {
  return (
    <Doc title="Terms of service" draft>
      <p>By using Lost &amp; Found you agree to use it honestly: post only items that are really lost or found, claim only items that are really yours, and never use the site to sell found property.</p>
      <ul>
        <li>You must meet the minimum age shown at registration.</li>
        <li>Moderators may hide or remove content and suspend accounts that break these rules. You can appeal.</li>
        <li>Meeting someone in person is your own decision. Follow the safety guide.</li>
        <li>Reports expire automatically after a set time unless you reopen them.</li>
      </ul>
    </Doc>
  )
}

export function Privacy() {
  return (
    <Doc title="Privacy notice" draft>
      <p>We collect only what the service needs: your name, email, the reports and claims you make, and messages in handover threads.</p>
      <ul>
        <li>Your email and phone number are never shown to other users.</li>
        <li>Private item details and claim answers are visible only to the people involved and, in a dispute, moderators.</li>
        <li>Exact locations are not published. Location data inside photos is removed when you upload.</li>
        <li>You can deactivate or permanently delete your account in Settings.</li>
      </ul>
    </Doc>
  )
}

export function About() {
  return (
    <Doc title="About Lost & Found">
      <p>
        Lost &amp; Found is a global, privacy-first platform built to replace fragmented notice boards, social media
        posts, and paper registers with one trusted recovery workflow.
      </p>
      <h2>Our principles</h2>
      <ul>
        <li><strong>Trust first:</strong> unique identifying details stay private for ownership verification.</li>
        <li><strong>Privacy by default:</strong> personal contact info is never exposed publicly, and EXIF/GPS data is stripped from photos.</li>
        <li><strong>Worldwide access:</strong> designed for any country, city, time zone, and language.</li>
      </ul>
    </Doc>
  )
}

export function Faq() {
  const [question, setQuestion] = useState('')
  const [reply, setReply] = useState<{ answer: string; suggested_links: { label: string; path: string }[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function askAssistant(e: React.FormEvent) {
    e.preventDefault()
    if (!question.trim()) return
    setErr('')
    setBusy(true)
    try {
      setReply(await aiApi.help(question))
    } catch (ex) {
      setErr(errorMessage(ex))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Doc title="Help & FAQ">
      <Panel title="Ask the Help Assistant" tone="info">
        <form onSubmit={askAssistant} className="flex flex-wrap gap-2">
          <div className="min-w-60 flex-1">
            <TextField
              label="Ask a question about reporting, claiming, or safety"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. How do I prove an item is mine?"
            />
          </div>
          <Button type="submit" loading={busy} className="self-end">Ask</Button>
        </form>
        <div aria-live="polite">
          {err && <div className="mt-3"><Alert kind="error">{err}</Alert></div>}
          {reply && (
            <div className="mt-3 space-y-2 rounded-lg bg-white p-3 text-sm ring-1 ring-[#E2E8F0] dark:bg-[#111C2E] dark:ring-[#263449]">
              <p>{reply.answer}</p>
              {reply.suggested_links.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {reply.suggested_links.map((l) => (
                    <Link key={l.path} to={l.path} className="font-semibold text-brand-700 underline">{l.label}</Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Panel>

      <h2>Frequently asked questions</h2>
      <ul>
        <li><strong>Is it free to report or claim an item?</strong> Yes. The platform never charges fees or handles reward payments.</li>
        <li><strong>Why can&apos;t I upload photos for IDs or bank cards?</strong> To protect people from identity theft, sensitive document photos are blocked.</li>
        <li><strong>How do I know a match is real?</strong> Potential matches are suggestions only. Always use private verification questions and meet in a public, staffed location.</li>
      </ul>
    </Doc>
  )
}

export function Contact() {
  return (
    <Doc title="Contact">
      <p>
        For abuse, safety, or privacy concerns, use the <strong>Report a problem</strong> button directly on any
        listing, claim, or message so our moderation team has full context.
      </p>
      <p>
        For law-enforcement, privacy, or organization workspace inquiries, email{' '}
        <a href="mailto:support@lostfound.example" className="font-semibold text-brand-700 underline">
          support@lostfound.example
        </a>.
      </p>
    </Doc>
  )
}
