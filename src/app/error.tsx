'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="page message">
      <h1>This page didn’t load</h1>
      <p>The server or its database may be restarting. Nothing you saved is lost.</p>
      <button className="button" onClick={reset}>Try again</button>
    </main>
  );
}
