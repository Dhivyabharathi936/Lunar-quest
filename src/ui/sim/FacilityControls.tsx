import { CONSUMERS, CONSUMER_IDS, SIM } from '../../sim/constants';
import { computeIndicators } from '../../sim/indicators';
import { powerCapacityKw, solarOutputKw } from '../../sim/PowerAllocationEngine';
import { useSimStore } from '../../store/simStore';
import type { FacilityId } from '../../data/facilities';
import type { ConsumerId } from '../../sim/types';
import { SpaceWeatherPanel } from '../space/SpaceWeatherPanel';
import { ChangeCard, ForecastCard, LevelSlider, ResourceRow, Section, SettingSlider } from './SimWidgets';

const CONSUMER_COLORS: Record<ConsumerId, string> = {
  essentials: '#94a3b8',
  oxygen: '#38e1ff',
  water: '#4aa8ff',
  comms: '#b18cff',
  greenhouse: '#5cf28a',
  rover: '#ff5d8f',
};

function HabitatControls() {
  return (
    <>
      <Section title="Life support controls">
        <LevelSlider id="essentials" />
        <LevelSlider id="oxygen" />
        <LevelSlider id="water" />
      </Section>
      <Section title="Supplies">
        <ResourceRow k="oxygenKg" />
        <ResourceRow k="waterL" />
        <ResourceRow k="foodMeals" />
      </Section>
      <ChangeCard keys={['oxygenKg', 'waterL', 'foodMeals', 'batteryKwh']} />
      <ForecastCard keys={['oxygenKg', 'waterL', 'foodMeals']} />
    </>
  );
}

/** Stacked bar: how the available electricity is shared between systems. */
function PowerBudget() {
  const sim = useSimStore((s) => s.sim);
  const p = sim.last?.power;
  const solar = solarOutputKw(sim.environment);
  const capacity = powerCapacityKw(sim);
  const batteryCanGive = sim.resources.batteryKwh > 0.01 ? SIM.BATTERY_MAX_RATE_KW : 0;
  const scale = Math.max(solar + batteryCanGive, p?.totalDemandKw ?? 0, capacity, 1);
  return (
    <div data-testid="power-budget">
      <div className="flex justify-between text-sm">
        <span className="font-bold text-white">Power budget</span>
        <span className="tabular-nums text-slate-300">
          using <b className="text-white">{(p?.totalSuppliedKw ?? 0).toFixed(1)} kW</b>
          {p && p.shortageKw > 0.01 && <b className="text-red-300"> · {p.shortageKw.toFixed(1)} kW missing</b>}
          <span className="block text-right text-[11px] text-slate-400">
            solar {solar.toFixed(1)} kW + battery up to {batteryCanGive.toFixed(0)} kW
          </span>
        </span>
      </div>
      <div className="relative mt-1 flex h-6 overflow-hidden rounded-lg bg-space-950">
        {CONSUMER_IDS.map((id) => {
          const kw = p?.suppliedKw[id] ?? 0;
          if (kw <= 0) return null;
          return (
            <div
              key={id}
              className="flex h-full items-center justify-center text-[11px]"
              style={{ width: `${(kw / scale) * 100}%`, background: CONSUMER_COLORS[id] + 'cc' }}
              title={`${CONSUMERS[id].name}: ${kw.toFixed(1)} kW`}
            >
              {kw / scale > 0.07 ? CONSUMERS[id].icon : ''}
            </div>
          );
        })}
        {/* solar line */}
        <div className="absolute top-0 h-full w-0.5 bg-yellow-300" style={{ left: `${Math.min(100, (solar / scale) * 100)}%` }} />
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
        <span><span className="text-yellow-300">┃</span> solar limit — anything to the right of it comes from the battery</span>
      </div>
    </div>
  );
}

function PowerControls() {
  const sim = useSimStore((s) => s.sim);
  const p = sim.last?.power;
  const solar = solarOutputKw(sim.environment);
  return (
    <>
      <Section title="Electricity">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-space-950/70 p-2">
            <div className="text-xs text-slate-400">☀️ Solar panels make</div>
            <div className="text-xl font-extrabold text-yellow-200 tabular-nums" data-testid="solar-kw">{solar.toFixed(1)} kW</div>
            <div className="text-[11px] text-slate-400">
              Sunlight {Math.round(sim.environment.sunlight * 100)}% · Panels {Math.round(sim.environment.panelCondition * 100)}% clean
            </div>
          </div>
          <div className="rounded-lg bg-space-950/70 p-2">
            <div className="text-xs text-slate-400">🔋 Battery is</div>
            <div className={`text-xl font-extrabold tabular-nums ${p && p.batteryKw < -0.01 ? 'text-red-300' : 'text-emerald-300'}`}>
              {p ? (p.batteryKw > 0.01 ? `Charging` : p.batteryKw < -0.01 ? `Draining` : 'Steady') : '—'}
            </div>
            <div className="text-[11px] text-slate-400">
              {p ? `${Math.abs(p.batteryKw).toFixed(1)} kW · max ${SIM.BATTERY_MAX_RATE_KW} kW` : ''}
              {p && p.spilledKw > 0.01 ? ` · ${p.spilledKw.toFixed(1)} kW wasted (battery full)` : ''}
            </div>
          </div>
        </div>
        <ResourceRow k="batteryKwh" />
        <PowerBudget />
      </Section>
      <Section title="Share the power (most important first)">
        {CONSUMER_IDS.map((id) => (
          <LevelSlider key={id} id={id} />
        ))}
        <p className="text-[11px] text-slate-400">
          If there is not enough electricity, systems lower in this list are switched down first.
        </p>
      </Section>
      <ChangeCard keys={['batteryKwh', 'oxygenKg', 'waterL', 'foodMeals']} />
      <ForecastCard keys={['batteryKwh', 'oxygenKg', 'foodMeals']} />
    </>
  );
}

const LIMIT_TEXT = {
  light: { icon: '💡', text: 'more light (electricity)' },
  water: { icon: '💧', text: 'more water' },
  nutrients: { icon: '🧪', text: 'more nutrients' },
  none: { icon: '✅', text: '' },
};

function GreenhouseControls() {
  const gh = useSimStore((s) => s.sim.greenhouse);
  const factors = useSimStore((s) => s.sim.last?.greenhouse);
  const setGreenhouse = useSimStore((s) => s.setGreenhouse);
  const growthFactor = factors?.growthFactor ?? 0;
  const hoursLeft = growthFactor > 0 ? ((1 - gh.growth) * SIM.CROP_CYCLE_HOURS) / growthFactor : Infinity;
  const limit = LIMIT_TEXT[factors?.limiting ?? 'none'];

  return (
    <>
      <Section title="Plant care">
        <LevelSlider id="greenhouse" />
        <SettingSlider
          testId="gh-water"
          label="💧 Watering"
          value={gh.waterLevel}
          onChange={(v) => setGreenhouse('waterLevel', v)}
          cost={`uses ${(SIM.GREENHOUSE_MAX_WATER_L_PER_HOUR * gh.waterLevel).toFixed(2)} L/h`}
        />
        <SettingSlider
          testId="gh-nutrients"
          label="🧪 Nutrients"
          value={gh.nutrientLevel}
          onChange={(v) => setGreenhouse('nutrientLevel', v)}
          cost={`uses ${(SIM.GREENHOUSE_MAX_NUTRIENTS_KG_PER_HOUR * gh.nutrientLevel).toFixed(3)} kg/h`}
        />
      </Section>
      <Section title="Crop">
        <div data-testid="crop-status">
          <div className="flex justify-between text-sm">
            <span className="font-bold text-white">🌱 Growth</span>
            <span className="tabular-nums">
              <b className="text-white">{Math.round(gh.growth * 100)}%</b>
              <span className="ml-2 text-slate-400">
                {Number.isFinite(hoursLeft) ? `harvest in ~${Math.ceil(hoursLeft)} h` : 'not growing!'}
              </span>
            </span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-space-950">
            <div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: `${gh.growth * 100}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-sm">
            <span className="font-bold text-white">💚 Plant health</span>
            <b className={gh.health < 0.5 ? 'text-red-300' : 'text-white'}>{Math.round(gh.health * 100)}%</b>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-space-950">
            <div className="h-full rounded-full transition-[width]" style={{ width: `${gh.health * 100}%`, background: gh.health < 0.5 ? '#f87171' : '#86efac' }} />
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Next harvest: about {Math.round(SIM.HARVEST_MEALS * gh.health)} meals ({SIM.HARVEST_MEALS} × health).
          </div>
        </div>
        <div className="rounded-lg bg-space-950/70 p-2 text-sm" data-testid="limiting-factor">
          <div>
            Growing at <b className="text-white">{Math.round(growthFactor * 100)}%</b> speed.{' '}
            {factors?.limiting !== 'none' && factors ? (
              <span className="text-amber-200">
                {limit.icon} Plants need {limit.text} to grow faster.
              </span>
            ) : (
              <span className="text-emerald-300">Plants have everything they need!</span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Plants grow only as fast as their <b>scarcest</b> need allows: light {Math.round((factors?.lightFactor ?? 0) * 100)}%, water{' '}
            {Math.round((factors?.waterFactor ?? 0) * 100)}%, nutrients {Math.round((factors?.nutrientFactor ?? 0) * 100)}%.
          </div>
        </div>
        <ResourceRow k="foodMeals" />
        <ResourceRow k="nutrientsKg" />
        <ResourceRow k="waterL" />
      </Section>
      <ChangeCard keys={['foodMeals', 'waterL', 'nutrientsKg', 'batteryKwh', 'oxygenKg']} />
      <ForecastCard keys={['foodMeals', 'waterL', 'batteryKwh']} />
    </>
  );
}

function CommsControls() {
  const level = useSimStore((s) => s.sim.levels.comms);
  const fraction = useSimStore((s) => s.sim.last?.power.fraction.comms ?? 1);
  const strength = level * fraction;
  const status = strength >= 0.999 ? { t: 'Strong link to Earth', c: 'text-emerald-300' } : strength > 0 ? { t: 'Weak link — messages may be slow', c: 'text-amber-300' } : { t: 'No link — Earth cannot hear us', c: 'text-red-300' };
  return (
    <>
      <Section title="Antenna">
        <LevelSlider id="comms" />
        <div data-testid="comms-status" className={`font-bold ${status.c}`}>
          📶 {status.t} ({Math.round(strength * 100)}%)
        </div>
      </Section>
      <div className="rounded-xl border border-dashed border-slate-500/50 p-3 text-center text-sm text-slate-400">
        📨 Delayed messages from Mission Control arrive in Mission 6.
      </div>
      <ChangeCard keys={['batteryKwh']} />
    </>
  );
}

function RoverControls() {
  return (
    <>
      <Section title="Charging">
        <LevelSlider id="rover" />
        <ResourceRow k="roverBatteryKwh" />
      </Section>
      <ChangeCard keys={['batteryKwh', 'oxygenKg', 'foodMeals']} />
      <ForecastCard keys={['batteryKwh']} />
    </>
  );
}

function ShelterInfo() {
  const sim = useSimStore((s) => s.sim);
  const ind = computeIndicators(sim);
  return (
    <>
      <Section title="Crew safety check">
        <div className="text-2xl font-extrabold text-white" data-testid="crew-safety">
          🛡️ {ind.crewSafety.value}%
        </div>
        {ind.crewSafety.risks.length ? (
          <ul className="list-inside list-disc text-sm text-amber-200">
            {ind.crewSafety.risks.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : (
          <div className="text-sm text-emerald-300">No dangers right now. Great job, Commander!</div>
        )}
      </Section>
      <SpaceWeatherPanel />
    </>
  );
}

export function FacilityControls({ id }: { id: FacilityId }) {
  switch (id) {
    case 'habitat':
      return <HabitatControls />;
    case 'power':
      return <PowerControls />;
    case 'greenhouse':
      return <GreenhouseControls />;
    case 'comms':
      return <CommsControls />;
    case 'rover':
      return <RoverControls />;
    case 'shelter':
      return <ShelterInfo />;
  }
}
