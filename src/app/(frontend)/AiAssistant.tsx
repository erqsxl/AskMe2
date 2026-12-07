'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Loader2, MessageCircle, Send, X } from 'lucide-react'

type Message = { role: 'user' | 'assistant'; text: string }
const greeting: Message = { role: 'assistant', text: 'Привет! Помогу найти товары в каталоге AskMe. Например: «Что взять на завтрак до 3000 ₸?»' }
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current'

export default function AiAssistant() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const launcher = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)

  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }, [open, messages, pending, error])

  function close() {
    setOpen(false)
    launcher.current?.focus()
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = draft.trim()
    if (!question || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/askme-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history: messages.slice(-4).map(message => ({ ...message, text: message.text.slice(0, 1000) })) }),
      })
      const data = await response.json()
      if (!response.ok || typeof data.answer !== 'string') {
        setError(data.error === 'catalog_unavailable'
          ? 'База SQLite недоступна. Запустите локальный сервер каталога и повторите вопрос.'
          : response.status === 429
          ? 'Достигнут лимит запросов. Попробуйте чуть позже.'
          : data.error === 'network_restricted'
            ? 'Среда сайта не пропустила запрос к Google Gemini.'
            : 'Gemini пока не может ответить. Попробуйте отправить вопрос ещё раз.')
        return
      }
      setMessages(previous => [...previous, { role: 'user', text: question }, { role: 'assistant', text: data.answer }])
      setDraft('')
    } catch {
      setError('Не удалось связаться с помощником. Проверьте соединение и попробуйте ещё раз.')
    } finally {
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <>
      <button ref={launcher} type="button" aria-label={open ? 'Закрыть помощника AskMe' : 'Открыть помощника AskMe'} aria-expanded={open} aria-controls={open ? 'askme-chat' : undefined}
        onClick={() => open ? close() : setOpen(true)}
        className={`fixed right-4 bottom-20 z-50 flex size-13 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl md:bottom-6 ${focus}`}>
        {open ? <X size={22} aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}
      </button>
      {open && (
        <section id="askme-chat" aria-labelledby="askme-chat-title" onKeyDown={event => { if (event.key === 'Escape') close() }}
          className="fixed right-4 bottom-36 z-50 flex max-h-[calc(100dvh-10rem)] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl md:bottom-21">
          <header className="bg-primary px-4 py-3 text-primary-foreground">
            <h2 id="askme-chat-title" className="font-bold">Помощник AskMe</h2>
            <p className="text-sm">Gemini · цены и наличие справочные</p>
          </header>
          <div ref={log} role="log" aria-label="Сообщения" className="h-64 min-h-0 space-y-2 overflow-y-auto p-3">
            {[greeting, ...messages, ...(pending ? [{ role: 'user', text: draft }] : [])].map((message, index) => (
              <div key={index} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <p className={`max-w-[90%] rounded-xl px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap ${message.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>{message.text}</p>
              </div>
            ))}
            {pending && <p role="status" className="flex items-center gap-2 px-2 py-1 text-sm"><Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" /> Gemini готовит ответ…</p>}
            {error && <p role="alert" className="rounded-xl bg-muted px-3 py-2 text-sm">{error}</p>}
          </div>
          <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-border p-2">
            <input ref={input} aria-label="Вопрос о покупках" value={draft} onChange={event => setDraft(event.target.value)}
              maxLength={500} readOnly={pending} placeholder="Спросите о товаре…" className={`min-h-11 min-w-0 flex-1 rounded-xl bg-muted px-3 text-sm ${focus}`} />
            <button type="submit" aria-label="Отправить вопрос" disabled={!draft.trim() || pending}
              className={`flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground ${focus}`}>
              <Send size={18} aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
    </>
  )
}
