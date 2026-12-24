import React, { useEffect, useMemo, useState } from 'react';
import { User, signInAnonymously } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Edit3, Loader2 } from 'lucide-react';
import {
  EVERY_HOUR,
  buildDaysFromToday,
  formatDayKeyLabel,
  formatSlotId,
  formatWorkingRangeSubtitle,
  hourLabel,
} from '../lib/baghdadTime';
import {
  BookingRuleError,
  bookSlotTransaction,
  cancelBookingTransaction,
  saveCustomerProfile,
} from '../lib/bookingService';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import {
  CustomerProfile,
  DEFAULT_SHOP_CONFIG,
  FIELD_LIMITS,
  ShopConfig,
  validateCustomerInput,
} from '../lib/types';
import { PWAInstallButton } from './PWAInstallButton';
import { ShopCard } from './ShopCard';

interface CustomerViewProps {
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

export const CustomerView: React.FC<CustomerViewProps> = ({ authReady, user }) => {
  const [shop, setShop] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [slotCounts, setSlotCounts] = useState<Record<string, number>>({});
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: '', addr: '', phone: '' });
  const [msg, setMsg] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Periodically refresh current clock so expired bookings unlock cleanly
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const id = window.setInterval(tick, 30_000);
    window.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('visibilitychange', tick);
    };
  }, []);

  // Automatically sign in anonymous customers (never overwriting a signed-in Google barber)
  useEffect(() => {
    if (!authReady || user) return;
    let cancelled = false;
    setAuthError(null);
    signInAnonymously(auth).catch((err: unknown) => {
      if (cancelled) return;
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAuthError(
          'چوونە ژوورەوەی نەناسراو (Anonymous) لە Firebase Console چالاک نەکراوە. تکایە لە بەشی Authentication چالاکی بکە.'
        );
      } else {
        setAuthError('پەیوەستبوون سەرکەوتوو نەبوو، تکایە دووبارە هەوڵبدەرەوە.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Listen to public shop header & schedule config
  useEffect(() => {
    const path = 'config/shop';
    const unsubscribe = onSnapshot(
      doc(db, 'config', 'shop'),
      (snap) => {
        setShop(snap.exists() ? normalizeShop(snap.data() as Partial<ShopConfig>) : DEFAULT_SHOP_CONFIG);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;

  // Listen to customer's own private profile (PII isolated to owner)
  useEffect(() => {
    if (!authReady || !uid) {
      setProfile(null);
      setProfileLoaded(false);
      return;
    }
    const path = `customers/${uid}`;
    const unsubscribe = onSnapshot(
      doc(db, 'customers', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as CustomerProfile);
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
    return unsubscribe;
  }, [authReady, uid]);

  const allDays = useMemo(() => buildDaysFromToday(5, new Date(nowMs)), [Math.floor(nowMs / 60_000)]);
  const bookableDays = useMemo(
    () => allDays.slice(1, shop.bookableDays + 1),
    [allDays, shop.bookableDays]
  );
  const bookableDayKeysSig = bookableDays.map((d) => d.key).join(',');

  // Keep selected day valid within bookable days
  useEffect(() => {
    if (!bookableDays.length) return;
    if (!selectedDay || !bookableDays.some((d) => d.key === selectedDay)) {
      setSelectedDay(bookableDays[0].key);
    }
  }, [bookableDays, selectedDay]);

  // Listen to non-PII slot counters for bookable days only
  useEffect(() => {
    if (!authReady || !uid || !bookableDayKeysSig) return;
    const keys = bookableDayKeysSig.split(',');
    const path = 'slots';
    const slotsQuery = query(
      collection(db, path),
      where('day', 'in', keys),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      slotsQuery,
      (snap) => {
        const next: Record<string, number> = {};
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          next[docSnap.id] = Number(data.count ?? 0);
        });
        setSlotCounts(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [authReady, uid, bookableDayKeysSig]);

  const activeBooking = useMemo(() => {
    if (!profile || !profile.activeBookingId) return null;
    const timeMs = profile.activeBookingTime?.toMillis?.() ?? 0;
    if (timeMs <= nowMs) return null;
    return {
      id: profile.activeBookingId,
      day: profile.activeDay,
      hour: profile.activeHour,
    };
  }, [profile, nowMs]);

  const showSignupForm = profileLoaded && (!profile || editing);
  const isDayClosed = selectedDay ? shop.closedDays.includes(selectedDay) : false;

  const handleOpenEdit = () => {
    setDraft({
      name: profile?.name ?? '',
      addr: profile?.addr ?? '',
      phone: profile?.phone ?? '',
    });
    setEditing(true);
    setMsg('');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    const check = validateCustomerInput(draft);
    if (!check.valid) {
      setMsg(check.error ?? 'ناو و ناونیشان و ژمارەی مۆبایل بنووسە');
      return;
    }
    setBusyAction('profile');
    setMsg('');
    try {
      await saveCustomerProfile(uid, check.data);
      setEditing(false);
    } catch (err) {
      if (err instanceof BookingRuleError) {
        setMsg(err.message);
      } else {
        throw err;
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleBook = async (hour: number) => {
    if (!uid || !profile || !selectedDay) return;
    if (activeBooking) {
      setMsg('نۆرەت هەیە، سەرەتا هەڵیوەشێنەوە');
      return;
    }
    setBusyAction(`book-${hour}`);
    setMsg('');
    try {
      await bookSlotTransaction({
        uid,
        day: selectedDay,
        hour,
        name: profile.name,
        addr: profile.addr,
        phone: profile.phone,
      });
      setMsg(`نۆرەکەت گیرا: ${hourLabel(hour)}`);
    } catch (err) {
      if (err instanceof BookingRuleError) {
        setMsg(err.message);
      } else {
        throw err;
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancel = async () => {
    if (!activeBooking) return;
    setBusyAction('cancel');
    setMsg('');
    try {
      await cancelBookingTransaction(activeBooking.id);
      setMsg('نۆرەکە هەڵوەشایەوە');
    } catch (err) {
      if (err instanceof BookingRuleError) {
        setMsg(err.message);
      } else {
        throw err;
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <main className="alalaq-wrap">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="m-0 text-[30px] font-extrabold leading-tight" style={{ color: 'var(--accent)' }}>
            العلاق
          </h1>
          <p className="alalaq-mute m-0 text-sm">{formatWorkingRangeSubtitle(shop.workingHours)}</p>
        </div>
        <PWAInstallButton />
      </header>

      <ShopCard shop={shop} />

      {authError && (
        <div className="alalaq-row" role="alert">
          <p className="m-0 text-sm font-semibold" style={{ color: 'var(--red)' }}>
            {authError}
          </p>
          <button
            type="button"
            className="alalaq-btn mt-1 w-fit text-sm"
            onClick={() => window.location.reload()}
          >
            دووبارە هەوڵدانەوە
          </button>
        </div>
      )}

      {!authError && (!authReady || !uid || !profileLoaded) && (
        <div className="alalaq-row flex-row items-center justify-center gap-2 py-6">
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span className="alalaq-mute text-sm">چاوەڕوانبە...</span>
        </div>
      )}

      {showSignupForm && (
        <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-col gap-2.5">
          <h2 className="m-0 mt-1 text-base font-bold">زانیارییەکانت</h2>
          <p className="alalaq-mute m-0 text-sm">تەنها جارێک دەینووسیت.</p>
          <input
            type="text"
            className="alalaq-input"
            placeholder="ناو"
            aria-label="ناو"
            maxLength={FIELD_LIMITS.customerNameMax}
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            autoComplete="name"
            required
          />
          <input
            type="text"
            className="alalaq-input"
            placeholder="ناونیشان"
            aria-label="ناونیشان"
            maxLength={FIELD_LIMITS.customerAddrMax}
            value={draft.addr}
            onChange={(e) => setDraft((d) => ({ ...d, addr: e.target.value }))}
            autoComplete="street-address"
            required
          />
          <input
            type="tel"
            className="alalaq-input"
            placeholder="ژمارەی مۆبایل"
            aria-label="ژمارەی مۆبایل"
            dir="ltr"
            maxLength={FIELD_LIMITS.customerPhoneMax}
            value={draft.phone}
            onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
            autoComplete="tel"
            required
          />
          <button
            type="submit"
            disabled={busyAction === 'profile'}
            className="alalaq-btn alalaq-btn-primary mt-1 flex items-center justify-center gap-2"
          >
            {busyAction === 'profile' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>پاشەکەوتکردن</span>
          </button>
          {profile && (
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setMsg('');
              }}
              className="alalaq-btn"
            >
              گەڕانەوە
            </button>
          )}
        </form>
      )}

      {profileLoaded && profile && !editing && (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="ڕۆژەکان">
            {bookableDays.map((d) => (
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
            className="alalaq-btn flex items-center justify-center gap-1.5 text-sm"
            onClick={handleOpenEdit}
          >
            <Edit3 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>{profile.name} · گۆڕینی زانیاری</span>
          </button>

          {activeBooking && (
            <div className="alalaq-row">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                  نۆرەی تۆ: {formatDayKeyLabel(activeBooking.day, new Date(nowMs))}، {hourLabel(activeBooking.hour)}
                </span>
                <button
                  type="button"
                  disabled={busyAction === 'cancel'}
                  onClick={() => void handleCancel()}
                  className="alalaq-btn alalaq-del text-sm"
                >
                  {busyAction === 'cancel' ? '...' : 'هەڵوەشاندنەوە'}
                </button>
              </div>
              <p className="alalaq-mute m-0 text-xs">
                بۆ گرتنی کاتێکی تر، سەرەتا ئەم نۆرەیە هەڵبوەشێنەوە.
              </p>
            </div>
          )}

          {isDayClosed ? (
            <p className="alalaq-mute m-0 text-sm">سەرتاش ئەم ڕۆژەی نەکردووەتەوە.</p>
          ) : (
            <section className="flex flex-col gap-2.5">
              <h2 className="m-0 mt-1 text-base font-bold">پەنجە بنێ بە کاتێک بۆ نۆرەگرتن</h2>
              {shop.workingHours.length === 0 ? (
                <p className="alalaq-mute m-0 text-sm">هیچ کاتژمێرێک نەکراوەتەوە.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {shop.workingHours.map((h) => {
                    const count = selectedDay ? slotCounts[formatSlotId(selectedDay, h)] ?? 0 : 0;
                    const left = shop.capacity - count;
                    const isBookingThis = busyAction === `book-${h}`;
                    const disabled = Boolean(activeBooking) || left <= 0 || busyAction !== null;

                    return (
                      <button
                        key={h}
                        type="button"
                        disabled={disabled}
                        onClick={() => void handleBook(h)}
                        className="alalaq-btn flex flex-col items-center justify-center py-2.5"
                      >
                        <span className="font-semibold">
                          {isBookingThis ? (
                            <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            hourLabel(h)
                          )}
                        </span>
                        <small className="alalaq-mute text-xs">
                          {left <= 0 ? 'گیراوە' : `${left} جێگا ماوە`}
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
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
