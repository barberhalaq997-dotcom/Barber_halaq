import {
  Timestamp,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  addDaysToKey,
  formatSlotId,
  getBaghdadTodayKey,
  getBookingUtcMillis,
} from './baghdadTime';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  CustomerInput,
  DEFAULT_SHOP_CONFIG,
  FIELD_LIMITS,
  ShopConfig,
  sanitizeCustomerInput,
  sanitizeShopInfoInput,
} from './types';

export type BookingErrorCode =
  | 'SLOT_FULL'
  | 'HAS_ACTIVE'
  | 'DAY_CLOSED'
  | 'HOUR_CLOSED'
  | 'OUT_OF_WINDOW'
  | 'ALREADY_CANCELLED'
  | 'NO_PROFILE';

export class BookingRuleError extends Error {
  code: BookingErrorCode;
  constructor(code: BookingErrorCode, message: string) {
    super(message);
    this.name = 'BookingRuleError';
    this.code = code;
  }
}

export async function saveCustomerProfile(uid: string, input: CustomerInput): Promise<void> {
  const clean = sanitizeCustomerInput(input);
  const path = `customers/${uid}`;
  const customerRef = doc(db, 'customers', uid);

  try {
    const snap = await getDoc(customerRef);
    if (snap.exists()) {
      await updateDoc(customerRef, {
        name: clean.name,
        addr: clean.addr,
        phone: clean.phone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(customerRef, {
        uid,
        name: clean.name,
        addr: clean.addr,
        phone: clean.phone,
        activeBookingId: '',
        activeSlotId: '',
        activeDay: '',
        activeHour: 0,
        activeBookingTime: Timestamp.fromMillis(0),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function bookSlotTransaction(params: {
  uid: string;
  day: string;
  hour: number;
  name: string;
  addr: string;
  phone: string;
}): Promise<{ bookingId: string; slotId: string }> {
  const { uid, day, hour } = params;
  const clean = sanitizeCustomerInput({
    name: params.name,
    addr: params.addr,
    phone: params.phone,
  });

  const slotId = formatSlotId(day, hour);
  const bookingId = `${uid}_${slotId}`;
  const bookingTimeMs = getBookingUtcMillis(day, hour);

  const shopRef = doc(db, 'config', 'shop');
  const customerRef = doc(db, 'customers', uid);
  const slotRef = doc(db, 'slots', slotId);
  const bookingRef = doc(db, 'bookings', bookingId);

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: All reads first
      const [shopSnap, customerSnap, slotSnap, bookingSnap] = await Promise.all([
        tx.get(shopRef),
        tx.get(customerRef),
        tx.get(slotRef),
        tx.get(bookingRef),
      ]);

      if (!customerSnap.exists()) {
        throw new BookingRuleError('NO_PROFILE', 'ناو و ناونیشان و ژمارەی مۆبایل بنووسە');
      }

      const customerData = customerSnap.data();
      const activeId = typeof customerData.activeBookingId === 'string' ? customerData.activeBookingId : '';
      const activeTimeMs = customerData.activeBookingTime?.toMillis?.() ?? 0;

      if (activeId !== '' && activeTimeMs > Date.now()) {
        throw new BookingRuleError('HAS_ACTIVE', 'نۆرەت هەیە، سەرەتا هەڵیوەشێنەوە');
      }

      const shopData = shopSnap.exists() ? (shopSnap.data() as Partial<ShopConfig>) : DEFAULT_SHOP_CONFIG;
      const capacity = typeof shopData.capacity === 'number' ? shopData.capacity : DEFAULT_SHOP_CONFIG.capacity;
      const bookableDays =
        typeof shopData.bookableDays === 'number' ? shopData.bookableDays : DEFAULT_SHOP_CONFIG.bookableDays;
      const workingHours = Array.isArray(shopData.workingHours)
        ? shopData.workingHours
        : DEFAULT_SHOP_CONFIG.workingHours;
      const closedDays = Array.isArray(shopData.closedDays) ? shopData.closedDays : [];

      const todayKey = getBaghdadTodayKey();
      const minDay = addDaysToKey(todayKey, 1).key;
      const maxDay = addDaysToKey(todayKey, bookableDays).key;
      if (day < minDay || day > maxDay || bookingTimeMs <= Date.now()) {
        throw new BookingRuleError('OUT_OF_WINDOW', 'ئەم ڕۆژە بۆ نۆرەگرتن بەردەست نییە');
      }

      if (closedDays.includes(day)) {
        throw new BookingRuleError('DAY_CLOSED', 'سەرتاش ئەم ڕۆژەی نەکردووەتەوە.');
      }

      if (!workingHours.includes(hour)) {
        throw new BookingRuleError('HOUR_CLOSED', 'ئەم کاتژمێرە داخراوە');
      }

      const currentCount = slotSnap.exists() ? Number(slotSnap.data().count ?? 0) : 0;
      if (currentCount >= capacity) {
        throw new BookingRuleError('SLOT_FULL', 'ئەم کاتژمێرە پڕ بووە');
      }

      if (bookingSnap.exists()) {
        throw new BookingRuleError('HAS_ACTIVE', 'نۆرەت هەیە، سەرەتا هەڵیوەشێنەوە');
      }

      // Phase 2: All atomic writes
      tx.set(bookingRef, {
        id: bookingId,
        customerUid: uid,
        slotId,
        day,
        hour,
        name: clean.name,
        addr: clean.addr,
        phone: clean.phone,
        bookingTime: Timestamp.fromMillis(bookingTimeMs),
        createdAt: serverTimestamp(),
      });

      if (slotSnap.exists()) {
        tx.update(slotRef, {
          count: currentCount + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(slotRef, {
          day,
          hour,
          count: 1,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(customerRef, {
        activeBookingId: bookingId,
        activeSlotId: slotId,
        activeDay: day,
        activeHour: hour,
        activeBookingTime: Timestamp.fromMillis(bookingTimeMs),
        updatedAt: serverTimestamp(),
      });
    });

    return { bookingId, slotId };
  } catch (error) {
    if (error instanceof BookingRuleError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `bookings/${bookingId}`);
  }
}

export async function cancelBookingTransaction(bookingId: string): Promise<void> {
  const bookingRef = doc(db, 'bookings', bookingId);
  try {
    await runTransaction(db, async (tx) => {
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) {
        throw new BookingRuleError('ALREADY_CANCELLED', 'نۆرەکە پێشتر هەڵوەشێنراوەتەوە');
      }

      const data = bookingSnap.data();
      const slotId = String(data.slotId);
      const customerUid = String(data.customerUid);

      const slotRef = doc(db, 'slots', slotId);
      const customerRef = doc(db, 'customers', customerUid);

      const [slotSnap, customerSnap] = await Promise.all([
        tx.get(slotRef),
        tx.get(customerRef),
      ]);

      tx.delete(bookingRef);

      if (slotSnap.exists()) {
        const currentCount = Number(slotSnap.data().count ?? 0);
        tx.update(slotRef, {
          count: Math.max(0, currentCount - 1),
          updatedAt: serverTimestamp(),
        });
      }

      if (customerSnap.exists() && customerSnap.data().activeBookingId === bookingId) {
        tx.update(customerRef, {
          activeBookingId: '',
          activeSlotId: '',
          activeDay: '',
          activeHour: 0,
          activeBookingTime: Timestamp.fromMillis(0),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof BookingRuleError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `bookings/${bookingId}`);
  }
}

export async function saveShopConfig(next: ShopConfig): Promise<void> {
  const cleanInfo = sanitizeShopInfoInput(next.shopName, next.shopAddr, next.shopPhone);
  const bookableDays = Math.min(
    FIELD_LIMITS.bookableDaysMax,
    Math.max(FIELD_LIMITS.bookableDaysMin, Math.round(next.bookableDays))
  );
  const capacity = Math.min(
    FIELD_LIMITS.capacityMax,
    Math.max(FIELD_LIMITS.capacityMin, Math.round(next.capacity))
  );
  const workingHours = Array.from(new Set(next.workingHours))
    .filter((h) => Number.isInteger(h) && h >= 9 && h <= 24)
    .sort((a, b) => a - b)
    .slice(0, FIELD_LIMITS.maxWorkingHours);

  // Keep closed days bounded and valid YYYY-MM-DD (prefer keeping upcoming/recent dates)
  const closedDays = Array.from(new Set(next.closedDays))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .slice(-FIELD_LIMITS.maxClosedDays);

  const path = 'config/shop';
  try {
    await setDoc(doc(db, 'config', 'shop'), {
      ...cleanInfo,
      bookableDays,
      capacity,
      workingHours,
      closedDays,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
