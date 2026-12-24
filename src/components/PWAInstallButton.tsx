import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="alalaq-btn flex items-center gap-1.5 text-xs font-semibold"
        aria-label="دابەزاندنی ئەپ"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>دابەزاندنی ئەپ</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="alalaq-btn flex items-center gap-1.5 text-xs font-semibold"
          aria-label="دابەزاندنی ئەپ"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>دابەزاندن</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" dir="rtl">
            <div
              className="w-full max-w-sm rounded-2xl p-5 shadow-xl"
              style={{ background: 'var(--card)', color: 'var(--fg)', border: '1px solid var(--line)' }}
            >
              <h3 className="m-0 text-base font-bold">دابەزاندن لەسەر ئایفۆن / ئایپاد</h3>
              <p className="alalaq-mute mt-2 text-sm leading-relaxed">
                ١. پەنجە بنێ بە دوگمەی <strong>Share</strong> لە خوارەوەی Safari.
                <br />
                ٢. پەنجە بنێ بە <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="alalaq-btn alalaq-btn-primary mt-4 w-full"
              >
                داخستن
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
