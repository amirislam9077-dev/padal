import { useState, useEffect, useRef } from 'react'
import { Bot, Mic, Square, ArrowUp, Check, X, AlertCircle, CalendarDays, Receipt, Wallet } from 'lucide-react'
import { adminAssistantStatusApi, adminAssistantApi, adminSaveVoucherApi, adminMemberDuesApi, adminMemberSuspendApi } from '../store'
import { rs2, amountInWords } from '../amountWords'

const NAVY = '#1B2E4B'
const BORDER = '#DDE3EC'
const LGRAY = '#94A3B8'
const SLATE = '#475569'
const GREEN = '#047857'
const RED = '#DC2626'
const AMBER = '#B45309'
const DUES_LIMIT = 20000
const LANG_KEY = 'nngt_assistant_lang'

const SpeechRecognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null
const SPEECH_LANGS = [['ur-PK', 'Urdu'], ['en-US', 'English']]

// All text on this page, in English and Roman Urdu
const TEXT = {
  en: {
    subtitle: 'Ask about club data or prepare an entry. Nothing is saved until you confirm it.',
    notConnected: 'Not connected yet.',
    notConnectedBody: 'Commands will work once the API key is added on the server. Voice input can already be tested.',
    emptyTitle: 'What would you like to do?',
    emptyBody: 'Type a request or use the microphone. Choose an example to start.',
    examples: [
      { icon: Receipt, title: 'Record a voucher', text: 'Create a Rs. 15,000 cash salary voucher for the guard' },
      { icon: CalendarDays, title: 'Check bookings', text: 'How many bookings are there today?' },
      { icon: Wallet, title: 'Review dues', text: 'Which members have dues of Rs. 20,000 or more?' },
    ],
    placeholder: 'Type a request', listening: 'Listening…', thinking: 'Working on it…', hint: 'Enter to send · Shift + Enter for a new line',
    voice: 'Voice language', speak: 'Speak', stop: 'Stop listening', send: 'Send', message: 'Message for the assistant', chromeOnly: 'Voice input needs Chrome',
    notSaved: 'Awaiting confirmation', saved: 'Saved', replaced: 'Replaced by a newer draft', cancelled: 'Cancelled', cancel: 'Cancel', confirm: 'Confirm', saving: 'Saving…',
    cost: 'Estimated cost', duesWarning: `At Rs. ${DUES_LIMIT.toLocaleString()} or more, this member will not be able to book.`,
    speech: {
      'not-allowed': 'Microphone access is blocked. Allow it from the address bar.',
      'service-not-allowed': 'Voice input is turned off in this browser.',
      'no-speech': 'No speech was detected. Please try again.',
      'audio-capture': 'No microphone was found. Please check your microphone.',
      network: 'Could not reach the voice service. Please check your internet connection.',
      'language-not-supported': 'This language is not available in this browser.',
      other: 'Your speech could not be recognised. Please try again.',
    },
  },
  ur: {
    subtitle: 'Club ka data poochein ya entry tayyar karein. Confirm kiye baghair kuch save nahi hoga.',
    notConnected: 'Abhi connect nahi hua.',
    notConnectedBody: 'Commands tab chalengi jab server par API key lagegi. Mic ka test abhi bhi ho sakta hai.',
    emptyTitle: 'Aap kya karna chahte hain?',
    emptyBody: 'Likhein ya mic istemal karein. Shuru karne ke liye koi misal chunein.',
    examples: [
      { icon: Receipt, title: 'Voucher banayein', text: 'Guard ko 15000 cash salary ka voucher bana do' },
      { icon: CalendarDays, title: 'Bookings dekhein', text: 'Aaj kitni bookings hain?' },
      { icon: Wallet, title: 'Dues dekhein', text: 'Kis kis ke dues 20000 ya zyada hain?' },
    ],
    placeholder: 'Yahan likhein', listening: 'Sun raha hai…', thinking: 'Kaam ho raha hai…', hint: 'Bhejne ke liye Enter · Nayi line ke liye Shift + Enter',
    voice: 'Bolne ki zaban', speak: 'Bolein', stop: 'Rokein', send: 'Bhejein', message: 'Assistant ke liye message', chromeOnly: 'Awaaz ke liye Chrome chahiye',
    notSaved: 'Confirm ka intezar', saved: 'Save ho gaya', replaced: 'Naye draft ne jagah le li', cancelled: 'Cancel ho gaya', cancel: 'Cancel', confirm: 'Confirm', saving: 'Save ho raha hai…',
    cost: 'Andazan kharcha', duesWarning: `Rs. ${DUES_LIMIT.toLocaleString()} ya zyada par yeh member booking nahi kar sakega.`,
    speech: {
      'not-allowed': 'Mic ki ijazat nahi mili. Address bar se allow karein.',
      'service-not-allowed': 'Is browser mein awaaz ki service band hai.',
      'no-speech': 'Koi awaaz sunai nahi di. Dobara try karein.',
      'audio-capture': 'Mic nahi mila. Mic check karein.',
      network: 'Awaaz ki service se rabta nahi ho saka. Internet check karein.',
      'language-not-supported': 'Is browser mein yeh zaban available nahi.',
      other: 'Awaaz samajh nahi aayi. Dobara try karein.',
    },
  },
}

// Remembered per browser; the page still works if storage is blocked
function savedLang() { try { return localStorage.getItem(LANG_KEY) === 'ur' ? 'ur' : 'en' } catch { return 'en' } }
function rememberLang(lang) { try { localStorage.setItem(LANG_KEY, lang) } catch { /* not remembered */ } }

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
const DRAFT_TITLE = { voucher: 'New voucher', dues: 'Member dues', suspension: 'Member suspension' }

function saveDraft(d) {
  if (d.kind === 'voucher') return adminSaveVoucherApi(d.voucher)
  if (d.kind === 'dues') return adminMemberDuesApi(d.memberId, d.dues)
  return adminMemberSuspendApi(d.memberId, d.suspended)
}

function DraftCard({ draft, t, onConfirm, onCancel }) {
  const { state, error, savedAs } = draft
  const open = state === 'pending' || state === 'saving'
  const label = state === 'saved' ? `${t.saved}${savedAs ? ` · ${savedAs}` : ''}` : open ? t.notSaved : state === 'replaced' ? t.replaced : t.cancelled
  const color = state === 'saved' ? GREEN : open ? AMBER : LGRAY
  return (
    <div className="mt-3 rounded-xl bg-white overflow-hidden" style={{ border: `1px solid ${BORDER}`, opacity: open || state === 'saved' ? 1 : 0.65 }}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5" style={{ borderBottom: `1px solid ${BORDER}`, background: '#F8FAFC' }}>
        <span className="text-sm font-bold" style={{ color: NAVY }}>{DRAFT_TITLE[draft.kind]}</span>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color }}>
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />{label}
        </span>
      </div>
      <dl className="px-4 py-3 text-sm space-y-1.5">
        {draftRows(draft).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-6">
            <dt className="shrink-0" style={{ color: SLATE }}>{k}</dt>
            <dd className="font-semibold text-right min-w-0" style={{ color: NAVY }}>{v}</dd>
          </div>
        ))}
      </dl>
      {draft.kind === 'dues' && draft.dues >= DUES_LIMIT && open && (
        <p className="mx-4 mb-3 px-3 py-2 rounded-lg text-xs font-medium" style={{ background: '#FEF2F2', color: RED }}>{t.duesWarning}</p>
      )}
      {error && (
        <p className="mx-4 mb-3 flex items-center gap-1.5 text-xs font-medium" style={{ color: RED }}><AlertCircle size={13} className="shrink-0" /> {error}</p>
      )}
      {open && (
        <div className="flex justify-end gap-2 px-4 py-3" style={{ borderTop: `1px solid ${BORDER}` }}>
          <button type="button" onClick={onCancel} disabled={state === 'saving'} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-sm font-semibold"
            style={{ color: SLATE, border: `1px solid ${BORDER}`, background: 'white' }}><X size={14} /> {t.cancel}</button>
          <button type="button" onClick={onConfirm} disabled={state === 'saving'} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-sm font-semibold"
            style={{ background: NAVY, color: 'white', opacity: state === 'saving' ? 0.6 : 1 }}><Check size={14} strokeWidth={2.5} /> {state === 'saving' ? t.saving : t.confirm}</button>
        </div>
      )}
    </div>
  )
}

export default function AdminAssistant() {
  const [lang, setLang] = useState(savedLang)
  const t = TEXT[lang]
  const [configured, setConfigured] = useState(null) // null while checking
  const [messages, setMessages] = useState([]) // { id, role, text, drafts?, costUsd? }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [speechLang, setSpeechLang] = useState('ur-PK')
  const [listening, setListening] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const recognition = useRef(null)
  const chat = useRef(null)

  useEffect(() => {
    let alive = true
    adminAssistantStatusApi().then(r => { if (alive) setConfigured(!!r.configured) })
    return () => { alive = false; recognition.current?.abort() }
  }, [])
  // Scrolls inside the chat box only, so the page itself stays where it is
  useEffect(() => { if (chat.current) chat.current.scrollTop = chat.current.scrollHeight }, [messages, busy])

  function chooseLang(next) { setLang(next); rememberLang(next); setError(''); setSpeechError('') }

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
    rec.onerror = e => { if (e.error !== 'aborted') setSpeechError(t.speech[e.error] || t.speech.other) }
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
    const r = await adminAssistantApi(text, history, lang)
    setBusy(false)
    if (r.error) { setError(r.error); return }
    const drafts = (r.drafts || []).map(d => ({ ...d, state: 'pending' }))
    setMessages(list => [
      // A new draft replaces drafts still waiting, so a corrected entry can't be saved twice
      ...(drafts.length ? list.map(m => (m.drafts ? { ...m, drafts: m.drafts.map(d => (d.state === 'pending' ? { ...d, state: 'replaced' } : d)) } : m)) : list),
      { id: crypto.randomUUID(), role: 'assistant', text: r.reply, drafts, costUsd: r.usage?.costUsd },
    ])
  }

  const canSend = !!input.trim() && !busy && configured
  const notice = error || speechError

  return (
    // Wide screens: fits the window (below the top bar), with only the chat scrolling inside
    <div className="max-w-4xl space-y-3 lg:h-[calc(100vh-120px)] lg:flex lg:flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: NAVY, color: 'white' }}><Bot size={20} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-black leading-tight" style={{ color: NAVY }}>Assistant</h1>
            <p className="text-sm" style={{ color: SLATE }}>{t.subtitle}</p>
          </div>
        </div>
        {/* Page language; replies from the assistant follow it too */}
        <div role="group" aria-label="Language" className="inline-flex p-0.5 rounded-lg shrink-0" style={{ background: '#E2E8F0' }}>
          {[['en', 'English'], ['ur', 'Roman Urdu']].map(([code, name]) => (
            <button key={code} type="button" onClick={() => chooseLang(code)} aria-pressed={lang === code} className="h-8 px-3 rounded-md text-xs font-semibold"
              style={lang === code ? { background: 'white', color: NAVY, boxShadow: '0 1px 2px rgba(15,23,42,0.12)' } : { color: SLATE }}>{name}</button>
          ))}
        </div>
      </div>

      {configured === false && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-lg text-sm" style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#78350F' }}>
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#D97706' }} />
          <p><b className="font-semibold">{t.notConnected}</b> {t.notConnectedBody}</p>
        </div>
      )}

      <div className="bg-white rounded-2xl flex flex-col lg:flex-1 lg:min-h-0" style={{ border: `1px solid ${BORDER}`, boxShadow: '0 1px 3px rgba(15,23,42,0.05)' }}>
        <div ref={chat} className="p-4 sm:p-5 space-y-5 overflow-y-auto min-h-[260px] max-h-[58vh] lg:min-h-0 lg:max-h-none lg:flex-1">
          {!messages.length && (
            <div>
              <p className="text-lg font-bold text-center" style={{ color: NAVY }}>{t.emptyTitle}</p>
              <p className="text-sm text-center mt-1 mb-4" style={{ color: SLATE }}>{t.emptyBody}</p>
              <div className="grid sm:grid-cols-3 gap-3">
                {t.examples.map(({ icon: Icon, title, text }) => (
                  <button key={title} type="button" onClick={() => setInput(text)} className="p-4 rounded-xl text-left transition hover:bg-slate-50"
                    style={{ border: `1px solid ${BORDER}` }}>
                    <Icon size={18} style={{ color: NAVY }} />
                    <span className="block mt-2 text-sm font-bold" style={{ color: NAVY }}>{title}</span>
                    <span className="block mt-1 text-xs leading-relaxed" style={{ color: SLATE }}>{text}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map(m => (m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <p dir="auto" className="max-w-[85%] px-4 py-2.5 rounded-2xl text-sm whitespace-pre-wrap" style={{ background: NAVY, color: 'white' }}>{m.text}</p>
            </div>
          ) : (
            <div key={m.id} className="flex gap-3">
              <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#EEF2F7', color: NAVY }}><Bot size={15} /></span>
              <div className="flex-1 min-w-0">
                <p dir="auto" className="pt-1 text-sm leading-relaxed whitespace-pre-wrap" style={{ color: NAVY }}>{m.text}</p>
                {m.drafts?.map(d => (
                  <DraftCard key={d.id} draft={d} t={t} onConfirm={() => confirmDraft(d)} onCancel={() => updateDraft(d.id, { state: 'cancelled', error: '' })} />
                ))}
                {m.costUsd != null && <p className="mt-1.5 text-[11px]" style={{ color: LGRAY }}>{t.cost}: ${m.costUsd.toFixed(3)}</p>}
              </div>
            </div>
          )))}
          {busy && <p className="text-sm" style={{ color: SLATE }}>{t.thinking}</p>}
        </div>

        {notice && (
          <p className="mx-4 sm:mx-6 mb-2 flex items-center gap-1.5 text-xs font-medium" style={{ color: RED }}>
            <AlertCircle size={13} className="shrink-0" /> {notice}
          </p>
        )}

        <form onSubmit={send} className="p-3 shrink-0" style={{ borderTop: `1px solid ${BORDER}` }}>
          <div className="rounded-xl" style={{ border: `1px solid ${listening ? RED : '#CBD5E1'}` }}>
            <textarea dir="auto" rows={2} value={input} maxLength={1000} placeholder={listening ? t.listening : t.placeholder} aria-label={t.message}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
              className="block w-full px-3.5 pt-3 pb-1 text-sm outline-none resize-none bg-transparent placeholder:text-[#475569]" style={{ color: NAVY, fontFamily: 'inherit' }} />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <span className="flex items-center gap-1.5 min-w-0">
                {SpeechRecognition ? (
                  <>
                    <button type="button" onClick={toggleMic} title={listening ? t.stop : t.speak} aria-label={listening ? t.stop : t.speak}
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={listening ? { background: RED, color: 'white' } : { color: SLATE }}>
                      {listening ? <Square size={13} /> : <Mic size={17} />}
                    </button>
                    <select value={speechLang} onChange={e => setSpeechLang(e.target.value)} disabled={listening} aria-label={t.voice} title={t.voice}
                      className="h-8 px-1 rounded-lg text-xs font-medium outline-none bg-transparent" style={{ color: SLATE }}>
                      {SPEECH_LANGS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                    </select>
                  </>
                ) : (
                  <span className="px-1.5 text-xs" style={{ color: LGRAY }}>{t.chromeOnly}</span>
                )}
              </span>
              <span className="flex items-center gap-3 shrink-0">
                <span className="hidden md:inline text-[11px]" style={{ color: SLATE }}>{t.hint}</span>
                <button type="submit" disabled={!canSend} title={t.send} aria-label={t.send} className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{ background: canSend ? NAVY : '#E2E8F0', color: canSend ? 'white' : LGRAY }}>
                  <ArrowUp size={16} strokeWidth={2.5} />
                </button>
              </span>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
