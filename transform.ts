export const hour = 3600000,
  day = 24 * hour;
export const flows = [
  "weather/current",
  "weather/forecast",
  "air/forecast",
  "air/history-pair",
] as const;
export type Flow = (typeof flows)[number];
export type Point = { latitude: number; longitude: number };
export const iso = (ms: number) => new Date(ms).toISOString();
export const pollutants = ["pm25", "pm10", "so2", "no2", "o3"] as const;
type Field<T> =
  | { state: "valid"; value: T }
  | { state: "absent" | "null" | "invalid" };
export type Row = {
  validAt: string;
  ugM3: Record<(typeof pollutants)[number], Field<number>>;
};
type Condition =
  | "clear"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "thunder"
  | "other";
type Weather = {
  validAt: string;
  temperatureC: Field<number>;
  humidityPct: Field<number>;
  windKmh: Field<number>;
  windFromDeg: Field<number>;
  condition: Field<Condition>;
  weatherId?: number;
};
type Prediction = Weather & {
  precipitationMm3h: Field<number>;
  precipitationProbabilityPct: Field<number>;
};
export type Data =
  | { kind: "weather.current"; sample: Weather }
  | { kind: "weather.forecast"; samples: Prediction[] }
  | { kind: "air.forecast"; samples: Row[] }
  | { kind: "air.historyPair"; hour: string; samples: [Row, Row] };
export interface Job {
  flow: Flow;
  point: Point;
  slot: number;
}
export const defaults = {
  fresh: [hour / 4, 3 * hour, hour, hour],
  retention: [day, 5 * day, 4 * day, day],
};
export type Policy = typeof defaults;
export function job(flow: Flow, point: Point, now: number): Job {
  const size = [hour / 4, 3 * hour, hour, hour][flows.indexOf(flow)];
  const round = (n: number) => Number(n.toFixed(2));
  return {
    flow,
    slot: Math.floor(now / size) * size,
    point: flow.startsWith("weather")
      ? { latitude: round(point.latitude), longitude: round(point.longitude) }
      : { latitude: point.latitude, longitude: point.longitude },
  };
}
export type Code =
  | "badInput"
  | "unknownRoute"
  | "wrongMethod"
  | "tooLarge"
  | "wrongMediaType"
  | "rateLimited"
  | "quota"
  | "upstreamInvalid"
  | "unavailable"
  | "timeout";
export class Failure extends Error {
  status: number;
  code: Code;
  retry: number | null;
  constructor(status: number, code: Code, retry: number | null = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.retry = retry;
  }
}
export function object(x: unknown): Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : {};
}
export function point(x: unknown): Point | null {
  const { latitude, longitude } = object(x);
  return typeof latitude === "number" &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === "number" &&
    Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}
function numeric(
  x: unknown,
  min = -Infinity,
  max = Infinity,
  f = (n: number) => n,
): Field<number> {
  if (x === undefined) return { state: "absent" };
  if (x === null) return { state: "null" };
  if (
    typeof x !== "number" ||
    !Number.isFinite(x) ||
    x < min ||
    x > max ||
    !Number.isFinite(f(x))
  )
    return { state: "invalid" };
  return { state: "valid", value: f(x) };
}
function weather(r: Record<string, unknown>, validAt: string): Weather {
  const m = object(r.main),
    w = object(r.wind);
  const id = Array.isArray(r.weather) ? object(r.weather[0]).id : r.weather;
  const cond = numeric(id, 0, 999);
  const groups: Partial<Record<number, Condition>> = {
    2: "thunder",
    3: "drizzle",
    5: "rain",
    6: "snow",
  };
  const condition: Field<Condition> =
    cond.state === "valid"
      ? {
          state: "valid" as const,
          value:
            cond.value === 800
              ? "clear"
              : cond.value >= 801 && cond.value <= 804
                ? "cloud"
                : cond.value === 741
                  ? "fog"
                  : (groups[Math.floor(cond.value / 100)] ?? "other"),
        }
      : cond;
  return {
    validAt,
    temperatureC: numeric(m.temp),
    humidityPct: numeric(m.humidity, 0, 100),
    windKmh: numeric(w.speed, 0, Infinity, (n) => n * 3.6),
    windFromDeg: numeric(w.deg, 0, 360, (n) => n % 360),
    condition,
    // Preserve the primary code only. Legacy scalar inputs still feed condition.
    ...(Array.isArray(r.weather) && cond.state === "valid" && Number.isInteger(cond.value)
      ? { weatherId: cond.value }
      : {}),
  };
}
function timestamp(x: unknown) {
  if (
    typeof x !== "number" ||
    !Number.isSafeInteger(x) ||
    !Number.isFinite(new Date(x * 1000).getTime())
  )
    throw new Failure(502, "upstreamInvalid");
  return x * 1000;
}
function precipitation(r: Record<string,unknown>, validForecast: boolean): Field<number> {
  const component = (source: unknown): Field<number> => {
    if (source === undefined) return {state:"absent"};
    if (source === null) return {state:"null"};
    if (typeof source !== "object" || Array.isArray(source)) return {state:"invalid"};
    if (!("3h" in source)) return {state:"invalid"};
    return numeric((source as Record<string,unknown>)["3h"], 0);
  };
  const rain = component(r.rain);
  const snow = component(r.snow);
  if (rain.state === "absent" && snow.state === "absent") {
    return validForecast ? {state:"valid", value:0} : {state:"invalid"};
  }
  if (rain.state === "absent") return snow;
  if (snow.state === "absent") return rain;
  if (rain.state !== "valid") return rain;
  if (snow.state !== "valid") return snow;
  return {state:"valid", value:rain.value+snow.value};
}

export function normalize(j: Job, raw: unknown): Data {
  const root = object(raw),
    current = j.flow === "weather/current",
    meteo = j.flow.startsWith("weather");
  const rows = current ? [root] : root.list;
  if (!Array.isArray(rows) || !rows.length || rows.length > (meteo ? 40 : 96))
    throw new Failure(502, "upstreamInvalid");
  const times = rows.map((r) => timestamp(object(r).dt));
  const step = meteo ? 3 * hour : hour;
  if (
    !current &&
    times.some(
      (t, i) =>
        t % hour !== 0 ||
        (i > 0 && (t <= times[i - 1] || (t - times[i - 1]) % step !== 0)),
    )
  )
    throw new Failure(502, "upstreamInvalid");
  if (meteo) {
    const samples = rows.map((entry, i) => {
      const r = object(entry);
      const sample = weather(r, iso(times[i]));
      const probability = numeric(r.pop, 0, 1, (n) => 100 * n);
      const validForecast = probability.state === "valid" || Object.values(sample).some(
        field => typeof field === "object" && field.state === "valid",
      );
      return {
        ...sample,
        precipitationMm3h: precipitation(r, validForecast),
        precipitationProbabilityPct: probability,
      };
    });
    if (
      !samples.some((s) =>
        Object.entries(s).some(
          ([k, v]) =>
            (!current || !k.startsWith("precipitation")) &&
            typeof v === "object" &&
            v.state === "valid",
        ),
      )
    )
      throw new Failure(502, "upstreamInvalid");
    if (current) {
      const {
        validAt,
        temperatureC,
        humidityPct,
        windKmh,
        windFromDeg,
        condition,
        weatherId,
      } = samples[0];
      return {
        kind: "weather.current",
        sample: {
          validAt,
          temperatureC,
          humidityPct,
          windKmh,
          windFromDeg,
          condition,
          ...(weatherId === undefined ? {} : { weatherId }),
        },
      };
    }
    return { kind: "weather.forecast", samples };
  }
  const samples = rows.map((entry, i) => {
    const c = object(object(entry).components);
    return {
      validAt: iso(times[i]),
      ugM3: {
        pm25: numeric(c.pm2_5, 0),
        pm10: numeric(c.pm10, 0),
        so2: numeric(c.so2, 0),
        no2: numeric(c.no2, 0),
        o3: numeric(c.o3, 0),
      },
    };
  });
  if (
    !samples.some((s) => Object.values(s.ugM3).some((v) => v.state === "valid"))
  )
    throw new Failure(502, "upstreamInvalid");
  if (j.flow === "air/forecast") return { kind: "air.forecast", samples };
  if (times.length !== 2 || times[0] !== j.slot - hour || times[1] !== j.slot)
    throw new Failure(502, "upstreamInvalid");
  return {
    kind: "air.historyPair",
    hour: iso(j.slot),
    samples: [samples[0], samples[1]],
  };
}
export function envelope(
  j: Job,
  raw: unknown,
  now: number,
  p: Policy,
  provider: string,
  responseId: string = crypto.randomUUID(),
) {
  const data = normalize(j, raw),
    idx = flows.indexOf(j.flow);
  const coordinates = object(
    object(raw).coord ?? object(object(raw).city).coord,
  );
  const last =
    data.kind === "air.forecast" || data.kind === "weather.forecast"
      ? Date.parse(data.samples[data.samples.length - 1].validAt)
      : Infinity;
  const slotSize = [hour / 4, 3 * hour, hour, hour][idx];
  const end = Math.min(
    j.slot + slotSize,
    now + p.fresh[idx],
    now + p.retention[idx],
    last,
  );
  return {
    version: 1,
    source: {
      provider,
      responseId,
      requestedPoint: j.point,
      returnedPoint: point({
        latitude: coordinates.lat,
        longitude: coordinates.lon,
      }),
      collectedAt: iso(now),
      modelIssuedAt: null,
      model: null,
      nativeGridId: null,
      attribution: [provider],
    },
    cache: {
      servedFrom: "upstream",
      cachedAt: null as string | null,
      freshUntil: iso(end),
      mobileUseUntil: iso(Math.min(last, now + p.retention[idx])),
    },
    data,
  };
}

export function delivered(batch: ReturnType<typeof envelope>, cachedAt: string | null, edgeHit: boolean) {
  return {...batch, cache: {...batch.cache, cachedAt, servedFrom: edgeHit ? "edge" : "upstream"}};
}
