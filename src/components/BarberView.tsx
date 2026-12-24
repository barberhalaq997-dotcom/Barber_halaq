import React, { useEffect, useMemo, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { ArrowRight, Loader2, LogOut, Minus, Plus, Settings } from 'lucide-react';
import {
  EVERY_HOUR,
  buildDaysFromToday,
  formatDayKeyLabel,
  formatWorkingRangeSubtitle,
  getBaghdadTodayKey,
  hourLabel,
} from '../lib/baghdadTime';
import {
  BookingRuleError,
  cancelBookingTransaction,
  saveShopConfig,
} from '../lib/bookingService';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from '../lib/firebase';
import {
  BARBER_EMAIL,
  Booking,
  DEFAULT_SHOP_CONFIG,
  FIELD_LIMITS,
  ShopConfig,
} from '../lib/types';
import { PWAInstallButton } from './PWAInstallButton';

interface BarberViewProps {
  authReady: boolean;
  user: User | null;
}

function normalizeShop(raw?: Partial<ShopConfig>): ShopConfig {
  return {
    shopName: typeof raw?.shopName === 'string' ? raw.shopName : DEFAULT_SHOP_CONFIG.shopName,
    shopAddr: typeof raw?.shopAddr === 'string' ? raw.shopAddr : DEFAULT_SHOP_CONFIG.shopAddr,
    shopPhone: typeof raw?.shopPhone === 'string' ? raw.shopPhone : DEFAULT_SHOP_CONFIG.shopPhone,
    bookableDays:
      typeof raw?.bookableDays === 'number'
        ? Math.min(FIELD_LIMITS.bookableDaysMax, Math.max(FIELD_LIMITS.bookableDaysMin, raw.bookableDays))
        : DEFAULT_SHOP_CONFIG.bookableDays,
    capacity:
      typeof raw?.capacity === 'number'
        ? Math.min(FIELD_LIMITS.capacityMax, Math.max(FIELD_LIMITS.capacityMin, raw.capacity))
        : DEFAULT_SHOP_CONFIG.capacity,
    workingHours: Array.isArray(raw?.workingHours)
      ? raw.workingHours.filter((h) => EVERY_HOUR.includes(h)).sort((a, b) => a - b)
      : DEFAULT_SHOP_CONFIG.workingHours,
    closedDays: Array.isArray(raw?.closedDays) ? raw.closedDays : [],
  };
}

export const BarberView: React.FC<BarberViewProps> = ({ authReady, user }) => {
  const [shop, setShop] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingsLoaded, setBookingsLoaded] = useState(false);
  const [selectedDay, setSelectedDay] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [infoDraft, setInfoDraft] = useState({ shopName: '', shopAddr: '', shopPhone: '' });
  const [infoInitialized, setInfoInitialized] = useState(false);
  const [msg, setMsg] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isAuthorizedBarber = Boolean(
    user && !user.isAnonymous && user.email === BARBER_EMAIL && user.emailVerified
  );
  const isWrongAccount = Boolean(
    user && !user.isAnonymous && (user.email !== BARBER_EMAIL || !user.emailVerified)
  );

  // Listen to shop config when signed in as barber
  useEffect(() => {
    if (!authReady || !isAuthorizedBarber) return;
    const path = 'config/shop';
    const unsubscribe = onSnapshot(
      doc(db, 'config', 'shop'),
      (snap) => {
        const next = snap.exists() ? normalizeShop(snap.data() as Partial<ShopConfig>) : DEFAULT_SHOP_CONFIG;
        setShop(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
    return unsubscribe;
  }, [authReady, isAuthorizedBarber]);

  const todayKey = useMemo(() => getBaghdadTodayKey(new Date(nowMs)), [Math.floor(nowMs / 60_000)]);

  // Listen to live bookings from today onward (barber-only rule)
  useEffect(() => {
    if (!authReady || !isAuthorizedBarber) {
      setBookings([]);
      setBookingsLoaded(false);
      return;
    }
    const path = 'bookings';
    const q = query(
      collection(db, path),
      where('day', '>=', todayKey),
      orderBy('day', 'asc'),
      limit(200)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Booking[] = [];
        snap.forEach((docSnap) => {
          list.push(docSnap.data() as Booking);
        });
        setBookings(list);
        setBookingsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [authReady, isAuthorizedBarber, todayKey]);

  const baseDays = useMemo(() => buildDaysFromToday(5, new Date(nowMs)), [Math.floor(nowMs / 60_000)]);

  const shownDays = useMemo(() => {
    const map = new Map<string, { key: string; label: string }>();
    baseDays.forEach((d, i) => {
      if (i <= shop.bookableDays || bookings.some((b) => b.day === d.key)) {
        map.set(d.key, { key: d.key, label: d.label });
      }
    });
    bookings.forEach((b) => {
      if (!map.has(b.day)) {
        map.set(b.day, { key: b.day, label: formatDayKeyLabel(b.day, new Date(nowMs)) });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [baseDays, shop.bookableDays, bookings, nowMs]);

  useEffect(() => {
    if (!shownDays.length) return;
    if (!selectedDay || !shownDays.some((d) => d.key === selectedDay)) {
      setSelectedDay(todayKey);
    }
  }, [shownDays, selectedDay, todayKey]);

  // Initialize shop text draft when opening settings
  useEffect(() => {
    if (settingsOpen && !infoInitialized) {
      setInfoDraft({
        shopName: shop.shopName,
        shopAddr: shop.shopAddr,
        shopPhone: shop.shopPhone,
      });
      setInfoInitialized(true);
    }
  }, [settingsOpen, infoInitialized, shop]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setBusyId('signin');
    try {
      if (user?.isAnonymous) {
        await signOut(auth);
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError(null);
      } else {
        setAuthError('چوونە ژوورەوە سەرکەوتوو نەبوو، دووبارە هەوڵبدەرەوە.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSignOut = async () => {
    setBusyId('signout');
    setMsg('');
    setSettingsOpen(false);
    setInfoInitialized(false);
    try {
      await signOut(auth);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    setBusyId(`del-${bookingId}`);
    setMsg('');
    try {
      await cancelBookingTransaction(bookingId);
      setMsg('نۆرەکە هەڵوەشایەوە');
    } catch (err) {
      if (err instanceof BookingRuleError) {
        setMsg(err.message);
      } else {
        throw err;
      }
    } finally {
      setBusyId(null);
    }
  };

  const persistShopUpdate = async (patch: Partial<ShopConfig>, feedback: string) => {
    const next: ShopConfig = { ...shop, ...patch };
    setBusyId('settings');
    try {
      await saveShopConfig(next);
      setMsg(feedback);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveShopInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistShopUpdate(
      {
        shopName: infoDraft.shopName,
        shopAddr: infoDraft.shopAddr,
        shopPhone: infoDraft.shopPhone,
      },
      'زانیارییەکان پاشەکەوت کران'
    );
  };

  const dayBookings = useMemo(
    () => bookings.filter((b) => b.day === selectedDay),
    [bookings, selectedDay]
  );

  const hoursToDisplay = useMemo(
    () =>
      EVERY_HOUR.filter(
        (h) => shop.workingHours.includes(h) || dayBookings.some((b) => b.hour === h)
      ),
    [shop.workingHours, dayBookings]
  );

  const isSelectedDayClosed = selectedDay ? shop.closedDays.includes(selectedDay) : false;

  // Loading state
  if (!authReady) {
    return (
      <main className="alalaq-wrap">
        <div className="alalaq-row flex-row items-center justify-center gap-2 py-8">
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span className="alalaq-mute text-sm">چاوەڕوانبە...</span>
        </div>
      </main>
    );
  }

  // Not signed in as barber (or anonymous customer visiting /barber)
  if (!user || user.isAnonymous) {
    return (
      <main className="alalaq-wrap">
        <header className="flex items-start justify-between gap-2">
          <div>
            <h1 className="m-0 text-[30px] font-extrabold leading-tight" style={{ color: 'var(--accent)' }}>
              العلاق
            </h1>
            <p className="alalaq-mute m-0 text-sm">بەشی سەرتاش</p>
          </div>
          <PWAInstallButton />
        </header>

        <section className="alalaq-row gap-3 py-5">
          <h2 className="m-0 text-base font-bold">چوونە ژوورەوەی سەرتاش</h2>
          <p className="alalaq-mute m-0 text-sm">تەنها هەژماری ڕێگەپێدراوی سەرتاش دەتوانێت بچێتە ژوورەوە.</p>
          <button
            type="button"
            disabled={busyId === 'signin'}
            onClick={() => void handleGoogleSignIn()}
            className="alalaq-btn alalaq-btn-primary mt-1 flex items-center justify-center gap-2"
          >
            {busyId === 'signin' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>چوونە ژوورەوە بە Google</span>
          </button>
          {authError && (
            <p className="m-0 text-sm font-semibold" style={{ color: 'var(--red)' }} role="alert">
              {authError}
            </p>
          )}
        </section>
      </main>
    );
  }

  // Signed in with wrong Google account
  if (isWrongAccount) {
    return (
      <main className="alalaq-wrap">
        <header>
          <h1 className="m-0 text-[30px] font-extrabold leading-tight" style={{ color: 'var(--accent)' }}>
            العلاق
          </h1>
          <p className="alalaq-mute m-0 text-sm">بەشی سەرتاش</p>
        </header>

        <section className="alalaq-row gap-3 py-5" role="alert">
          <h2 className="m-0 text-base font-bold" style={{ color: 'var(--red)' }}>
            ئەم هەژمارە ڕێگەپێدراو نییە
          </h2>
          <p className="alalaq-mute m-0 text-sm">
            تۆ بە <bdi dir="ltr">{user.email}</bdi> چوویتەتە ژوورەوە. تکایە بە هەژماری سەرتاش بچۆرە ژوورەوە.
          </p>
          <button
            type="button"
            disabled={busyId === 'signout'}
            onClick={() => void handleSignOut()}
            className="alalaq-btn alalaq-btn-primary mt-1"
          >
            چوونەدەرەوە و گۆڕینی هەژمار
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="alalaq-wrap">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="m-0 text-[30px] font-extrabold leading-tight" style={{ color: 'var(--accent)' }}>
            العلاق
          </h1>
          <p className="alalaq-mute m-0 text-sm">{formatWorkingRangeSubtitle(shop.workingHours)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={busyId === 'signout'}
            className="alalaq-btn flex items-center gap-1 text-xs"
            aria-label="چوونەدەرەوە"
            title="چوونەدەرەوە"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>دەرچوون</span>
          </button>
        </div>
      </header>

      {settingsOpen ? (
        <section className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setInfoInitialized(false);
              setMsg('');
            }}
            className="alalaq-btn flex items-center justify-center gap-1.5 text-sm font-semibold"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>گەڕانەوە بۆ نۆرەکان</span>
          </button>

          {/* Shop Info Form */}
          <form onSubmit={(e) => void handleSaveShopInfo(e)} className="flex flex-col gap-2">
            <h2 className="m-0 mt-1 text-base font-bold">زانیاری العلاق</h2>
            <p className="alalaq-mute m-0 text-sm">ئەمانە لە سەرەوەی ئەپی کڕیار دەردەکەون.</p>
            <input
              type="text"
              className="alalaq-input"
              placeholder="ناو"
              aria-label="ناو"
              maxLength={FIELD_LIMITS.shopNameMax}
              value={infoDraft.shopName}
              onChange={(e) => setInfoDraft((d) => ({ ...d, shopName: e.target.value }))}
            />
            <input
              type="text"
              className="alalaq-input"
              placeholder="ناونیشان"
              aria-label="ناونیشان"
              maxLength={FIELD_LIMITS.shopAddrMax}
              value={infoDraft.shopAddr}
              onChange={(e) => setInfoDraft((d) => ({ ...d, shopAddr: e.target.value }))}
            />
            <input
              type="tel"
              className="alalaq-input"
              placeholder="ژمارەی مۆبایل"
              aria-label="ژمارەی مۆبایل"
              dir="ltr"
              maxLength={FIELD_LIMITS.shopPhoneMax}
              value={infoDraft.shopPhone}
              onChange={(e) => setInfoDraft((d) => ({ ...d, shopPhone: e.target.value }))}
            />
            <button
              type="submit"
              disabled={busyId === 'settings'}
              className="alalaq-btn alalaq-btn-primary mt-0.5"
            >
              پاشەکەوتکردنی زانیاری
            </button>
          </form>

          {/* Bookable days count */}
          <div className="alalaq-row">
            <span className="text-sm font-semibold">ژمارەی ڕۆژەکانی نۆرەگرتن</span>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="alalaq-btn flex items-center gap-1 text-sm"
                disabled={shop.bookableDays <= FIELD_LIMITS.bookableDaysMin || busyId === 'settings'}
                onClick={() =>
                  void persistShopUpdate(
                    { bookableDays: shop.bookableDays - 1 },
                    `کڕیار دەتوانێت بۆ ${shop.bookableDays - 1} ڕۆژ نۆرە بگرێت`
                  )
                }
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>کەمکردن</span>
              </button>
              <strong className="text-base">{shop.bookableDays} ڕۆژ</strong>
              <button
                type="button"
                className="alalaq-btn flex items-center gap-1 text-sm"
                disabled={shop.bookableDays >= FIELD_LIMITS.bookableDaysMax || busyId === 'settings'}
                onClick={() =>
                  void persistShopUpdate(
                    { bookableDays: shop.bookableDays + 1 },
                    `کڕیار دەتوانێت بۆ ${shop.bookableDays + 1} ڕۆژ نۆرە بگرێت`
                  )
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>زیادکردن</span>
              </button>
            </div>
          </div>

          {/* Capacity per hour */}
          <div className="alalaq-row">
            <span className="text-sm font-semibold">ژمارەی نۆرە لە هەر کاتژمێرێک</span>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="alalaq-btn flex items-center gap-1 text-sm"
                disabled={shop.capacity <= FIELD_LIMITS.capacityMin || busyId === 'settings'}
                onClick={() =>
                  void persistShopUpdate(
                    { capacity: shop.capacity - 1 },
                    `هەر کاتژمێرێک ${shop.capacity - 1} کەس وەردەگرێت`
                  )
                }
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>کەمکردن</span>
              </button>
              <strong className="text-base">{shop.capacity} کەس</strong>
              <button
                type="button"
                className="alalaq-btn flex items-center gap-1 text-sm"
                disabled={shop.capacity >= FIELD_LIMITS.capacityMax || busyId === 'settings'}
                onClick={() =>
                  void persistShopUpdate(
                    { capacity: shop.capacity + 1 },
                    `هەر کاتژمێرێک ${shop.capacity + 1} کەس وەردەگرێت`
                  )
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>زیادکردن</span>
              </button>
            </div>
          </div>

          {/* Working hours grid */}
          <div className="flex flex-col gap-2">
            <h2 className="m-0 mt-1 text-base font-bold">کاتەکانی کارکردن</h2>
            <p className="alalaq-mute m-0 text-sm">پەنجە بنێ بە کاتێک بۆ کردنەوە یان داخستنی. ڕەنگدارەکان کارن.</p>
            <div className="grid grid-cols-3 gap-2">
              {EVERY_HOUR.map((h) => {
                const isOpen = shop.workingHours.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={isOpen}
                    disabled={busyId === 'settings'}
                    className="alalaq-btn px-1 py-1.5 text-[13px]"
                    onClick={() => {
                      const nextHours = isOpen
                        ? shop.workingHours.filter((x) => x !== h)
                        : [...shop.workingHours, h].sort((a, b) => a - b);
                      void persistShopUpdate({ workingHours: nextHours }, '');
                    }}
                  >
                    {hourLabel(h)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Open / Close specific day */}
          <div className="flex flex-col gap-2">
            <h2 className="m-0 mt-1 text-base font-bold">داخستنی ڕۆژ</h2>
            <p className="alalaq-mute m-0 text-sm">ڕەنگدارەکان بۆ نۆرە کراوەن.</p>
            {baseDays.slice(1, shop.bookableDays + 1).map((d) => {
              const off = shop.closedDays.includes(d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={!off}
                  disabled={busyId === 'settings'}
                  className="alalaq-btn text-sm"
                  onClick={() => {
                    const nextClosed = off
                      ? shop.closedDays.filter((k) => k !== d.key)
                      : [...shop.closedDays, d.key];
                    void persistShopUpdate(
                      { closedDays: nextClosed },
                      off ? `${d.label} کرایەوە` : `${d.label} داخرا`
                    );
                  }}
                >
                  {d.label} {off ? '· داخراوە' : '· کراوەیە'}
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="ڕۆژەکان">
            {shownDays.map((d) => (
              <button
                key={d.key}
                type="button"
                className="alalaq-btn flex-[1_1_40%] text-sm"
                aria-pressed={selectedDay === d.key}
                onClick={() => {
                  setSelectedDay(d.key);
                  setMsg('');
                }}
              >
                {d.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setInfoInitialized(false);
              setSettingsOpen(true);
              setMsg('');
            }}
            className="alalaq-btn flex items-center justify-center gap-1.5 text-sm font-semibold"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span>ڕێکخستن</span>
          </button>

          {isSelectedDayClosed && (
            <p className="alalaq-mute m-0 text-sm">ئەم ڕۆژە داخراوە بۆ نۆرەی نوێ.</p>
          )}

          <h2 className="m-0 mt-1 text-base font-bold">کۆی نۆرەکان: {dayBookings.length}</h2>

          {!bookingsLoaded ? (
            <div className="alalaq-row flex-row items-center justify-center gap-2 py-6">
              <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="alalaq-mute text-sm">چاوەڕوانبە...</span>
            </div>
          ) : (
            hoursToDisplay.map((h) => {
              const list = dayBookings.filter((b) => b.hour === h);
              const colorClass = list.length ? `n${Math.min(list.length, 5)}` : '';
              return (
                <div key={h} className={`alalaq-row ${colorClass}`}>
                  <strong className="text-[15px]">{hourLabel(h)}</strong>
                  {list.length === 0 ? (
                    <p className="alalaq-mute m-0 text-sm">بەتاڵ</p>
                  ) : (
                    list.map((b) => (
                      <div key={b.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                          <span>{b.name}</span>
                          {b.addr && <span> · {b.addr}</span>}
                          {b.phone && (
                            <span>
                              {' · '}
                              <a
                                href={`tel:${b.phone.replace(/\s+/g, '')}`}
                                className="font-semibold underline-offset-2 hover:underline"
                                style={{ color: 'inherit' }}
                              >
                                <bdi dir="ltr">{b.phone}</bdi>
                              </a>
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === `del-${b.id}`}
                          onClick={() => void handleCancelBooking(b.id)}
                          className="alalaq-btn alalaq-del text-xs font-semibold"
                        >
                          {busyId === `del-${b.id}` ? '...' : 'هەڵوەشاندنەوە'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              );
            })
          )}
        </section>
      )}

      <div
        className="min-h-[1.6em] text-sm font-semibold"
        style={{ color: 'var(--accent)' }}
        role="status"
      >
        {msg}
      </div>
    </main>
  );
};
