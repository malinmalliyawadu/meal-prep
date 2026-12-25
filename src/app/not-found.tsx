import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="page message">
      <h1>That page isn’t here</h1>
      <p>The link may be old, or the address mistyped.</p>
      <Link className="button" href="/recipes">See all recipes</Link>
    </main>
  );
}
