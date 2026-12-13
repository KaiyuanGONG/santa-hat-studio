'use client';

/**
 * The root layout itself failed: no layout, no stylesheet, no message files. A self-contained page in the sweater's
 * colours with a tiny bilingual text.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const button = {
    font: '18px sans-serif', color: '#FFF8EA', background: '#D8404F', border: 0, borderRadius: 999, padding: '11px 26px',
    minHeight: 44, cursor: 'pointer', boxShadow: '0 4px 0 rgba(0,0,0,.35)',
  } as const;
  return (
    <html lang="zh-CN">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#2F9A94', fontFamily: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' }}>
        <title>出了点小问题 · Something went wrong</title>
        <main style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24, padding: 16, textAlign: 'center' }}>
          <div style={{ background: '#FFF8EA', color: '#0F2E2C', borderRadius: 6, padding: '12px 18px', outline: '1.5px dashed #D8404F', outlineOffset: -5, transform: 'rotate(-2deg)', boxShadow: '0 6px 14px rgba(0,0,0,.2)' }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>出了点小问题</h1>
            <p style={{ margin: '4px 0 0', fontSize: 14 }}>Something went wrong</p>
          </div>
          <button type="button" style={button} onClick={() => retry()}>再试一次 · Try again</button>
          {/* A full reload on purpose: the app around this page is broken. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ color: '#FFF8EA', fontSize: 14 }}>回到首页 · Go home</a>
        </main>
      </body>
    </html>
  );
}
