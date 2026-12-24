import React from 'react';
import { MapPin, Phone } from 'lucide-react';
import type { ShopConfig } from '../lib/types';

interface ShopCardProps {
  shop: ShopConfig;
}

export const ShopCard: React.FC<ShopCardProps> = ({ shop }) => {
  const hasInfo = Boolean(shop.shopName || shop.shopAddr || shop.shopPhone);
  if (!hasInfo) return null;

  return (
    <section className="alalaq-shop-card" aria-label="زانیاری سەرتاشخانە">
      {shop.shopName && <strong className="text-2xl font-extrabold leading-tight">{shop.shopName}</strong>}
      {shop.shopAddr && (
        <span className="mt-0.5 flex items-center gap-1.5 text-sm text-white/95">
          <MapPin className="h-4 w-4 shrink-0 opacity-90" aria-hidden="true" />
          <span>{shop.shopAddr}</span>
        </span>
      )}
      {shop.shopPhone && (
        <a
          href={`tel:${shop.shopPhone.replace(/\s+/g, '')}`}
          className="mt-0.5 flex w-fit items-center gap-1.5 text-sm text-white/95 no-underline hover:underline"
        >
          <Phone className="h-4 w-4 shrink-0 opacity-90" aria-hidden="true" />
          <bdi dir="ltr">{shop.shopPhone}</bdi>
        </a>
      )}
    </section>
  );
};
