import { useState, useEffect, useRef } from 'react'
import { Bot, Mic, Square, Send, Check, X, AlertCircle, KeyRound } from 'lucide-react'
import { adminAssistantStatusApi, adminAssistantApi, adminSaveVoucherApi, adminMemberDuesApi, adminMemberSuspendApi } from '../store'
import { rs2, amountInWords } from '../amountWords'

const NAVY = '#1B2E4B'
const BORDER = '#DDE3EC'
const LGRAY = '#94A3B8'
const GREEN = '#047857'
const RED = '#DC2626'
const DUES_LIMIT = 20000

const SpeechRecognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null
const SPEECH_LANGS = [['ur-PK', 'Urdu'], ['en-US', 'English']]
const SPEECH_ERRORS = {
  'not-allowed': 'Mic ki ijazat nahi mili. Address bar se mic allow karein.',
  'service-not-allowed': 'Is browser mein awaaz ki service band hai.',
  'no-speech': 'Koi awaaz sunai nahi di. Dobara try karein.',
  'audio-capture': 'Mic nahi mila. Mic check karein.',
  network: 'Awaaz ki service se rabta nahi ho saka. Internet check karein.',
  'language-not-supported': 'Is browser mein yeh zaban available nahi.',
}
const EXAMPLES = ['Guard ko 15000 cash salary ka voucher bana do', 'Aaj kitni bookings hain?', 'Kis kis ke dues 20000 se zyada hain?']

// The entry exactly as it will be saved: what the admin checks before pressing Confirm
function draftRows(d) {
  if (d.kind === 'voucher') {
    const v = d.voucher
    return [['Issue date', v.date], ['Category', v.category], ['Paid to', v.paidTo], ['Payment', v.method],
      ...(v.method === 'Cheque' ? [['Cheque no.', v.chequeNo], ['Bank', v.bankName]] : []),
      ['Amount', rs2(v.amount)], ['In words', amountInWords(v.amount)], ...(v.notes ? [['Notes', v.notes]] : [])]
  }
  const member = ['Member', `${d.name} (${d.membershipNo})`]
  if (d.kind === 'dues') return [member, ['Current dues', rs2(d.oldDues)], ['New dues', rs2(d.dues)]]
  return [member, ['Change', d.suspended ? 'Suspend (no bookings)' : 'Remove suspension']]
}
const DRAFT_TITLE = { voucher: 'New voucher', dues: 'Change member dues', suspension: 'Member suspension' }

function saveDraft(d) {
  if (d.kind === 'voucher') return adminSaveVoucherApi(d.voucher)
  if (d.kind === 'dues') return adminMemberDuesApi(d.memberId, d.dues)
  return adminMemberSuspendApi(d.memberId, d.suspended)
}

function DraftCard({ draft, onConfirm, onCancel }) {
  const { state, error, savedAs } = draft
  const open = state === 'pending' || state === 'saving'
  return (
    <div className="mt-2 rounded-xl overflow-hidden bg-white" style={{ border: `2px solid ${state === 'saved' ? '#6EE7B7' : open ? '#FCD34D' : BORDER}` }}>
      <div className="flex items-center justify-between gap-2 px-3 py-2" style={{ background: state === 'saved' ? '#ECFDF5' : open ? '#FFFBEB' : '#F5F7FA' }}>
        <span className="text-sm font-black" style={{ color: NAVY }}>{DRAFT_TITLE[draft.kind]}</span>
        <span className="text-[11px] font-bold" style={{ color: state === 'saved' ? GREEN : open ? '#B45309' : LGRAY }}>
          {state === 'saved' ? `Saved${savedAs ? ` · ${savedAs}` : ''}` : open ? 'Not saved yet' : state === 'replaced' ? 'Replaced by a newer draft' : 'Cancelled'}
        </span>
      </div>
      <dl className="px-3 py-2 text-sm space-y-1">
        {draftRows(draft).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="shrink-0" style={{ color: LGRAY }}>{k}</dt>
            <dd className="font-bold text-right min-w-0" style={{ color: NAVY }}>{v}</dd>
          </div>
        ))}
      </dl>
      {draft.kind === 'dues' && draft.dues >= DUES_LIMIT && open && (
        <p className="mx-3 mb-2 px-2 py-1 rounded text-xs font-semibold" style={{ background: '#FEF2F2', color: RED }}>
          Rs. {DUES_LIMIT.toLocaleString()} or more: this member will not be able to book.
        </p>
      )}
      {error && (
        <p className="mx-3 mb-2 flex items-center gap-1.5 text-xs font-semibold" style={{ color: RED }}><AlertCircle size={13} className="shrink-0" /> {error}</p>
      )}
      {open && (
        <div className="flex justify-end gap-2 px-3 py-2" style={{ borderTop: `1px solid ${BORDER}` }}>
          <button type="button" onClick={onCancel} disabled={state === 'saving'} className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-bold"
            style={{ color: '#475569', border: `1.5px solid ${BORDER}`, background: 'white' }}><X size={13} /> Cancel</button>
          <button type="button" onClick={onConfirm} disabled={state === 'saving'} className="inline-flex items-center gap-1 h-8 px-4 rounded-lg text-xs font-black"
            style={{ background: GREEN, color: 'white', opacity: state === 'saving' ? 0.6 : 1 }}><Check size={13} strokeWidth={3} /> {state === 'saving' ? 'Saving…' : 'Confirm'}</button>
        </div>
      )}
    </div>
  )
}

export default function AdminAssistant() {
  const [configured, setConfigured] = useState(null) // null while checking
  const [messages, setMessages] = useState([]) // { id, role, text, drafts?, costUsd? }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [speechLang, setSpeechLang] = useState('ur-PK')
  const [listening, setListening] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const recognition = useRef(null)
  const bottom = useRef(null)

  useEffect(() => {
    let alive = true
    adminAssistantStatusApi().then(r => { if (alive) setConfigured(!!r.configured) })
    return () => { alive = false; recognition.current?.abort() }
  }, [])
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [messages, busy])

  // Spoken words go into the box and are not sent, so the admin can read and correct them first
  function toggleMic() {
    if (listening) { recognition.current?.stop(); return }
    setSpeechError('')
    const rec = new SpeechRecognition()
    rec.lang = speechLang
    rec.interimResults = true
    rec.continuous = false
    const before = input.trim()
    rec.onresult = e => {
      const heard = Array.from(e.results).map(r => r[0].transcript).join(' ')
      setInput(before ? `${before} ${heard}` : heard)
    }
    rec.onerror = e => { if (e.error !== 'aborted') setSpeechError(SPEECH_ERRORS[e.error] || 'Awaaz samajh nahi aayi. Dobara try karein.') }
    rec.onend = () => setListening(false)
    recognition.current = rec
    setListening(true)
    rec.start()
  }

  const updateDraft = (id, change) => setMessages(list => list.map(m => (m.drafts?.some(d => d.id === id)
    ? { ...m, drafts: m.drafts.map(d => (d.id === id ? { ...d, ...change } : d)) } : m)))

  async function confirmDraft(d) {
    updateDraft(d.id, { state: 'saving', error: '' })
    const r = await saveDraft(d)
    if (r.error) { updateDraft(d.id, { state: 'pending', error: r.error }); return }
    updateDraft(d.id, { state: 'saved', savedAs: r.voucher?.voucherNo || '' })
  }

  async function send(e) {
    e?.preventDefault()
    const text = input.trim()
    if (!text || busy || !configured) return
    // Earlier turns as plain text, with what happened to each draft
    const history = messages.map(m => ({
      role: m.role,
      text: [m.text, ...(m.drafts || []).map(d => `[${d.summary}: ${d.state}]`)].join('\n'),
    }))
    setMessages(list => [...list, { id: crypto.randomUUID(), role: 'user', text }])
    setInput(''); setError(''); setBusy(true)
    const r = await adminAssistantApi(text, history)
    setBusy(false)
    if (r.error) { setError(r.error); return }
    const drafts = (r.drafts || []).map(d => ({ ...d, state: 'pending' }))
    setMessages(list => [
      // A new draft replaces drafts still waiting, so a corrected entry can't be saved twice
      ...(drafts.length ? list.map(m => (m.drafts ? { ...m, drafts: m.drafts.map(d => (d.state === 'pending' ? { ...d, state: 'replaced' } : d)) } : m)) : list),
      { id: crypto.randomUUID(), role: 'assistant', text: r.reply, drafts, costUsd: r.usage?.costUsd },
    ])
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-2xl font-black flex items-center gap-2" style={{ color: NAVY }}><Bot size={24} /> Assistant</h1>
        <p className="text-sm mt-0.5" style={{ color: LGRAY }}>Likhein ya bolein. Har entry pehle card par dikhegi, aur Confirm dabane par hi save hogi.</p>
      </div>

      {configured === false && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-xl text-sm" style={{ background: '#FFFBEB', border: '1.5px solid #FCD34D', color: '#92400E' }}>
          <KeyRound size={17} className="shrink-0 mt-0.5" />
          <p><b>API key abhi nahi lagi.</b> Commands tab chalengi jab server par <code>ANTHROPIC_API_KEY</code> lagegi. Mic ka test abhi bhi ho sakta hai: bolne par alfaaz neeche box mein aayenge.</p>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm flex flex-col" style={{ border: `1px solid ${BORDER}` }}>
        <div className="p-4 space-y-3 overflow-y-auto" style={{ minHeight: '280px', maxHeight: '58vh' }}>
          {!messages.length && (
            <div className="py-6 text-center text-sm" style={{ color: LGRAY }}>
              <p className="mb-3">Misal ke taur par:</p>
              <div className="flex flex-wrap justify-center gap-2">
                {EXAMPLES.map(x => (
                  <button key={x} type="button" onClick={() => setInput(x)} className="px-3 py-1.5 rounded-full text-xs font-semibold"
                    style={{ background: '#EEF2F7', color: NAVY }}>{x}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map(m => (
            <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : ''}>
              <div className={m.role === 'user' ? 'max-w-[85%]' : 'max-w-[92%]'}>
                <p dir="auto" className="inline-block px-3.5 py-2 rounded-2xl text-sm whitespace-pre-wrap"
                  style={m.role === 'user' ? { background: NAVY, color: 'white' } : { background: '#EEF2F7', color: NAVY }}>{m.text}</p>
                {m.drafts?.map(d => (
                  <DraftCard key={d.id} draft={d} onConfirm={() => confirmDraft(d)} onCancel={() => updateDraft(d.id, { state: 'cancelled', error: '' })} />
                ))}
                {m.costUsd != null && <p className="mt-1 text-[10px]" style={{ color: LGRAY }}>Is command ka andazan kharcha: ${m.costUsd.toFixed(3)}</p>}
              </div>
            </div>
          ))}
          {busy && <p className="text-sm" style={{ color: LGRAY }}>Assistant soch raha hai…</p>}
          <div ref={bottom} />
        </div>

        {(error || speechError) && (
          <p className="mx-4 mb-2 flex items-center gap-1.5 text-xs font-semibold" style={{ color: RED }}>
            <AlertCircle size={13} className="shrink-0" /> {error || speechError}
          </p>
        )}

        <form onSubmit={send} className="p-3 flex flex-wrap items-end gap-2" style={{ borderTop: `1px solid ${BORDER}` }}>
          <textarea dir="auto" rows={2} value={input} maxLength={1000} placeholder={listening ? 'Sun raha hai…' : 'Yahan likhein ya mic dabayein'}
            aria-label="Message for the assistant"
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl text-sm outline-none resize-none"
            style={{ border: `1.5px solid ${listening ? RED : '#CBD5E1'}`, color: NAVY, fontFamily: 'inherit' }} />
          <span className="flex items-center gap-2">
            {SpeechRecognition ? (
              <>
                <select value={speechLang} onChange={e => setSpeechLang(e.target.value)} disabled={listening} aria-label="Language you speak"
                  className="h-10 px-2 rounded-xl text-xs font-semibold outline-none bg-white" style={{ border: '1.5px solid #CBD5E1', color: NAVY }}>
                  {SPEECH_LANGS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
                <button type="button" onClick={toggleMic} title={listening ? 'Stop' : 'Speak'} aria-label={listening ? 'Stop listening' : 'Speak'}
                  className="w-10 h-10 rounded-xl flex items-center justify-center" style={listening ? { background: RED, color: 'white' } : { background: '#EEF2F7', color: NAVY }}>
                  {listening ? <Square size={15} /> : <Mic size={17} />}
                </button>
              </>
            ) : (
              <span className="text-[11px] max-w-[120px]" style={{ color: LGRAY }}>Awaaz ke liye Chrome istemal karein</span>
            )}
            <button type="submit" disabled={!input.trim() || busy || !configured} title="Send" aria-label="Send"
              className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: NAVY, color: 'white', opacity: !input.trim() || busy || !configured ? 0.4 : 1 }}>
              <Send size={16} />
            </button>
          </span>
        </form>
      </div>
    </div>
  )
}
