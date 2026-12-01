import { sessionMatches } from '../data/selectors.ts';
import { useStore } from '../data/store.ts';
import { relTime, shortId, useNow } from '../ui/format.ts';

export function EventFeed() {
  const state = useStore();
  const now = useNow();
  const events = state.events.filter((e) => sessionMatches(state.sessions[e.sessionId], state.city)).slice(0, 80);

  return (
    <section className="panel feed">
      <h2>Event feed</h2>
      {events.length === 0 ? (
        <p className="empty">No events yet.</p>
      ) : (
        <ol>
          {events.map((e) => (
            <li key={e.eventId} className={`event src-${e.source}`}>
              <span className="event-time">{relTime(e.receivedAt, now)}</span>
              <span className="event-hook">{e.hook}</span>
              {e.toolName && <span className="event-tool">{e.toolName}</span>}
              <span className="event-session" title={e.sessionId}>
                {shortId(e.agentId ?? e.sessionId)}
              </span>
              {e.source === 'demo' && <span className="badge prov prov-demo">DEMO</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
