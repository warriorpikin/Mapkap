'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { setEditorKey, useEditor } from '@/lib/editor';
import { Icon } from '../ui/Icon';

/** The page a map link opens. The key sits after the # sign, so it never reaches a server log. */
export function Connect() {
  const { editor, state, check } = useEditor();
  const [read, setRead] = useState(false);
  useEffect(() => {
    const key = /[#&]key=(mk_[A-Za-z0-9_-]{30,80})/.exec(window.location.hash)?.[1];
    if (key) {
      setEditorKey(key);
      window.history.replaceState(null, '', '/connect');
    }
    setRead(true);
  }, []);
  const waiting = !read || state === 'checking';
  return (
    <main className="connect">
      <div className="connect-card" aria-live="polite">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="map" size={17} />
          </span>
          Mapkap
        </div>
        {waiting ? (
          <p className="connect-line">
            <span className="spinner" /> Checking your link…
          </p>
        ) : state === 'ready' && editor ? (
          <>
            <h1>You’re in.</h1>
            <p>
              {editor.canDeploy ? 'You can edit campus maps, save them for the team and deploy them live to the app.' : 'You can edit campus maps and save them for the team. Someone else deploys them live.'}
            </p>
            <p className="muted small">
              {editor.label} · this device stays connected until {new Date(editor.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
            <Link className="btn btn-primary btn-lg" href="/studio">
              Choose a campus
            </Link>
          </>
        ) : state === 'offline' ? (
          <>
            <h1>Campus One can’t be reached</h1>
            <p>Your link is kept on this device. Check your connection, then try again.</p>
            <button className="btn btn-primary btn-lg" onClick={() => void check()}>
              Try again
            </button>
          </>
        ) : (
          <>
            <h1>{state === 'ended' ? 'This link has ended' : 'You need a map link'}</h1>
            <p>Ask a Campus One admin for one. They make it in the dashboard under Maps, and it opens this page.</p>
            <Link className="btn btn-lg" href="/studio">
              Look around without saving
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
