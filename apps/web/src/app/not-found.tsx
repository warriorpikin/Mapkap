import Link from 'next/link';

export default function NotFound() {
  return (
    <main style={{ padding: 32, maxWidth: 560 }}>
      <h1 style={{ fontSize: 22 }}>Page not found</h1>
      <p className="muted">That page does not exist.</p>
      <Link href="/">Back to universities</Link>
    </main>
  );
}
