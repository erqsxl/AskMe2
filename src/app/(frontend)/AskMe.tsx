'use client';

import Image from 'next/image';
import AiAssistant from './AiAssistant';
import { STORES, CHAIN_META, CATEGORIES, STORE_AISLES, PRODUCTS, type StoreLocation, type Product } from './catalog-data';
import { MAX_QUANTITY, parseShoppingList, type ShoppingListItem } from './shopping-list';
// AskMe — Агрегатор товаров супермаркетов Алматы
import { useState, createContext, useContext, useRef, useEffect, useCallback } from 'react';
import {
  ShoppingCart, Search, X, ChevronLeft, MapPin,
  Package, Home, User, Plus, Minus, Trash2,
  Loader2, ChevronDown, ChevronUp,
  Sun, Moon, Map, Eye, EyeOff, LogOut, Edit2, Check,
  Store, Navigation, ExternalLink
} from 'lucide-react';

type User = { name: string; email: string; phone: string };
type CartItem = { product: Product; quantity: number };
type Page = 'home' | 'catalog' | 'product' | 'cart' | 'profile' | 'map';

const RU_ROWS = [
  ['й','ц','у','к','е','н','г','ш','щ','з','х','ъ'],
  ['ф','ы','в','а','п','р','о','л','д','ж','э'],
  ['я','ч','с','м','и','т','ь','б','ю'],
];

// ─── Формула Хаверсина (км) ───────────────────────────────────────────────────
function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371, r = (x: number) => x * Math.PI / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}
function fmtDist(km: number) { return km < 1 ? `${Math.round(km * 1000)} м` : `${km.toFixed(1)} км`; }

// Google Maps маршрут URL (открывает навигацию в Google Картах)
function gmapsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

// ─── Хук: геолокация пользователя ────────────────────────────────────────────
function useUserLocation() {
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!navigator.geolocation) { setError('Геолокация недоступна'); return; }
    navigator.geolocation.getCurrentPosition(
      p => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setError('Разрешите доступ к местоположению'),
      { timeout: 8000 }
    );
  }, []);
  return { loc, error };
}

// ─── AUTH CONTEXT ─────────────────────────────────────────────────────────────
type AuthResult = { user: User | null } | { error: string };
type AuthAction =
  | { action: 'login'; email: string; password: string }
  | { action: 'register'; name: string; email: string; phone: string; password: string }
  | { action: 'profile'; name: string; phone: string }
  | { action: 'logout' };
type AuthCtx = { user: User | null; restoring: boolean; submitAuth: (action: AuthAction) => Promise<string | null> };
const AuthContext = createContext<AuthCtx>({} as AuthCtx);
const useAuth = () => useContext(AuthContext);

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    // Discard the legacy plaintext credentials; never upload them.
    try {
      localStorage.removeItem('askme_users');
      localStorage.removeItem('askme_user');
    } catch {}
    fetch('/api/askme-auth', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const result: AuthResult = await response.json();
        if (!controller.signal.aborted && 'user' in result) setUser(result.user);
      })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setRestoring(false); });
    return () => controller.abort();
  }, []);
  const submitAuth = async (action: AuthAction) => {
    try {
      const response = await fetch('/api/askme-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AskMe-Auth': '1' },
        body: JSON.stringify(action),
      });
      const result: AuthResult = await response.json();
      if (action.action === 'profile' && response.status === 401) setUser(null);
      if ('error' in result) return result.error;
      if (response.ok && 'user' in result) {
        setUser(result.user);
        return null;
      }
    } catch {}
    return 'Сервис аккаунтов недоступен. Попробуйте позже.';
  };
  return <AuthContext.Provider value={{ user, restoring, submitAuth }}>{children}</AuthContext.Provider>;
}

// ─── CART CONTEXT ─────────────────────────────────────────────────────────────
type CartCtx = {
  items: CartItem[]; addItem: (p: Product) => void; removeItem: (id: string) => void;
  updateQty: (id: string, qty: number) => void; total: number; count: number;
  loading: boolean; saving: boolean; disabled: boolean; error: string; retry: (() => void) | null;
};
const CartContext = createContext<CartCtx>({} as CartCtx);
const useCart = () => useContext(CartContext);

type CartProps = { children: React.ReactNode; products: Product[]; onOpenAuth: () => void };

function CartProvider(props: CartProps) {
  const { user, restoring } = useAuth();
  const owner = user?.email;
  return <AccountCartProvider key={owner ?? ''} owner={owner} restoring={restoring} {...props} />;
}

async function requestList(owner: string, signal: AbortSignal, entries?: ShoppingListItem[]) {
  const response = await fetch('/api/askme-shopping-list', {
    cache: 'no-store',
    signal,
    method: entries === undefined ? 'GET' : 'PUT',
    headers: { 'X-AskMe-List-Owner': encodeURIComponent(owner), 'Content-Type': 'application/json' },
    body: entries === undefined ? undefined : JSON.stringify(entries),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Не удалось обновить список.');
  const items = parseShoppingList(data?.items);
  if (!items) throw new Error('Не удалось прочитать список покупок.');
  return items;
}

function AccountCartProvider({ children, products, onOpenAuth, owner, restoring }: CartProps & { owner?: string; restoring: boolean }) {
  const [entries, setEntries] = useState<ShoppingListItem[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(false);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    requestList(owner, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
      .then(list => { if (!controller.signal.aborted) setEntries(list); })
      .catch(error => {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Не удалось загрузить список.');
      });
    return () => controller.abort();
  }, [owner, attempt]);

  const unavailable = entries === null && !!owner;
  const changeQuantity = async (id: string, quantity: number) => {
    if (restoring || pending.current) return;
    if (!owner) { onOpenAuth(); return; }
    if (!entries || quantity > MAX_QUANTITY) return;
    const next = quantity <= 0
      ? entries.filter(item => item.productId !== id)
      : entries.some(item => item.productId === id)
        ? entries.map(item => item.productId === id ? { ...item, quantity } : item)
        : [...entries, { productId: id, quantity }];
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      setEntries(await requestList(owner, AbortSignal.timeout(10000), next));
    } catch (error) {
      setError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Не удалось сохранить список. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  const items = (entries ?? []).flatMap(({ productId, quantity }): CartItem[] => {
    const product = products.find(p => p.id === productId);
    return product ? [{ product, quantity }] : [];
  });
  return <CartContext.Provider value={{
    items,
    addItem: product => { void changeQuantity(product.id, ((entries ?? []).find(i => i.productId === product.id)?.quantity ?? 0) + 1); },
    updateQty: (id, qty) => { void changeQuantity(id, qty); },
    removeItem: id => { void changeQuantity(id, 0); },
    total: items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    loading: restoring || (unavailable && !error),
    saving,
    disabled: restoring || unavailable || saving,
    error,
    retry: unavailable && error ? () => { setError(''); setAttempt(previous => previous + 1); } : null,
  }}>{children}</CartContext.Provider>;
}

function CartFeedback() {
  const { error, retry } = useCart();
  if (!error) return null;
  return <div role="alert" className="mx-auto mt-4 flex max-w-5xl flex-wrap items-center gap-3 rounded-xl border border-destructive/30 px-4 py-2 text-sm text-destructive">
    <span>{error}</span>
    {retry && <button type="button" onClick={retry} className="min-h-[44px] px-2 font-semibold underline">Повторить</button>}
  </div>;
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: AuthModal
// ═══════════════════════════════════════════════════════════
function AuthModal({ onClose }: { onClose: () => void }) {
  const { submitAuth } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>('#askme-email')?.focus();
    return () => { dialog?.close(); };
  }, []);
  const upd = (k: string, v: string) => { setForm(f => ({ ...f, [k]: v })); setError(''); };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    if (mode === 'register' && form.password !== form.confirm) {
      setError('Пароли не совпадают');
      return;
    }
    setLoading(true); setError('');
    const { name, email, phone, password } = form;
    const error = await submitAuth(mode === 'login'
      ? { action: 'login', email, password }
      : { action: 'register', name, email, phone, password });
    setLoading(false);
    if (error) setError(error);
    else { dialogRef.current?.close(); onClose(); }
  };
  const field = 'min-h-[44px] w-full rounded-xl bg-muted px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground';
  const label = 'mb-1.5 block text-sm font-semibold text-muted-foreground';
  return (
    <dialog ref={dialogRef} aria-labelledby="askme-auth-title" onCancel={event => { event.preventDefault(); if (!loading) { dialogRef.current?.close(); onClose(); } }} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
        <button type="button" aria-label="Закрыть окно входа" disabled={loading} onClick={() => { dialogRef.current?.close(); onClose(); }} className="absolute right-3 top-3 grid size-[44px] place-items-center rounded-full text-muted-foreground hover:bg-muted"><X size={18} /></button>
        <div className="flex items-center gap-2 mb-6">
          <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center"><span className="text-primary-foreground font-bold text-sm">A</span></div>
          <h2 id="askme-auth-title" className="text-xl font-bold font-display">Аккаунт Ask<span className="text-primary">Me</span></h2>
        </div>
        <div className="flex bg-muted rounded-xl p-1 mb-5">
          {(['login', 'register'] as const).map(m => (
            <button key={m} type="button" aria-pressed={mode === m} disabled={loading} onClick={() => { setMode(m); setError(''); }} className={`min-h-[44px] flex-1 rounded-lg text-sm font-semibold transition-colors ${mode === m ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>{m === 'login' ? 'Войти' : 'Регистрация'}</button>
          ))}
        </div>
        <form onSubmit={submit} aria-busy={loading} className="space-y-4">
          {mode === 'register' && <div><label htmlFor="askme-name" className={label}>Имя и фамилия</label><input id="askme-name" required maxLength={100} autoComplete="name" value={form.name} onChange={e => upd('name', e.target.value)} className={field} /></div>}
          <div><label htmlFor="askme-email" className={label}>Email</label><input id="askme-email" autoFocus required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={e => upd('email', e.target.value)} placeholder="example@mail.ru" className={field} /></div>
          {mode === 'register' && <div><label htmlFor="askme-phone" className={label}>Телефон (необязательно)</label><input id="askme-phone" type="tel" maxLength={32} autoComplete="tel" value={form.phone} onChange={e => upd('phone', e.target.value)} placeholder="+7 (___) ___-__-__" className={field} /></div>}
          <div><label htmlFor="askme-password" className={label}>Пароль</label>
            <div className="relative">
              <input id="askme-password" required minLength={mode === 'register' ? 8 : undefined} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} type={showPwd ? 'text' : 'password'} value={form.password} onChange={e => upd('password', e.target.value)} placeholder={mode === 'register' ? 'Минимум 8 символов' : undefined} className={`${field} pr-12`} />
              <button type="button" aria-label={showPwd ? 'Скрыть пароль' : 'Показать пароль'} onClick={() => setShowPwd(s => !s)} className="absolute inset-y-0 right-0 grid min-w-[44px] place-items-center rounded-xl text-muted-foreground">{showPwd ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
          </div>
          {mode === 'register' && <div><label htmlFor="askme-confirm" className={label}>Повторите пароль</label><input id="askme-confirm" required maxLength={128} autoComplete="new-password" type={showPwd ? 'text' : 'password'} value={form.confirm} onChange={e => upd('confirm', e.target.value)} className={field} /></div>}
          {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-2.5 rounded-xl">{error}</div>}
          <button type="submit" disabled={loading} className="min-h-[44px] w-full rounded-2xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground enabled:hover:brightness-95 disabled:cursor-wait">
            {loading ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>
    </dialog>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: SVG-схема зала магазина
// ═══════════════════════════════════════════════════════════
function StoreMap({ chainId, highlightAisle }: { chainId: string; highlightAisle?: string }) {
  const aisles = STORE_AISLES[chainId] || [];
  const meta = CHAIN_META[chainId as keyof typeof CHAIN_META];
  const highlight = highlightAisle?.charAt(0).toUpperCase();
  const svgH = chainId === 'small' ? 290 : 308;
  return (
    <div className="bg-muted/50 rounded-2xl p-3">
      <p className={`mb-2 text-sm font-bold ${chainId === 'small' ? 'text-blue-700 dark:text-blue-300' : 'text-red-700 dark:text-red-300'}`}>
        Схема зала · {meta?.label}{highlightAisle && <span className="text-foreground font-normal ml-1">· ряд <b>{highlightAisle}</b> выделен</span>}
      </p>
      <svg viewBox={`0 0 540 ${svgH}`} className="w-full rounded-lg overflow-hidden">
        {/* Стены */}
        <rect x="8" y="8" width="524" height={svgH - 38} rx="6" fill="white" stroke="#e5e7eb" strokeWidth="2" />
        {/* Ряды */}
        {aisles.map(a => {
          const active = highlight === a.id;
          return (
            <g key={a.id}>
              <rect x={a.x} y={a.y} width={a.w} height={a.h} rx="6" fill={active ? '#15803d' : a.color} stroke={active ? '#14532d' : '#d1d5db'} strokeWidth={active ? 2.5 : 1} />
              <text x={a.x + a.w / 2} y={a.y + a.h / 2 - 6} textAnchor="middle" fontSize="20" fontWeight="bold" fill={active ? '#fff' : '#374151'}>{a.id}</text>
              {a.h > 50 && <text x={a.x + a.w / 2} y={a.y + a.h / 2 + 12} textAnchor="middle" fontSize="8" fill={active ? '#dcfce7' : '#6b7280'}>{a.label.split('—')[1]?.trim().split('/')[0]}</text>}
            </g>
          );
        })}
        {/* Кассы */}
        {[0,1,2,3,4].map(i => <rect key={i} x={20 + i * 100} y={svgH - 36} width="80" height="20" rx="3" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1" />)}
        <text x="270" y={svgH - 24} textAnchor="middle" fontSize="10" fill="#6b7280" fontWeight="500">▌▌ КАССЫ ▐▐</text>
        <text x="270" y={svgH - 4} textAnchor="middle" fontSize="10" className="fill-muted-foreground">▼ ВХОД</text>
      </svg>
      {/* Легенда */}
      <div className="mt-2 grid grid-cols-2 gap-0.5">
        {aisles.map(a => {
          const active = highlight === a.id;
          return (
            <div key={a.id} className={`flex items-center gap-1.5 text-[10px] px-1.5 py-0.5 rounded-lg ${active ? 'bg-primary/10 text-primary font-bold' : 'text-muted-foreground'}`}>
              <div className="w-2.5 h-2.5 rounded shrink-0" style={{ background: active ? '#15803d' : a.color, border: '1px solid #d1d5db' }} />
              {a.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Карта — Google Maps + 10 магазинов + схемы залов
// ═══════════════════════════════════════════════════════════
function MapPage() {
  const { loc, error: locErr } = useUserLocation();
  const [mapSrc, setMapSrc] = useState(`https://maps.google.com/maps?q=43.252,76.918&z=12&output=embed`);
  const [openFloor, setOpenFloor] = useState<string | null>(null);
  const [filterChain, setFilterChain] = useState<'all' | 'magnum' | 'small'>('all');

  // Когда геолокация получена — центрируем карту на пользователе
  useEffect(() => {
    if (loc) setMapSrc(`https://maps.google.com/maps?q=${loc.lat},${loc.lng}&z=14&output=embed`);
  }, [loc]);

  const storesWithDist = STORES.map(s => ({
    ...s, dist: loc ? haversine(loc.lat, loc.lng, s.lat, s.lng) : null,
  })).sort((a, b) => (a.dist ?? 999) - (b.dist ?? 999));

  const filtered = storesWithDist.filter(s => filterChain === 'all' || s.chainId === filterChain);

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 pb-28 md:pb-8">
      <h1 className="text-2xl font-bold mb-1 font-display">Карта магазинов</h1>
      <p className="text-muted-foreground text-sm mb-4">10 супермаркетов Алматы — Magnum и Small</p>

      {locErr && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs rounded-xl px-4 py-2.5 mb-4 flex items-center gap-2">
          <MapPin size={13} className="shrink-0" />{locErr} — расстояния недоступны
        </div>
      )}

      {/* Google Maps iframe */}
      <div className="relative rounded-2xl overflow-hidden border border-border shadow-md mb-5" style={{ height: 400 }}>
        {!loc && !locErr && (
          <div className="absolute inset-0 bg-muted/80 flex items-center justify-center gap-2 z-10 pointer-events-none">
            <Loader2 size={20} className="animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Определяю местоположение...</span>
          </div>
        )}
        <iframe
          key={mapSrc}
          src={mapSrc}
          title="Google Maps — Алматы"
          className="w-full h-full border-0"
          allowFullScreen
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>

      {/* Фильтр */}
      <div className="flex gap-2 mb-4">
        {(['all', 'magnum', 'small'] as const).map(c => (
          <button key={c} onClick={() => setFilterChain(c)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${filterChain === c ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
            {c === 'all' ? `Все (${STORES.length})` : c === 'magnum' ? `Magnum (5)` : `Small (5)`}
          </button>
        ))}
        {loc && <span className="ml-auto text-xs text-muted-foreground self-center">Сортировка: ближайший сначала</span>}
      </div>

      {/* Список магазинов */}
      <div className="space-y-3">
        {filtered.map((store, idx) => {
          const isNearest = loc && idx === 0 && filterChain === 'all';
          const floorOpen = openFloor === store.id;
          return (
            <div key={store.id} className="bg-card border border-border rounded-2xl overflow-hidden">
              <div className="flex items-start gap-3 p-4">
                {/* Цветная буква */}
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-base shrink-0 mt-0.5" style={{ backgroundColor: store.color }}>
                  {store.chainId === 'magnum' ? 'M' : 'S'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm">{store.name}</span>
                    {isNearest && <span className="text-[10px] bg-primary/10 text-primary font-bold px-2 py-0.5 rounded-full">Ближайший</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{store.address}</p>
                  <p className="text-xs text-muted-foreground">⏰ {store.hours} · 📞 {store.phone}</p>
                  {store.dist !== null && (
                    <p className="text-xs font-bold text-primary mt-1">📍 {fmtDist(store.dist)} от вас</p>
                  )}
                </div>
                {/* Кнопки */}
                <div className="flex flex-col gap-1.5 shrink-0">
                  <a href={gmapsUrl(store.lat, store.lng)} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] bg-primary text-primary-foreground px-2.5 py-1.5 rounded-xl font-semibold hover:opacity-90 whitespace-nowrap">
                    <Navigation size={11} /> Маршрут
                  </a>
                  <button onClick={() => setOpenFloor(floorOpen ? null : store.id)}
                    className="flex items-center gap-1 text-[11px] border border-border text-muted-foreground px-2.5 py-1.5 rounded-xl font-semibold hover:text-foreground whitespace-nowrap">
                    <Store size={11} /> {floorOpen ? 'Скрыть' : 'Схема зала'}
                  </button>
                </div>
              </div>
              {/* Схема зала этого магазина */}
              {floorOpen && (
                <div className="border-t border-border p-4">
                  <StoreMap chainId={store.chainId} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: OnScreenKeyboard
// ═══════════════════════════════════════════════════════════
function OnScreenKeyboard({ onKey, onDelete, onClose }: { onKey: (k: string) => void; onDelete: () => void; onClose: () => void }) {
  return (
    <div className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-2xl shadow-2xl p-3 z-50">
      <div className="flex justify-between items-center mb-2">
        <span className="text-xs text-muted-foreground font-medium">Русская клавиатура</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={14} /></button>
      </div>
      {RU_ROWS.map((row, ri) => (
        <div key={ri} className="flex justify-center gap-1 mb-1">
          {row.map(k => <button key={k} onMouseDown={e => { e.preventDefault(); onKey(k); }} className="w-8 h-9 bg-muted hover:bg-primary hover:text-primary-foreground rounded-lg text-sm font-medium transition-colors select-none">{k}</button>)}
        </div>
      ))}
      <div className="flex justify-center gap-2 mt-1">
        <button onMouseDown={e => { e.preventDefault(); onKey(' '); }} className="flex-1 max-w-xs h-9 bg-muted hover:bg-primary hover:text-primary-foreground rounded-lg text-sm transition-colors">Пробел</button>
        <button onMouseDown={e => { e.preventDefault(); onDelete(); }} className="w-16 h-9 bg-muted hover:bg-destructive hover:text-destructive-foreground rounded-lg text-sm transition-colors">⌫</button>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: SearchBar
// ═══════════════════════════════════════════════════════════
function SearchBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [showKb, setShowKb] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setShowKb(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <div className="flex items-center gap-3 bg-card border border-border rounded-2xl px-4 py-3.5 shadow-sm focus-within:ring-2 focus-within:ring-primary/30 focus-within:border-primary/40 transition-all">
        <Search size={18} className="text-muted-foreground shrink-0" />
        <input type="text" placeholder="Поиск товаров во всех магазинах Алматы..." value={value} onChange={e => onChange(e.target.value)} className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground" />
        {value && <button onClick={() => onChange('')} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>}
        <button onClick={() => setShowKb(s => !s)} className={`text-xs font-semibold border rounded-lg px-2 py-1 shrink-0 transition-colors ${showKb ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-primary'}`}>RU</button>
      </div>
      {showKb && <OnScreenKeyboard onKey={k => onChange(value + k)} onDelete={() => onChange(value.slice(0, -1))} onClose={() => setShowKb(false)} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: Navbar
// ═══════════════════════════════════════════════════════════
function Navbar({ page, onNav, isDark, onToggle, onOpenAuth }: { page: Page; onNav: (p: Page) => void; isDark: boolean; onToggle: () => void; onOpenAuth: () => void }) {
  const { count } = useCart(); const { user, restoring } = useAuth();
  return (
    <nav className="bg-card border-b border-border sticky top-0 z-40 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 h-14 flex items-center gap-2">
        <button onClick={() => onNav('home')} className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center"><span className="text-primary-foreground font-bold text-sm">A</span></div>
          <span className="text-xl font-bold hidden sm:block font-display">Ask<span className="text-primary">Me</span></span>
        </button>
        <div className="hidden md:flex items-center gap-1 ml-2">
          {([['home','Главная'],['catalog','Каталог'],['map','Карта']] as [Page,string][]).map(([p,l]) => (
            <button key={p} onClick={() => onNav(p)} className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${page === p ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}>{l}</button>
          ))}
        </div>
        <div className="flex-1" />
        <div className="hidden sm:flex items-center gap-1 text-xs text-muted-foreground"><MapPin size={11} className="text-primary" />Алматы</div>
        <button onClick={onToggle} aria-label="Тёмная тема" aria-pressed={isDark} className="grid size-[44px] place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted">{isDark ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button onClick={() => onNav('cart')} className="relative p-2 rounded-lg hover:bg-muted transition-colors">
          <ShoppingCart size={20} />
          {count > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 bg-primary text-primary-foreground rounded-full text-[10px] flex items-center justify-center font-bold">{count > 9 ? '9+' : count}</span>}
        </button>
        <button disabled={restoring} aria-label={user ? 'Профиль' : 'Войти или зарегистрироваться'} onClick={() => user ? onNav('profile') : onOpenAuth()} className={`grid size-[44px] place-items-center rounded-lg transition-colors ${page === 'profile' ? 'bg-primary/10 text-primary' : 'hover:bg-muted text-muted-foreground'}`}><User size={20} /></button>
      </div>
    </nav>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: Footer
// ═══════════════════════════════════════════════════════════
function Footer() {
  return (
    <footer className="bg-card border-t border-border mt-16">
      <div className="max-w-7xl mx-auto px-4 py-10">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-8">
          <div>
            <div className="flex items-center gap-2 mb-3"><div className="w-7 h-7 bg-primary rounded-lg flex items-center justify-center"><span className="text-primary-foreground font-bold text-xs">A</span></div><span className="font-bold font-display">AskMe</span></div>
            <p className="text-xs text-muted-foreground leading-relaxed">Агрегатор товаров супермаркетов Алматы. Сравнивайте цены и наличие — 10 магазинов.</p>
          </div>
          <div>
            <h4 className="text-sm font-semibold mb-3">Магазины-партнёры</h4>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1"><span className="w-2 h-2 rounded-full bg-red-600 inline-block" />Magnum Cash&amp;Carry · 5 точек</p>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />Small · 5 точек</p>
          </div>
          <div>
            <h4 className="text-sm font-semibold mb-3">Контакты</h4>
            <p className="text-xs text-muted-foreground">г. Алматы, Казахстан</p>
            <p className="text-xs text-muted-foreground mt-1">info@askme.kz</p>
          </div>
        </div>
        <div className="border-t border-border mt-8 pt-4 text-xs text-muted-foreground text-center">© 2024 AskMe · Цены носят справочный характер</div>
      </div>
    </footer>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: ProductCard
// ═══════════════════════════════════════════════════════════
function unsplashImageLoader({ src, width, quality }: { src: string; width: number; quality?: number }) {
  const url = new URL(src);
  url.searchParams.set('w', String(width));
  url.searchParams.set('h', String(Math.round(width * 3 / 4)));
  if (quality !== undefined) url.searchParams.set('q', String(quality));
  return url.href;
}

function ProductImage({ product, className }: { product: Product; className: string }) {
  const [failed, setFailed] = useState(false);
  return failed || !product.image
    ? <div role="img" aria-label={`Нет фото: ${product.name}`} className={`flex items-center justify-center bg-muted text-muted-foreground ${className}`}><Package size={24} aria-hidden="true" /></div>
    : <Image loader={unsplashImageLoader} src={product.image} alt={product.name} width={480} height={360} onError={() => setFailed(true)} className={className} />;
}

function hasPrice(product: Product) {
  return !product.offers || product.offers.some(offer => offer.inStock);
}

function ProductCard({ product, onProductClick }: { product: Product; onProductClick: (id: string) => void }) {
  const { addItem, items, disabled } = useCart();
  const inCart = items.find(i => i.product.id === product.id);
  const cat = CATEGORIES.find(c => c.id === product.category);
  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden hover:shadow-lg motion-safe:transition-shadow group flex flex-col">
      <div className="cursor-pointer" onClick={() => onProductClick(product.id)}>
        <div className="aspect-[4/3] overflow-hidden bg-muted">
          <ProductImage product={product} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
        </div>
        <div className="p-3 pb-2">
          <p className="text-[10px] text-muted-foreground mb-1 font-medium">{cat?.icon} {cat?.label}</p>
          <h3 className="text-sm font-semibold line-clamp-2 leading-snug mb-2">{product.name}</h3>
          <div className="flex items-center justify-between">
            <span className="text-base font-bold text-primary">{hasPrice(product) ? `${product.offers ? 'от ' : ''}${product.price.toLocaleString('ru-RU')} ₸` : 'Нет в наличии'}</span>
            <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Store size={10} />{product.offers ? `${product.offers.length} филиала` : `${product.storeAvailability.length} сети`}</span>
          </div>
        </div>
      </div>
      <div className="px-3 pb-3 mt-auto">
        <button disabled={disabled || !hasPrice(product) || inCart?.quantity === MAX_QUANTITY} onClick={() => addItem(product)} className={`min-h-[44px] w-full py-2 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:bg-muted disabled:text-muted-foreground ${inCart ? 'bg-primary/10 text-primary border border-primary/25' : 'bg-primary text-primary-foreground hover:opacity-90'}`}>
          {inCart ? `В списке (${inCart.quantity})` : '+ В список'}
        </button>
      </div>
    </div>
  );
}

function ProductGrid({ products, onProductClick, title }: { products: Product[]; onProductClick: (id: string) => void; title?: string }) {
  return (
    <div>
      {title && <h2 className="text-xl font-bold mb-4 font-display">{title}</h2>}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
        {products.map(p => <ProductCard key={p.id} product={p} onProductClick={onProductClick} />)}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: AI Ассистент
// ═══════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════
// КОМПОНЕНТ: Layout
// ═══════════════════════════════════════════════════════════
function Layout({ children, page, onNav, isDark, onToggle, onOpenAuth }: { children: React.ReactNode; page: Page; onNav: (p: Page) => void; isDark: boolean; onToggle: () => void; onOpenAuth: () => void }) {
  const { count } = useCart(); const { user, restoring } = useAuth();
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar page={page} onNav={onNav} isDark={isDark} onToggle={onToggle} onOpenAuth={onOpenAuth} />
      <main className="flex-1">{children}</main>
      <Footer />
      <AiAssistant />
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-card border-t border-border z-30">
        <div className="flex">
          {([['home','Главная',Home],['catalog','Каталог',Package],['map','Карта',Map],['cart','Список',ShoppingCart],['profile','Профиль',User]] as [Page,string,any][]).map(([p,l,Icon]) => (
            <button key={p} disabled={p === 'profile' && restoring} onClick={() => p === 'profile' && !user ? onOpenAuth() : onNav(p)}
              className={`flex-1 flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium transition-colors relative ${page === p ? 'text-primary' : 'text-muted-foreground'}`}>
              <div className="relative"><Icon size={19} />{p === 'cart' && count > 0 && <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-primary text-primary-foreground rounded-full text-[9px] flex items-center justify-center font-bold">{count}</span>}</div>
              {l}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Главная
// ═══════════════════════════════════════════════════════════
function HomePage({ products, sqlite, onProductClick }: { products: Product[]; sqlite: boolean; onProductClick: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [activeChain, setActiveChain] = useState<string | null>(null);
  const filtered = products.filter(p => {
    const ms = !search || p.name.toLowerCase().includes(search.toLowerCase());
    const mc = !activeCat || p.category === activeCat;
    const mch = !activeChain || (p.offers
      ? p.offers.some(offer => offer.name.toLowerCase() === activeChain && offer.inStock)
      : p.storeAvailability.some(s => s.chainId === activeChain));
    return ms && mc && mch;
  });
  return (
    <div className="max-w-7xl mx-auto px-4 py-6 pb-28 md:pb-8">
      <div className="mb-8">
        <h1 className="text-3xl md:text-5xl font-bold mb-3 leading-tight font-display">
          Все супермаркеты<br /><span className="text-primary">Алматы</span> в одном месте
        </h1>
        <p className="text-muted-foreground mb-6 text-sm max-w-xl">{sqlite ? 'Сравнивайте учебные цены Magnum и Small из локальной базы.' : 'Находите товары в Magnum и Small — 10 магазинов, схемы залов, точные адреса.'}</p>
        <SearchBar value={search} onChange={setSearch} />
      </div>
      {/* Фильтр по сетям */}
      <div className="flex gap-2 mb-5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        <button onClick={() => setActiveChain(null)} className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${!activeChain ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>Все сети</button>
        {(['magnum','small'] as const).map(c => (
          <button key={c} onClick={() => setActiveChain(activeChain === c ? null : c)}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${activeChain === c ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: CHAIN_META[c].color }} />{CHAIN_META[c].label}
          </button>
        ))}
      </div>
      {/* Категории */}
      <div className="grid grid-cols-4 md:grid-cols-8 gap-2 mb-8">
        {CATEGORIES.filter(cat => !sqlite || products.some(product => product.category === cat.id)).map(cat => (
          <button key={cat.id} onClick={() => setActiveCat(activeCat === cat.id ? null : cat.id)}
            aria-pressed={activeCat === cat.id}
            className={`flex flex-col items-center gap-1 rounded-2xl border bg-(--category-bg) p-2 text-foreground ${activeCat === cat.id ? 'border-primary ring-1 ring-primary/30 dark:bg-primary/15' : 'border-border hover:border-primary/30 dark:bg-card'}`}
            style={{ '--category-bg': activeCat === cat.id ? cat.bg : cat.bg + '80' } as React.CSSProperties}>
            <span className="text-2xl">{cat.icon}</span>
            <span className="text-[10px] md:text-xs font-medium leading-tight text-center">{cat.label}</span>
          </button>
        ))}
      </div>
      {filtered.length > 0
        ? <ProductGrid products={filtered} onProductClick={onProductClick} title={`${activeCat ? CATEGORIES.find(c => c.id === activeCat)?.label : 'Все товары'} · ${filtered.length}`} />
        : <div className="text-center py-20 text-muted-foreground"><Package size={44} className="mx-auto mb-4 opacity-20" /><p className="font-semibold text-foreground">Товары не найдены</p><p className="text-sm mt-1">Попробуйте изменить фильтры</p></div>
      }
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Каталог
// ═══════════════════════════════════════════════════════════
function CatalogPage({ products, onProductClick }: { products: Product[]; onProductClick: (id: string) => void }) {
  return (
    <div className="max-w-7xl mx-auto px-4 py-6 pb-28 md:pb-8">
      <h1 className="text-3xl font-bold mb-8 font-display">Каталог товаров</h1>
      <div className="space-y-12">
        {[...CATEGORIES, { id: 'other', label: 'Другие товары', icon: '', bg: '#e8edf2' }].map(cat => { const prods = products.filter(p => p.category === cat.id); if (!prods.length) return null; return (
          <section key={cat.id}>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-2xl flex items-center justify-center text-xl" style={{ backgroundColor: cat.bg }}>{cat.icon}</div>
              <h2 className="text-xl font-bold font-display">{cat.label}</h2>
              <span className="text-sm text-muted-foreground">({prods.length})</span>
            </div>
            <ProductGrid products={prods} onProductClick={onProductClick} />
          </section>
        ); })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Детальная страница товара
// Показывает все точки каждой сети с расстоянием и схемой зала
// ═══════════════════════════════════════════════════════════
function ProductDetailPage({ product, onBack, onNav }: { product: Product | undefined; onBack: () => void; onNav: (p: Page) => void }) {
  const { addItem, items, disabled } = useCart();
  const { loc } = useUserLocation();
  const [openMapChain, setOpenMapChain] = useState<string | null>(null);
  const [expandedChain, setExpandedChain] = useState<string | null>(null);

  if (!product) return null;
  const inCart = items.find(i => i.product.id === product.id);
  const cat = CATEGORIES.find(c => c.id === product.category);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 pb-28 md:pb-8">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"><ChevronLeft size={16} /> Назад</button>
      <div className="grid md:grid-cols-2 gap-8 mb-8">
        <div className="aspect-square rounded-3xl overflow-hidden bg-muted shadow-sm">
          <ProductImage product={product} className="w-full h-full object-cover" />
        </div>
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-7 h-7 rounded-xl flex items-center justify-center text-sm" style={{ backgroundColor: cat?.bg }}>{cat?.icon}</span>
            <span className="text-sm text-muted-foreground">{cat?.label}</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold mb-3 leading-tight font-display">{product.name}</h1>
          <p className="text-muted-foreground text-sm mb-5 leading-relaxed">{product.description}</p>
          <div className="text-4xl font-bold text-primary mb-6">{hasPrice(product) ? `${product.offers ? 'от ' : ''}${product.price.toLocaleString('ru-RU')} ₸` : 'Нет в наличии'}</div>

          {product.offers && (
            <section className="mb-6" aria-labelledby="sqlite-offers">
              <h2 id="sqlite-offers" className="mb-3 text-base font-semibold">Цены по филиалам · SQLite</h2>
              {product.offers.length === 0 && <p className="text-sm">Предложений пока нет.</p>}
              <ul className="space-y-2">
                {product.offers.map(offer => (
                  <li key={offer.branchId} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-3 text-sm">
                    <div><strong>{offer.name}</strong><p className="text-muted-foreground">{offer.address}</p></div>
                    <div><strong>{offer.price.toLocaleString('ru-RU')} ₸</strong><p>{offer.inStock ? 'В наличии' : 'Нет в наличии'}</p></div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Наличие по сетям — каждая сеть отдельно с раскрытием точек и схемой */}
          {!product.offers && <div className="mb-6">
            <h3 className="text-sm font-semibold mb-3">Где купить</h3>
            <div className="space-y-3">
              {product.storeAvailability.map(({ chainId, aisle }) => {
                const meta = CHAIN_META[chainId as keyof typeof CHAIN_META];
                const chainStores = STORES.filter(s => s.chainId === chainId);
                const withDist = chainStores.map(s => ({ ...s, dist: loc ? haversine(loc.lat, loc.lng, s.lat, s.lng) : null })).sort((a, b) => (a.dist ?? 999) - (b.dist ?? 999));
                const nearest = withDist[0];
                const mapOpen = openMapChain === chainId;
                const expanded = expandedChain === chainId;
                return (
                  <div key={chainId} className="border border-border rounded-2xl overflow-hidden">
                    {/* Заголовок сети */}
                    <div className="flex items-start gap-3 p-3.5">
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0" style={{ backgroundColor: meta?.color }}>
                        {chainId === 'magnum' ? 'M' : 'S'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm">{meta?.label} · {chainStores.length} точки</p>
                        {nearest && <p className="text-xs text-muted-foreground mt-0.5">{nearest.address}</p>}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className="text-[11px] bg-primary/10 text-primary font-bold px-2 py-0.5 rounded-full flex items-center gap-1"><MapPin size={9} /> Ряд {aisle}</span>
                          <span className="text-[11px] bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full">В наличии</span>
                          {nearest?.dist !== null && nearest?.dist !== undefined && (
                            <span className="text-[11px] text-primary font-semibold">📍 {fmtDist(nearest.dist)} (ближайший)</span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        <button onClick={() => setOpenMapChain(mapOpen ? null : chainId)} className="text-[11px] text-primary font-semibold hover:underline whitespace-nowrap">{mapOpen ? 'Скрыть схему' : 'Схема зала'}</button>
                        <button onClick={() => setExpandedChain(expanded ? null : chainId)} className="text-[11px] text-muted-foreground hover:text-foreground font-medium flex items-center gap-0.5">
                          {expanded ? <><ChevronUp size={12}/> Скрыть</> : <><ChevronDown size={12}/> Все адреса</>}
                        </button>
                      </div>
                    </div>

                    {/* Схема зала */}
                    {mapOpen && <div className="border-t border-border p-3"><StoreMap chainId={chainId} highlightAisle={aisle} /></div>}

                    {/* Список всех точек этой сети */}
                    {expanded && (
                      <div className="border-t border-border divide-y divide-border">
                        {withDist.map((s, i) => (
                          <div key={s.id} className="flex items-center gap-3 px-3.5 py-2.5">
                            {i === 0 && nearest?.dist !== null && <span className="text-[10px] bg-primary/10 text-primary font-bold px-1.5 py-0.5 rounded-full shrink-0">Ближайший</span>}
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-semibold">{s.address}</p>
                              <p className="text-[11px] text-muted-foreground">⏰ {s.hours}{s.dist !== null ? ` · 📍 ${fmtDist(s.dist)}` : ''}</p>
                            </div>
                            <a href={gmapsUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer"
                              className="shrink-0 flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline">
                              <Navigation size={10} /> Маршрут
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>}

          {/* В список / корзину */}
          <div className="flex gap-3">
            <button disabled={disabled || !hasPrice(product) || inCart?.quantity === MAX_QUANTITY} onClick={() => addItem(product)} className={`min-h-[44px] flex-1 py-3.5 rounded-2xl font-bold transition-all active:scale-95 disabled:bg-muted disabled:text-muted-foreground ${inCart ? 'bg-primary/10 text-primary border border-primary/25' : 'bg-primary text-primary-foreground hover:opacity-90'}`}>
              {inCart ? `В списке (${inCart.quantity}) ✓` : 'Добавить в список'}
            </button>
            {inCart && <button onClick={() => onNav('cart')} className="px-5 py-3.5 rounded-2xl border border-border hover:bg-muted font-medium transition-colors">Мой список</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Список покупок (не корзина — просто список)
// ═══════════════════════════════════════════════════════════
function CartPage({ onBack, onNav, onOpenAuth }: { onBack: () => void; onNav: (p: Page) => void; onOpenAuth: () => void }) {
  const { items, removeItem, updateQty, total, loading, saving, disabled, retry } = useCart();
  const { user } = useAuth();
  if (loading || retry) {
    return <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-2xl font-bold font-display">Список покупок</h1>
      {loading && <p role="status" className="mt-3 text-sm text-muted-foreground">Загружаем ваш список…</p>}
    </div>;
  }
  if (!items.length) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-6 pb-28 md:pb-8">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"><ChevronLeft size={16} /> Назад</button>
        <div className="text-center py-24">
          <ShoppingCart size={52} className="mx-auto mb-5 text-muted-foreground opacity-20" />
          <h2 className="text-2xl font-bold mb-2 font-display">Список пуст</h2>
          <p className="text-muted-foreground text-sm mb-8">{user ? 'Добавляйте товары, чтобы не забыть что купить' : 'Войдите в аккаунт, чтобы увидеть и сохранить свой список покупок.'}</p>
          <button onClick={user ? () => onNav('home') : onOpenAuth} className="min-h-[44px] bg-primary text-primary-foreground px-8 py-3 rounded-2xl font-bold hover:opacity-90">{user ? 'К товарам' : 'Войти в аккаунт'}</button>
        </div>
      </div>
    );
  }
  return (
    <div aria-busy={saving} className="max-w-3xl mx-auto px-4 py-6 pb-28 md:pb-8">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"><ChevronLeft size={16} /> Назад</button>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold font-display">Список покупок</h1>
        <span className="text-sm text-muted-foreground">{items.length} {items.length === 1 ? 'товар' : 'товара'}</span>
      </div>
      <div className="space-y-2.5 mb-6">
        {items.map(({ product, quantity }) => (
          <div key={product.id} className="flex flex-wrap items-center gap-3 bg-card border border-border rounded-2xl p-3 sm:flex-nowrap">
            <ProductImage product={product} className="w-14 h-14 rounded-xl object-cover bg-muted shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold line-clamp-2 leading-snug">{product.name}</p>
              <p className="text-primary font-bold text-sm mt-0.5">{(product.price * quantity).toLocaleString('ru-RU')} ₸</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button type="button" aria-label={`Уменьшить количество: ${product.name}`} disabled={disabled} onClick={() => updateQty(product.id, quantity - 1)} className="grid size-[44px] place-items-center rounded-full bg-muted enabled:hover:bg-primary enabled:hover:text-primary-foreground"><Minus size={13} /></button>
              <span className="w-6 text-center text-sm font-bold">{quantity}</span>
              <button type="button" aria-label={`Увеличить количество: ${product.name}`} disabled={disabled || quantity === MAX_QUANTITY} onClick={() => updateQty(product.id, quantity + 1)} className="grid size-[44px] place-items-center rounded-full bg-muted enabled:hover:bg-primary enabled:hover:text-primary-foreground"><Plus size={13} /></button>
              <button type="button" aria-label={`Удалить из списка: ${product.name}`} disabled={disabled} onClick={() => removeItem(product.id)} className="grid size-[44px] place-items-center rounded-full enabled:hover:bg-destructive/10 enabled:hover:text-destructive"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
      </div>
      {/* Итого — без кнопки оформить, только сумма для ориентира */}
      <div className="bg-card border border-border rounded-2xl p-4">
        <div className="flex justify-between text-sm text-muted-foreground mb-2">
          <span>Позиций:</span><span>{items.reduce((s, i) => s + i.quantity, 0)} шт.</span>
        </div>
        <div className="flex justify-between text-xl font-bold border-t border-border pt-3">
          <span>Ориентировочно:</span><span className="text-primary">~{total.toLocaleString('ru-RU')} ₸</span>
        </div>
        <p className="text-xs text-muted-foreground mt-2 text-center">Возьмите список с собой в магазин 🛒</p>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// СТРАНИЦА: Профиль
// ═══════════════════════════════════════════════════════════
function ProfilePage({ onOpenAuth }: { onOpenAuth: () => void }) {
  const { user, submitAuth } = useAuth();
  const { saving } = useCart();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', phone: '' });
  useEffect(() => { if (user) setForm({ name: user.name, phone: user.phone || '' }); }, [user]);
  const perform = async (action: AuthAction) => {
    if (pending) return;
    setPending(true);
    setError('');
    const error = await submitAuth(action);
    setPending(false);
    if (error) setError(error);
    else setEditing(false);
  };
  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center">
        <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mx-auto mb-6"><User size={36} className="text-muted-foreground opacity-30" /></div>
        <h1 className="text-2xl font-bold mb-2 font-display">Войдите в аккаунт</h1>
        <p className="text-muted-foreground text-sm mb-8">Создайте аккаунт или войдите, чтобы управлять профилем</p>
        {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
        <button onClick={onOpenAuth} className="w-full bg-primary text-primary-foreground py-3.5 rounded-2xl font-bold hover:opacity-90">Войти или зарегистрироваться</button>
      </div>
    );
  }
  return (
    <div className="max-w-lg mx-auto px-4 py-6 pb-28 md:pb-8">
      <h1 className="text-2xl font-bold mb-6 font-display">Профиль</h1>
      <div className="bg-primary rounded-3xl p-5 mb-4 text-primary-foreground">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white/20 flex items-center justify-center text-3xl font-bold shrink-0">{user.name.charAt(0).toUpperCase()}</div>
          <div className="min-w-0 wrap-anywhere"><h2 className="text-xl font-bold">{user.name}</h2><p className="text-sm">{user.email}</p>{user.phone && <p className="text-sm">{user.phone}</p>}</div>
        </div>
      </div>
      <form onSubmit={event => { event.preventDefault(); if (editing) void perform({ action: 'profile', ...form }); }} className="bg-card border border-border rounded-2xl p-4 mb-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-semibold">Личные данные</h3>
          {editing ? <button key="save" type="submit" disabled={pending} className="flex min-h-[44px] items-center gap-1.5 text-sm text-primary font-semibold"><Check size={14} /> {pending ? 'Сохранение…' : 'Сохранить'}</button> : <button key="edit" type="button" disabled={pending} onClick={() => setEditing(true)} className="flex min-h-[44px] items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><Edit2 size={14} /> Изменить</button>}
        </div>
        <div className="space-y-4">
          <div><label htmlFor={editing ? 'profile-name' : undefined} className="text-sm text-muted-foreground font-medium mb-1 block">Имя</label>{editing ? <input id="profile-name" autoComplete="name" required maxLength={100} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="min-h-[44px] w-full rounded-xl bg-muted px-3 text-sm text-foreground" /> : <p className="wrap-anywhere text-sm font-medium">{user.name}</p>}</div>
          <div><p className="text-sm text-muted-foreground font-medium mb-1">Email</p><p className="wrap-anywhere text-sm text-muted-foreground">{user.email}</p></div>
          <div><label htmlFor={editing ? 'profile-phone' : undefined} className="text-sm text-muted-foreground font-medium mb-1 block">Телефон</label>{editing ? <input id="profile-phone" type="tel" autoComplete="tel" maxLength={32} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="+7 (___) ___-__-__" className="min-h-[44px] w-full rounded-xl bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground" /> : <p className="text-sm text-muted-foreground">{user.phone || 'Не указан'}</p>}</div>
        </div>
      </form>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      <button disabled={pending || saving} onClick={() => void perform({ action: 'logout' })} className="min-h-[44px] w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl border border-destructive/30 text-destructive hover:bg-destructive/5 transition-colors text-sm font-bold">
        <LogOut size={16} /> Выйти из аккаунта
      </button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// ROOT
// ═══════════════════════════════════════════════════════════
export default function App({ products: suppliedProducts, sqlite = false, catalogUnavailable = false }: { products: Product[]; sqlite?: boolean; catalogUnavailable?: boolean }) {
  // Fast Refresh can reuse props from before the server supplied the catalog.
  const hasCatalog = Array.isArray(suppliedProducts);
  const products = hasCatalog ? suppliedProducts : sqlite ? [] : PRODUCTS;
  const showCatalogError = catalogUnavailable || (sqlite && !hasCatalog);
  const [page, setPage] = useState<Page>('home');
  const [productId, setProductId] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    return () => { document.documentElement.classList.remove('dark'); };
  }, [isDark]);
  const onNav = (p: Page) => { setPage(p); if (p !== 'product') setProductId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const onProductClick = (id: string) => { setProductId(id); setPage('product'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  return (
    <AuthProvider>
      <CartProvider products={products} onOpenAuth={() => setAuthOpen(true)}>
        <Layout page={page} onNav={onNav} isDark={isDark} onToggle={() => setIsDark(d => !d)} onOpenAuth={() => setAuthOpen(true)}>
          <CartFeedback />
          {sqlite && <div role={showCatalogError ? 'alert' : undefined} className="mx-auto max-w-7xl px-4 pt-4 text-sm font-semibold text-foreground">
            {showCatalogError ? 'SQLite недоступна. Запустите node local-sqlite/server.mjs и обновите страницу.' : 'Учебный каталог: цены и наличие из локальной SQLite.'}
          </div>}
          {page === 'home'    && <HomePage products={products} sqlite={sqlite} onProductClick={onProductClick} />}
          {page === 'catalog' && <CatalogPage products={products} onProductClick={onProductClick} />}
          {page === 'map'     && <MapPage />}
          {page === 'product' && productId && <ProductDetailPage product={products.find(product => product.id === productId)} onBack={() => setPage('home')} onNav={onNav} />}
          {page === 'cart'    && <CartPage onBack={() => setPage('home')} onNav={onNav} onOpenAuth={() => setAuthOpen(true)} />}
          {page === 'profile' && <ProfilePage onOpenAuth={() => setAuthOpen(true)} />}
        </Layout>
      </CartProvider>
      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
    </AuthProvider>
  );
}
