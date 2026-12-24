# Security Specification — سەرتاشخانەی العلاق

## 1. Data Invariants
1. **Single Barber Authority**: Only a Google-authenticated user with verified email `barberhalaq997@gmail.com` (`request.auth.token.email_verified == true`) may edit `/config/shop`, list `/bookings`, or cancel another user's booking.
2. **PII Isolation**: Anonymous customers can NEVER `get` or `list` other customers' `/customers/{uid}` or `/bookings/{bookingId}` documents. Customers only read `/slots/{slotId}` which contains aggregate integer counts only (no names, addresses, or phone numbers).
3. **Capacity Integrity (Atomic)**: Every booking creation must atomically increment `/slots/{slotId}.count` by exactly `1` inside a Firestore transaction, and the resulting `count` MUST NOT exceed `shop.capacity`. Every cancellation must atomically decrement `/slots/{slotId}.count` by exactly `1`.
4. **One Upcoming Booking Per Customer**: Each customer profile `/customers/{uid}` holds a single `activeBookingId` pointer. A new booking is denied if `activeBookingId != ''` and `activeBookingTime > request.time`.
5. **Time Zone & Bookable Window (`Asia/Baghdad`, UTC+03:00)**: Bookings are only allowed for dates between tomorrow and `tomorrow + bookableDays - 1` in Baghdad local time, for hours inside `shop.workingHours`, on dates NOT in `shop.closedDays`. `bookingTime` must equal the exact UTC timestamp computed from `(day, hour)` in UTC+3.
6. **No Shadow Fields / strict types / bounded lengths**: Every document write passes `isValid*` with `hasAll` + `hasOnly`, strict type checks, regex ID checks, string `.size()` bounds, and `request.time` server timestamp checks.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Overbooking Beyond Capacity**: Customer creates booking + sets `slots/{slotId}.count = 3` when `shop.capacity == 2` → **DENIED**.
2. **Second Concurrent Upcoming Booking**: Customer with `activeBookingId = 'u1_2026-12-24_10'` and future `activeBookingTime` attempts to create `'u1_2026-12-25_11'` → **DENIED**.
3. **Cross-Customer PII Read**: Customer A calls `get` on `/bookings/{customerB_slot}` or `/customers/{customerB}` → **DENIED**.
4. **Bookings Collection Scrape**: Customer A calls `list` on `/bookings` → **DENIED**.
5. **Spoofed Barber Email**: Attacker with `email: 'barberhalaq997@gmail.com'` and `email_verified: false` tries to write `/config/shop` or `list` `/bookings` → **DENIED**.
6. **Unlinked Slot Poisoning**: Customer directly updates `/slots/{slotId}.count` to `10` without creating a booking doc → **DENIED**.
7. **Orphan Booking (Missing Slot Sync)**: Customer creates `/bookings/{id}` without incrementing `/slots/{slotId}` → **DENIED**.
8. **Shadow Field Injection**: Customer adds `isVip: true` or `role: 'admin'` to `/customers/{uid}` or `/bookings/{id}` → **DENIED**.
9. **Closed Day / Non-Working Hour Booking**: Customer attempts to book a date in `shop.closedDays` or an hour outside `shop.workingHours` → **DENIED**.
10. **Past / Same-Day / Out-of-Window Booking**: Customer attempts to book today (`+0d`) or `+6d` when `bookableDays == 2` → **DENIED**.
11. **Fake `bookingTime` Bypass**: Customer submits `bookingTime` in the past (`1970-01-01`) so they can book a second appointment → **DENIED**.
12. **Cancel Another Customer's Booking**: Customer A attempts `delete` on Customer B's `/bookings/{bId}` → **DENIED**.
