import { useState } from 'react';
import { useSpaceWeatherStore } from '../../store/spaceWeatherStore';
import { useSimStore } from '../../store/simStore';
import { useMissionStore } from '../../store/missionStore';
import { MISSION_BY_ID } from '../../sim/missions';
import { archiveHighlights, archiveInfo } from '../../nasa/archive';
import { planFromEvent, radiationActive, shortDate } from '../../sim/RadiationEventEngine';
import { formatSimTime } from '../../sim/initialState';
import type { SpaceWeatherEvent, SpaceWeatherType } from '../../nasa/types';
import { Section } from '../sim/SimWidgets';

const TYPE_ICON: Record<SpaceWeatherType, string> = { FLR: '☀️', CME: '💨', GST: '🧲', SEP: '🌠' };
const TYPE_NAME: Record<SpaceWeatherType, string> = {
  FLR: 'Solar flare',
  CME: 'Coronal mass ejection',
  GST: 'Geomagnetic storm',
  SEP: 'Solar energetic particles',
};

export function formatEventTime(ev: SpaceWeatherEvent): string {
  if (ev.dateOnly) return shortDate(ev.time);
  return `${shortDate(ev.time)}, ${ev.time.slice(11, 16)} UTC`;
}

function hm(hours: number) {
  const h = Math.max(0, hours);
  return `${Math.floor(h)}h ${String(Math.floor((h % 1) * 60)).padStart(2, '0')}m`;
}

/** Badge saying exactly where the space-weather data came from. */
export function FeedBadge() {
  const status = useSpaceWeatherStore((s) => s.status);
  const feed = useSpaceWeatherStore((s) => s.feed);
  if (status !== 'ready' || !feed)
    return (
      <span className="rounded-full bg-slate-600/40 px-2 py-0.5 text-xs font-bold text-slate-200" data-testid="feed-badge" data-origin="loading">
        ⏳ Asking NASA DONKI…
      </span>
    );
  const map = {
    live: { t: '🟢 Live NASA DONKI data', c: 'bg-emerald-500/20 text-emerald-200' },
    cached: { t: `🟢 NASA DONKI data (downloaded ${feed.fetchedAt?.slice(11, 16)} UTC)`, c: 'bg-emerald-500/20 text-emerald-200' },
    archive: { t: `📦 ${archiveInfo().label}`, c: 'bg-amber-500/20 text-amber-200' },
  }[feed.origin];
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${map.c}`} data-testid="feed-badge" data-origin={feed.origin}>
      {map.t}
    </span>
  );
}

function RadiationStatus() {
  const r = useSimStore((s) => s.sim.radiation);
  const t = useSimStore((s) => s.sim.timeHours);
  const exposed = useSimStore((s) => s.sim.failures.radiationExposedHours);
  const setSheltered = useSimStore((s) => s.setSheltered);

  let line: { text: string; cls: string };
  if (r.phase === 'incoming') line = { text: `☢️ ${r.level === 'warning' ? 'WARNING' : 'Watch'}: simulated storm starts in ${hm(r.startsAt - t)}`, cls: 'text-amber-200' };
  else if (r.phase === 'storm') line = { text: `☢️ Simulated radiation storm! Ends in ${hm(r.endsAt - t)}`, cls: 'text-red-300' };
  else line = { text: '✅ No radiation alert right now', cls: 'text-emerald-300' };

  return (
    <Section title="Radiation alert (simulated)">
      <div className={`font-bold ${line.cls}`} data-testid="radiation-status" data-phase={r.phase}>
        {line.text}
      </div>
      {r.sourceLabel && <div className="text-xs text-slate-400">Inspired by a real NASA event: {r.sourceLabel}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-200" data-testid="shelter-state">
          {r.crewSheltered ? '🛡️ Crew is inside the shelter' : '🧑‍🚀 Crew is working outside the shelter'}
        </span>
        {r.crewSheltered ? (
          <button className="btn-ghost px-3 py-1 text-sm" onClick={() => setSheltered(false)} data-testid="leave-shelter">
            🚪 Return to work
          </button>
        ) : (
          <button className="btn-primary px-3 py-1 text-sm" onClick={() => setSheltered(true)} data-testid="enter-shelter">
            🛡️ Move crew into shelter
          </button>
        )}
      </div>
      {exposed > 0 && (
        <div className="text-xs text-red-200" data-testid="exposed-hours">
          Time outside the shelter during storms: {exposed.toFixed(1)} h (a game number — not a radiation dose)
        </div>
      )}
      {r.crewSheltered && r.phase === 'clear' && <div className="text-xs text-slate-400">No storm now — the crew can safely go back to work.</div>}
    </Section>
  );
}

function EventRow({ ev, archived }: { ev: SpaceWeatherEvent; archived: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = useMissionStore((s) => s.run);
  const radiation = useSimStore((s) => s.sim.radiation);
  const startDrill = useSimStore((s) => s.startRadiationDrill);
  const { plan, explanation } = planFromEvent(ev);
  const drillsAllowed = !!run && run.status === 'running' && !!MISSION_BY_ID[run.missionId].allowsDrills;
  const busy = radiationActive(radiation);

  return (
    <li className="rounded-lg bg-space-950/60 p-2" data-testid="sw-event" data-type={ev.type}>
      <div className="flex items-start gap-2">
        <span className="text-xl" title={TYPE_NAME[ev.type]}>
          {TYPE_ICON[ev.type]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-white">{ev.title}</div>
          <div className="text-xs text-slate-400">
            {TYPE_NAME[ev.type]} · {formatEventTime(ev)}
            {ev.sourceLocation ? ` · Sun location ${ev.sourceLocation}` : ''}
            {ev.activeRegion ? ` · region ${ev.activeRegion}` : ''}
            {archived && ' · archived'}
          </div>
          {ev.detail && <div className="mt-0.5 text-sm text-slate-300">{ev.detail}</div>}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <button className="text-xs font-bold text-cyan-300 underline" onClick={() => setOpen(!open)} data-testid="sw-explain">
              {open ? '▾' : '▸'} What would this mean for our base?
            </button>
            {ev.link && (
              <a className="text-xs text-slate-400 underline hover:text-cyan-200" href={ev.link} target="_blank" rel="noreferrer">
                {ev.linkLabel ?? 'NASA source'} ↗
              </a>
            )}
          </div>
          {open && (
            <div className="mt-1 rounded-lg border border-cyan-300/20 bg-cyan-400/5 p-2 text-sm text-slate-200" data-testid="sw-explanation">
              <div>
                {plan ? (plan.level === 'warning' ? '☢️ Alert level: WARNING. ' : '⚠️ Alert level: WATCH. ') : '🙂 No alert. '}
                {explanation}
              </div>
              {plan && (
                <div className="mt-1 text-xs text-slate-400">
                  Game rule: storm starts {plan.leadHours} h after the alert and lasts {plan.durationHours} h (simulated times).
                </div>
              )}
              {plan && (
                <div className="mt-2">
                  <button
                    className="btn-primary px-3 py-1 text-sm"
                    disabled={!drillsAllowed || busy}
                    data-testid="sw-drill"
                    onClick={() => {
                      const r = startDrill(ev);
                      setMsg(r.started ? 'Drill started! Watch the alert at the top of the screen.' : r.explanation);
                    }}
                  >
                    ☢️ Start a practice drill
                  </button>
                  {!drillsAllowed && <div className="mt-1 text-xs text-amber-200">Practice drills are available in Mission 1 (free exploration).</div>}
                  {drillsAllowed && busy && <div className="mt-1 text-xs text-amber-200">An alert is already running.</div>}
                  {msg && <div className="mt-1 text-xs text-emerald-200">{msg}</div>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** Space-weather section of the Radiation Shelter panel. */
export function SpaceWeatherPanel() {
  const feed = useSpaceWeatherStore((s) => s.feed);
  const status = useSpaceWeatherStore((s) => s.status);
  const reload = useSpaceWeatherStore((s) => s.load);
  const [showAll, setShowAll] = useState(false);
  const [showAllArchive, setShowAllArchive] = useState(false);
  const archived = archiveHighlights();
  const live = feed && feed.origin !== 'archive' ? feed.events : [];
  const shownLive = showAll ? live : live.slice(0, 5);
  const info = archiveInfo();

  return (
    <>
      <RadiationStatus />
      <section className="rounded-xl border border-cyan-300/20 bg-space-950/60 p-3" data-testid="space-weather">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300/80">☀️ Space weather from NASA</h3>
          <FeedBadge />
        </div>

        {status === 'ready' && feed?.origin === 'archive' && (
          <div className="mt-2 rounded-lg bg-amber-400/10 p-2 text-xs text-amber-100" data-testid="fallback-reason">
            {feed.fallbackReason} {info.description}{' '}
            <button className="font-bold underline" onClick={() => reload(true)}>
              Try again
            </button>
          </div>
        )}

        {feed && feed.origin !== 'archive' && (
          <>
            <div className="mt-2 text-xs text-slate-400">
              Events reported between {feed.rangeStart} and {feed.rangeEnd} (UTC).
              {feed.failedTypes.length > 0 && ` Some types could not be loaded: ${feed.failedTypes.join(', ')}.`}
            </div>
            {live.length === 0 ? (
              <div className="mt-2 text-sm text-slate-300" data-testid="sw-quiet">The Sun has been quiet: DONKI lists no events in this period.</div>
            ) : (
              <ul className="mt-2 space-y-2" data-testid="sw-live-list">
                {shownLive.map((ev) => (
                  <EventRow key={ev.id} ev={ev} archived={false} />
                ))}
              </ul>
            )}
            {live.length > 5 && (
              <button className="mt-1 text-xs font-bold text-cyan-300 underline" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${live.length} events`}
              </button>
            )}
          </>
        )}

        <h4 className="mt-3 text-xs font-bold uppercase tracking-wider text-amber-200/80">📦 Famous past events (archived, not live)</h4>
        <ul className="mt-1 space-y-2" data-testid="sw-archive-list">
          {(showAllArchive ? archived : archived.slice(0, 6)).map((ev) => (
            <EventRow key={ev.id} ev={ev} archived />
          ))}
        </ul>
        {archived.length > 6 && (
          <button className="mt-1 text-xs font-bold text-cyan-300 underline" onClick={() => setShowAllArchive(!showAllArchive)}>
            {showAllArchive ? 'Show fewer' : `Show all ${archived.length} archived events`}
          </button>
        )}

        <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
          ℹ️ NASA’s DONKI database records what happens on the Sun and in space near Earth. It does <b>not</b> measure radiation at our base, and the
          game never shows radiation doses. Alerts here are <b>simulated</b>, using simple game rules inspired by the real events.
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          Data: NASA DONKI (Space Weather Database Of Notifications, Knowledge, Information), Community Coordinated Modeling Center, NASA Goddard Space
          Flight Center ·{' '}
          <a className="underline" href="https://kauai.ccmc.gsfc.nasa.gov/DONKI/" target="_blank" rel="noreferrer">
            DONKI
          </a>{' '}
          ·{' '}
          <a className="underline" href="https://api.nasa.gov/" target="_blank" rel="noreferrer">
            api.nasa.gov
          </a>
        </p>
      </section>
    </>
  );
}

/** Banner shown at the top of the screen while a simulated alert is running. */
export function RadiationBanner() {
  const r = useSimStore((s) => s.sim.radiation);
  const t = useSimStore((s) => s.sim.timeHours);
  if (r.phase === 'clear') return null;
  const storm = r.phase === 'storm';
  return (
    <div
      className={`glass-panel pointer-events-auto mx-auto mt-2 max-w-md px-4 py-2 text-center ${storm ? 'border-red-400' : 'border-amber-300'}`}
      data-testid="radiation-banner"
    >
      <div className={`font-display text-lg font-extrabold ${storm ? 'animate-pulse text-red-300' : 'text-amber-200'}`}>
        ☢️ {storm ? 'Radiation storm (simulated)' : r.level === 'warning' ? 'Radiation WARNING (simulated)' : 'Radiation watch (simulated)'}
      </div>
      <div className="text-sm text-slate-100">
        {storm ? `Ends in ${hm(r.endsAt - t)} (${formatSimTime(r.endsAt)})` : `Storm in ${hm(r.startsAt - t)} (${formatSimTime(r.startsAt)})`} ·{' '}
        {r.crewSheltered ? <span className="font-bold text-emerald-300">Crew is safe in the shelter ✅</span> : <span className="font-bold text-red-200">Go to the Radiation Shelter 🛡️</span>}
      </div>
    </div>
  );
}
