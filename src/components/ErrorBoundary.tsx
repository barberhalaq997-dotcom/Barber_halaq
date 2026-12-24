import React from 'react';

interface State {
  hasError: boolean;
  details: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, details: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      details: error?.message || '',
    };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'هەڵەیەک ڕوویدا، تکایە دووبارە پەڕەکە نوێ بکەرەوە.';
      try {
        const parsed = JSON.parse(this.state.details) as { error?: string };
        if (parsed?.error && /quota exceeded/i.test(parsed.error)) {
          friendly = 'سنووری بەکارهێنانی ڕۆژانەی بنکەی زانیاری تەواو بووە.';
        } else if (parsed?.error && /permission/i.test(parsed.error)) {
          friendly = 'مۆڵەتی دەستگەیشتن بەم زانیارییانە نییە.';
        }
      } catch {
        // non-JSON error message, keep generic Kurdish message
      }

      return (
        <main className="alalaq-wrap">
          <div className="alalaq-row">
            <h1 className="m-0 text-xl font-extrabold" style={{ color: 'var(--accent)' }}>
              العلاق
            </h1>
            <p className="m-0 text-sm">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="alalaq-btn alalaq-btn-primary mt-2"
            >
              نوێکردنەوەی پەڕە
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
