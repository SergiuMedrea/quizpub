import type {
  EventEnvelope,
  JoinRoomResponse,
  LeaderboardDto,
  LeaderboardEntry,
  LeaderboardUpdatedPayload,
  PlayerResultDto,
  RoomDto,
} from '@quizpub/contracts';
import { api, ApiError, followGame, resultsCardUrl, secondsLeft } from '@quizpub/web-common';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

/**
 * Player micro frontend: join a room with its code and a nickname (guest token), answer the
 * questions as they open, see the live leaderboard and the results card at the end.
 */
interface Session {
  token: string;
  playerId: string;
  roomId: string;
  nickname: string;
}
const KEY = 'quizpub.player';
const load = (): Session | null => JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;

export default function PlayerApp() {
  const [session, setSession] = useState<Session | null>(load);
  const update = (s: Session | null) => {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
    setSession(s);
  };
  return session ? <Play session={session} onLeave={() => update(null)} /> : <Join onJoined={update} />;
}

function Join({ onJoined }: { onJoined: (s: Session) => void }) {
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api<JoinRoomResponse>(`/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`, {
        method: 'POST',
        body: { nickname },
      });
      onJoined({ token: res.accessToken, playerId: res.playerId, roomId: res.room.id, nickname });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section>
      <h2>Join a quiz</h2>
      <form onSubmit={submit}>
        <input placeholder="ROOM CODE" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} style={{ textTransform: 'uppercase', width: 110 }} />
        <input placeholder="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={24} />
        <button type="submit" disabled={!code || !nickname}>
          Join
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function Play({ session, onLeave }: { session: Session; onLeave: () => void }) {
  const { token, roomId, playerId } = session;
  const [room, setRoom] = useState<RoomDto | null>(null);
  const [offset, setOffset] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<PlayerResultDto | null>(null);
  const [board, setBoard] = useState<LeaderboardEntry[]>([]);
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
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) onLeave();
      else setError((err as Error).message);
    }
  }, [roomId, token, onLeave, loadCard]);

  const loadResult = useCallback(
    () =>
      api<PlayerResultDto>(`/games/${roomId}/players/${playerId}/result`, { token })
        .then(setResult)
        .catch(() => undefined),
    [roomId, playerId, token],
  );

  useEffect(() => {
    void refresh();
    void loadResult();
    api<LeaderboardDto>(`/games/${roomId}/leaderboard`, { token })
      .then((l) => setBoard(l.entries))
      .catch(() => undefined);
    const onEvent = (event: EventEnvelope) => {
      if (event.type === 'LeaderboardUpdated') {
        setBoard((event.payload as LeaderboardUpdatedPayload).top);
        void loadResult();
      } else if (event.type === 'ResultsCardReady') {
        void loadCard();
      } else {
        void refresh();
        if (event.type === 'QuestionClosed') void loadResult();
      }
    };
    const stop = followGame(token, roomId, onEvent, setLive);
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [roomId, token, refresh, loadResult, loadCard]);

  const answer = async (questionId: string, choice: number) => {
    setAnswers((a) => ({ ...a, [questionId]: choice }));
    try {
      await api(`/games/${roomId}/answers`, { method: 'POST', token, body: { questionId, choice } });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!room) return <section>{error ? <p className="error">{error}</p> : 'Loading...'}</section>;
  const q = room.currentQuestion;
  const open = q && !q.closed && room.state === 'QUESTION_OPEN' && secondsLeft(q.closesAt, offset) > 0;
  const chosen = q ? answers[q.questionId] : undefined;
  const last = result?.rounds.filter((r) => r.outcome !== 'pending').at(-1);

  return (
    <>
      <section>
        <div className="muted">
          {session.nickname} in room {room.code} · {live}
        </div>
        {result && (
          <p>
            Score: <strong>{result.score}</strong> · rank {result.rank} of {result.totalPlayers}
            {last && ` · last question: ${last.outcome.replace('_', ' ')} (+${last.points})`}
          </p>
        )}
        {room.state === 'LOBBY' && <p>You are in! Waiting for the host to start...</p>}
        {room.state === 'FINISHED' && (
          <>
            <p>Game over.</p>
            <button onClick={onLeave}>Leave</button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      {q && room.state !== 'FINISHED' && (
        <section>
          <div className="muted">
            Question {q.number} of {room.questionCount} · {open ? `${secondsLeft(q.closesAt, offset)} s left` : 'closed'}
          </div>
          <h3>{q.text}</h3>
          {q.options.map((o, i) => (
            <button
              key={o}
              className={`option ${chosen === i ? 'chosen' : ''}`}
              disabled={!open || chosen !== undefined}
              onClick={() => answer(q.questionId, i)}
            >
              {o}
            </button>
          ))}
          {chosen !== undefined && <div className="muted">Answer sent. Points come when the question closes.</div>}
        </section>
      )}

      {room.state !== 'LOBBY' && (
        <section>
          <h3>Leaderboard</h3>
          {board.length === 0 ? (
            <p className="muted">No scores yet.</p>
          ) : (
            <table>
              <tbody>
                {board.map((e) => (
                  <tr key={e.playerId} style={e.playerId === playerId ? { color: '#f5c518' } : undefined}>
                    <td>{e.rank}.</td>
                    <td>{e.nickname}</td>
                    <td className="num">{e.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {room.state === 'FINISHED' && card && <img className="card" src={card} alt="Results card" />}
        </section>
      )}
    </>
  );
}
