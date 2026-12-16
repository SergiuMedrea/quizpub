import type { EventEnvelope, LeaderboardDto, LeaderboardEntry, LeaderboardUpdatedPayload, PackDto, RoomDto, TokenPairResponse } from '@quizpub/contracts';
import { api, ApiError, followGame, resultsCardUrl, secondsLeft } from '@quizpub/web-common';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

/**
 * Host micro frontend: log in, create a room from a pack, run the game (start / next / end),
 * watch players join and the leaderboard change live, and show the results card at the end.
 * REST for every action, Socket.IO for every change pushed by the backend.
 */
interface Session {
  token: string;
  roomId?: string;
}
const KEY = 'quizpub.host';
const load = (): Session | null => JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
const save = (s: Session | null) => (s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY));

export default function HostApp() {
  const [session, setSession] = useState<Session | null>(load);
  const update = (s: Session | null) => {
    save(s);
    setSession(s);
  };
  if (!session) return <Login onToken={(token) => update({ token })} />;
  return session.roomId ? (
    <RunGame session={session} roomId={session.roomId} onLeave={() => update({ token: session.token })} onLogout={() => update(null)} />
  ) : (
    <CreateRoom token={session.token} onCreated={(roomId) => update({ ...session, roomId })} onLogout={() => update(null)} />
  );
}

function Login({ onToken }: { onToken: (token: string) => void }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const body = register ? { email, password, displayName } : { email, password };
      const res = await api<TokenPairResponse>(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body });
      onToken(res.accessToken);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section>
      <h2>{register ? 'Create a host account' : 'Host login'}</h2>
      <form onSubmit={submit}>
        <input placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input placeholder="password (8+ chars)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {register && <input placeholder="display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}
        <button type="submit">{register ? 'Register' : 'Log in'}</button>
      </form>
      <p className="muted">
        <a href="#/host" onClick={() => setRegister(!register)} style={{ color: '#9fd3ff' }}>
          {register ? 'I already have an account' : 'No account yet? Register'}
        </a>
      </p>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function CreateRoom({ token, onCreated, onLogout }: { token: string; onCreated: (roomId: string) => void; onLogout: () => void }) {
  const [packs, setPacks] = useState<PackDto[]>([]);
  const [packId, setPackId] = useState('');
  const [count, setCount] = useState(5);
  const [error, setError] = useState('');

  useEffect(() => {
    api<PackDto[]>('/packs', { token })
      .then((list) => {
        setPacks(list);
        setPackId(list[0]?.id ?? '');
      })
      .catch((err: Error) => (err instanceof ApiError && err.status === 401 ? onLogout() : setError(err.message)));
  }, [token, onLogout]);

  const create = async () => {
    try {
      const room = await api<RoomDto>('/rooms', { method: 'POST', token, body: { packId, questionCount: count } });
      onCreated(room.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section>
      <h2>New quiz</h2>
      <select value={packId} onChange={(e) => setPackId(e.target.value)}>
        {packs.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.questionCount} questions)
          </option>
        ))}
      </select>
      <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value))} style={{ width: 70 }} />
      <button onClick={create} disabled={!packId}>
        Create room
      </button>
      <button onClick={onLogout} style={{ background: 'transparent' }}>
        Log out
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function RunGame({ session, roomId, onLeave, onLogout }: { session: Session; roomId: string; onLeave: () => void; onLogout: () => void }) {
  const { token } = session;
  const [room, setRoom] = useState<RoomDto | null>(null);
  const [offset, setOffset] = useState(0);
  const [board, setBoard] = useState<Array<LeaderboardEntry & { delta?: number }>>([]);
  const [live, setLive] = useState('connecting...');
  const [card, setCard] = useState('');
  const [error, setError] = useState('');
  const [, tick] = useState(0);

  const loadCard = useCallback(() => resultsCardUrl(roomId, token).then(setCard).catch(() => undefined), [roomId, token]);

  const refresh = useCallback(async () => {
    try {
      const r = await api<RoomDto>(`/rooms/${roomId}`, { token });
      setRoom(r);
      setOffset(Date.parse(r.serverTime) - Date.now());
      if (r.state === 'FINISHED') void loadCard();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onLogout();
      else setError((err as Error).message);
    }
  }, [roomId, token, onLogout, loadCard]);


  useEffect(() => {
    void refresh();
    api<LeaderboardDto>(`/games/${roomId}/leaderboard`, { token })
      .then((l) => setBoard(l.entries))
      .catch(() => undefined);
    const onEvent = (event: EventEnvelope) => {
      if (event.type === 'LeaderboardUpdated') setBoard((event.payload as LeaderboardUpdatedPayload).top);
      else if (event.type === 'ResultsCardReady') void loadCard();
      else void refresh(); // PlayerJoined, QuestionOpened, QuestionClosed, GameFinished
    };
    const stop = followGame(token, roomId, onEvent, setLive);
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [roomId, token, refresh, loadCard]);

  const command = async (name: 'start' | 'next' | 'end') => {
    try {
      setRoom(await api<RoomDto>(`/rooms/${roomId}/${name}`, { method: 'POST', token }));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!room) return <section>{error ? <p className="error">{error}</p> : 'Loading room...'}</section>;
  const q = room.currentQuestion;

  return (
    <>
      <section>
        <div className="muted">
          Room code ({room.packName}) · {live}
        </div>
        <div className="code">{room.code}</div>
        <div className="muted">
          Players open this page, choose Play and type the code. State: {room.state}
          {q ? ` · question ${q.number} of ${room.questionCount}` : ''}
        </div>
        <p>
          {room.state === 'LOBBY' && (
            <button onClick={() => command('start')} disabled={room.players.length === 0}>
              Start game
            </button>
          )}
          {(room.state === 'QUESTION_OPEN' || room.state === 'QUESTION_CLOSED') && (
            <>
              <button onClick={() => command('next')}>{room.state === 'QUESTION_OPEN' ? 'Skip question' : 'Next question'}</button>
              <button onClick={() => command('end')} style={{ background: '#a33' }}>
                End game
              </button>
            </>
          )}
          {room.state === 'FINISHED' && <button onClick={onLeave}>New quiz</button>}
        </p>
        {error && <p className="error">{error}</p>}
      </section>

      {q && room.state !== 'FINISHED' && (
        <section>
          <h3>{q.text}</h3>
          <ol>
            {q.options.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ol>
          <div className="muted">{q.closed ? 'Closed' : `${secondsLeft(q.closesAt, offset)} s left`}</div>
        </section>
      )}

      <section>
        <h3>{room.state === 'LOBBY' ? `Players (${room.players.length})` : 'Leaderboard'}</h3>
        {room.state === 'LOBBY' ? (
          <p>{room.players.map((p) => p.nickname).join(', ') || 'Waiting for players...'}</p>
        ) : (
          <Board entries={board} />
        )}
        {room.state === 'FINISHED' && (card ? <img className="card" src={card} alt="Results card" /> : <p className="muted">Rendering the results card...</p>)}
      </section>
    </>
  );
}

function Board({ entries }: { entries: Array<LeaderboardEntry & { delta?: number }> }) {
  if (entries.length === 0) return <p className="muted">No scores yet: questions are scored when they close.</p>;
  return (
    <table>
      <tbody>
        {entries.map((e) => (
          <tr key={e.playerId}>
            <td>{e.rank}.</td>
            <td>{e.nickname}</td>
            <td className="num">
              {e.score}
              {e.delta ? ` (+${e.delta})` : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
