import type { Timestamp } from 'firebase/firestore';

export const BARBER_EMAIL = 'barberhalaq997@gmail.com';

// Synced verbatim with firebase-blueprint.json
export const FIELD_LIMITS = {
  shopNameMax: 80,
  shopAddrMax: 160,
  shopPhoneMax: 30,
  customerNameMin: 1,
  customerNameMax: 80,
  customerAddrMin: 1,
  customerAddrMax: 160,
  customerPhoneMin: 7,
  customerPhoneMax: 30,
  bookableDaysMin: 1,
  bookableDaysMax: 5,
  capacityMin: 1,
  capacityMax: 10,
  maxWorkingHours: 16,
  maxClosedDays: 30,
} as const;

export interface ShopConfig {
  shopName: string;
  shopAddr: string;
  shopPhone: string;
  bookableDays: number;
  capacity: number;
  workingHours: number[];
  closedDays: string[];
  updatedAt?: Timestamp | null;
}

export const DEFAULT_WORKING_HOURS: number[] = Array.from({ length: 14 }, (_, i) => 9 + i); // 9..22 (9:00 AM to 11:00 PM)

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
  shopName: 'العلاق',
  shopAddr: '',
  shopPhone: '',
  bookableDays: 2,
  capacity: 2,
  workingHours: DEFAULT_WORKING_HOURS,
  closedDays: [],
};

export interface CustomerProfile {
  uid: string;
  name: string;
  addr: string;
  phone: string;
  activeBookingId: string;
  activeSlotId: string;
  activeDay: string;
  activeHour: number;
  activeBookingTime: Timestamp;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SlotCounter {
  day: string;
  hour: number;
  count: number;
  updatedAt?: Timestamp | null;
}

export interface Booking {
  id: string;
  customerUid: string;
  slotId: string;
  day: string;
  hour: number;
  name: string;
  addr: string;
  phone: string;
  bookingTime: Timestamp;
  createdAt?: Timestamp | null;
}

export interface CustomerInput {
  name: string;
  addr: string;
  phone: string;
}

export function sanitizeCustomerInput(input: CustomerInput): CustomerInput {
  return {
    name: input.name.trim().slice(0, FIELD_LIMITS.customerNameMax),
    addr: input.addr.trim().slice(0, FIELD_LIMITS.customerAddrMax),
    phone: input.phone.trim().slice(0, FIELD_LIMITS.customerPhoneMax),
  };
}

export function validateCustomerInput(input: CustomerInput): { valid: boolean; data: CustomerInput; error?: string } {
  const data = sanitizeCustomerInput(input);
  if (
    data.name.length < FIELD_LIMITS.customerNameMin ||
    data.addr.length < FIELD_LIMITS.customerAddrMin ||
    data.phone.length < FIELD_LIMITS.customerPhoneMin
  ) {
    return {
      valid: false,
      data,
      error: 'ناو و ناونیشان و ژمارەی مۆبایل بنووسە',
    };
  }
  return { valid: true, data };
}

export function sanitizeShopInfoInput(shopName: string, shopAddr: string, shopPhone: string) {
  return {
    shopName: shopName.trim().slice(0, FIELD_LIMITS.shopNameMax),
    shopAddr: shopAddr.trim().slice(0, FIELD_LIMITS.shopAddrMax),
    shopPhone: shopPhone.trim().slice(0, FIELD_LIMITS.shopPhoneMax),
  };
}
