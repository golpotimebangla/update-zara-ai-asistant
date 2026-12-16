import type { SystemReadinessReport } from '../../src/types.js';
import { runLiveSystemReadinessCheck } from './systemReadiness.js';

export type DhakaDayPeriod = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

export interface DhakaWeatherSnapshot {
  available: boolean;
  city: string;
  temperatureC?: number;
  apparentTemperatureC?: number;
  humidity?: number;
  windSpeedKmh?: number;
  weatherCode?: number;
  isDay: boolean;
  conditionBn: string;
  conditionEn: string;
  adviceBn: string;
  adviceEn: string;
  updatedAt: string;
}

export interface DhakaTimeSnapshot {
  timezone: 'Asia/Dhaka';
  iso: string;
  hour24: number;
  minute: number;
  clock12En: string;
  clockBn: string;
  dateEn: string;
  dateBn: string;
  period: DhakaDayPeriod;
  periodLabelBn: string;
  periodLabelEn: string;
  greetingBn: string;
  greetingEn: string;
}

export interface DhakaEnvironmentPayload {
  timezone: 'Asia/Dhaka';
  time: DhakaTimeSnapshot;
  weather: DhakaWeatherSnapshot;
  systemCheck: SystemReadinessReport;
  welcomeMessageBn: string;
  welcomeMessageEn: string;
}

const DHAKA_LAT = 23.8103;
const DHAKA_LON = 90.4125;
const WEATHER_TTL_MS = 10 * 60 * 1000;

let cachedWeather: { data: DhakaWeatherSnapshot; fetchedAt: number } | null = null;

function describeWmoCode(
  code: number | undefined,
  isDay: boolean,
  tempC?: number,
): {
  conditionBn: string;
  conditionEn: string;
  adviceBn: string;
  adviceEn: string;
} {
  if (code === undefined || Number.isNaN(code)) {
    return {
      conditionBn: isDay ? 'স্বাভাবিক আবহাওয়া' : 'শান্ত রাতের আবহাওয়া',
      conditionEn: isDay ? 'Fair weather' : 'Calm night',
      adviceBn: 'আপনার সব কাজ ও ডিভাইস প্রস্তুত আছে।',
      adviceEn: 'All systems and devices are ready for your command.',
    };
  }

  let conditionBn = isDay ? 'পরিষ্কার রোদেলা আকাশ' : 'পরিষ্কার আকাশ';
  let conditionEn = isDay ? 'Clear sunny sky' : 'Clear night sky';
  let adviceBn = 'কাজের জন্য চমৎকার পরিবেশ।';
  let adviceEn = 'Great conditions for your session.';

  if (code === 0) {
    conditionBn = isDay ? 'পরিষ্কার রোদেলা আকাশ' : 'পরিষ্কার তারাভরা আকাশ';
    conditionEn = isDay ? 'Clear sunny sky' : 'Clear night sky';
  } else if (code === 1 || code === 2) {
    conditionBn = 'হালকা মেঘলা আকাশ';
    conditionEn = 'Partly cloudy';
  } else if (code === 3) {
    conditionBn = 'মেঘলা আকাশ';
    conditionEn = 'Overcast clouds';
    adviceBn = 'আকাশ কিছুটা মেঘলা, আরামদায়ক পরিবেশ।';
    adviceEn = 'Mild overcast skies outside.';
  } else if (code === 45 || code === 48) {
    conditionBn = 'কুয়াশাচ্ছন্ন আবহাওয়া';
    conditionEn = 'Foggy conditions';
    adviceBn = 'বাইরে কুয়াশা থাকতে পারে, সতর্ক থাকবেন।';
    adviceEn = 'Foggy visibility outside, stay safe.';
  } else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    conditionBn = code >= 63 || code >= 81 ? 'বৃষ্টিমুখর আবহাওয়া' : 'হালকা বৃষ্টি';
    conditionEn = code >= 63 || code >= 81 ? 'Rainy weather' : 'Light rain';
    adviceBn = 'বাইরে বৃষ্টি হচ্ছে, প্রয়োজন হলে ছাতা সাথে রাখুন।';
    adviceEn = 'It is raining in Dhaka; keep an umbrella handy if heading out.';
  } else if (code >= 71 && code <= 77) {
    conditionBn = 'হিমেল আবহাওয়া';
    conditionEn = 'Cold wintry weather';
  } else if (code >= 95) {
    conditionBn = 'বজ্রসহ বৃষ্টি';
    conditionEn = 'Thunderstorm';
    adviceBn = 'বজ্রসহ বৃষ্টি হচ্ছে, নিরাপদে ঘরের ভেতরে থাকুন।';
    adviceEn = 'Thunderstorms nearby; stay safely indoors.';
  }

  if (typeof tempC === 'number') {
    if (tempC >= 33 && code <= 3) {
      adviceBn = 'বাইরে বেশ গরম, পর্যাপ্ত পানি পান করুন।';
      adviceEn = 'It is quite warm in Dhaka; stay hydrated.';
    } else if (tempC <= 16) {
      adviceBn = 'আবহাওয়া কিছুটা ঠান্ডা, আরামদায়ক গরম পোশাক রাখুন।';
      adviceEn = 'It feels cool outside; stay warm.';
    }
  }

  return { conditionBn, conditionEn, adviceBn, adviceEn };
}

export function getDhakaTimeSnapshot(
  now = new Date(),
  weatherIsDay?: boolean,
): DhakaTimeSnapshot {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '0';
  const rawHour = Number(getPart('hour'));
  const hour24 = Number.isFinite(rawHour) ? rawHour % 24 : 12;
  const minute = Number(getPart('minute')) || 0;

  const clock12En = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const clockBn = new Intl.DateTimeFormat('bn-BD', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const dateEn = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(now);

  const dateBn = new Intl.DateTimeFormat('bn-BD', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  let period: DhakaDayPeriod;
  if (hour24 >= 5 && hour24 < 12) {
    period = 'morning';
  } else if (hour24 >= 12 && hour24 < 16) {
    period = 'noon';
  } else if (hour24 >= 16 && hour24 < 18) {
    period = weatherIsDay === false ? 'evening' : 'afternoon';
  } else if (hour24 >= 18 && hour24 < 20) {
    period = 'evening';
  } else {
    period = 'night';
  }

  const periodMap: Record<
    DhakaDayPeriod,
    { labelBn: string; labelEn: string; greetingBn: string; greetingEn: string }
  > = {
    morning: {
      labelBn: 'সকাল',
      labelEn: 'Morning',
      greetingBn: 'শুভ সকাল',
      greetingEn: 'Good morning',
    },
    noon: {
      labelBn: 'দুপুর',
      labelEn: 'Noon',
      greetingBn: 'শুভ দুপুর',
      greetingEn: 'Good afternoon',
    },
    afternoon: {
      labelBn: 'বিকাল',
      labelEn: 'Afternoon',
      greetingBn: 'শুভ বিকাল',
      greetingEn: 'Good afternoon',
    },
    evening: {
      labelBn: 'সন্ধ্যা',
      labelEn: 'Evening',
      greetingBn: 'শুভ সন্ধ্যা',
      greetingEn: 'Good evening',
    },
    night: {
      labelBn: 'রাত',
      labelEn: 'Night',
      greetingBn: 'শুভ রাত',
      greetingEn: 'Good evening',
    },
  };

  const meta = periodMap[period];
  return {
    timezone: 'Asia/Dhaka',
    iso: now.toISOString(),
    hour24,
    minute,
    clock12En,
    clockBn,
    dateEn,
    dateBn,
    period,
    periodLabelBn: meta.labelBn,
    periodLabelEn: meta.labelEn,
    greetingBn: meta.greetingBn,
    greetingEn: meta.greetingEn,
  };
}

export async function fetchDhakaWeather(forceRefresh = false): Promise<DhakaWeatherSnapshot> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedWeather && nowMs - cachedWeather.fetchedAt < WEATHER_TTL_MS) {
    return cachedWeather.data;
  }

  const fallbackHour = getDhakaTimeSnapshot().hour24;
  const fallbackIsDay = fallbackHour >= 6 && fallbackHour < 18;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${DHAKA_LAT}&longitude=${DHAKA_LON}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m` +
      `&timezone=Asia%2FDhaka`;

    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        is_day?: number;
        wind_speed_10m?: number;
      };
    };

    const cur = payload.current;
    if (!cur || typeof cur.temperature_2m !== 'number') {
      throw new Error('Missing current weather fields');
    }

    const isDay = cur.is_day !== undefined ? cur.is_day === 1 : fallbackIsDay;
    const tempC = Math.round(cur.temperature_2m);
    const desc = describeWmoCode(cur.weather_code, isDay, tempC);

    const snapshot: DhakaWeatherSnapshot = {
      available: true,
      city: 'Dhaka',
      temperatureC: tempC,
      apparentTemperatureC:
        typeof cur.apparent_temperature === 'number'
          ? Math.round(cur.apparent_temperature)
          : undefined,
      humidity:
        typeof cur.relative_humidity_2m === 'number'
          ? Math.round(cur.relative_humidity_2m)
          : undefined,
      windSpeedKmh:
        typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m) : undefined,
      weatherCode: cur.weather_code,
      isDay,
      conditionBn: desc.conditionBn,
      conditionEn: desc.conditionEn,
      adviceBn: desc.adviceBn,
      adviceEn: desc.adviceEn,
      updatedAt: new Date().toISOString(),
    };

    cachedWeather = { data: snapshot, fetchedAt: nowMs };
    return snapshot;
  } catch {
    const desc = describeWmoCode(undefined, fallbackIsDay);
    return {
      available: false,
      city: 'Dhaka',
      isDay: fallbackIsDay,
      conditionBn: desc.conditionBn,
      conditionEn: desc.conditionEn,
      adviceBn: desc.adviceBn,
      adviceEn: desc.adviceEn,
      updatedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getDhakaEnvironment(
  userName = 'Jubayed',
  forceRefresh = false,
): Promise<DhakaEnvironmentPayload> {
  const weather = await fetchDhakaWeather(forceRefresh);
  const time = getDhakaTimeSnapshot(new Date(), weather.available ? weather.isDay : undefined);
  const systemCheck = runLiveSystemReadinessCheck();
  const name = (userName || '').trim();
  const bnNamePrefix = name ? ` ${name}` : '';
  const enNamePrefix = name ? ` ${name}` : '';

  const periodGreetingBn =
    time.period === 'night'
      ? `স্বাগতম${bnNamePrefix}! এখন ঢাকার রাত ${time.clockBn}।`
      : `স্বাগতম${bnNamePrefix}! ${time.greetingBn}।`;

  const weatherSentenceBn = weather.available && typeof weather.temperatureC === 'number'
    ? `ঢাকার আবহাওয়া এখন ${weather.conditionBn} এবং তাপমাত্রা ${weather.temperatureC} ডিগ্রি সেলসিয়াস। ${weather.adviceBn}`
    : `ঢাকার সময় এখন ${time.clockBn}। ${weather.adviceBn}`;

  const welcomeMessageBn = `${periodGreetingBn} ${weatherSentenceBn} ${systemCheck.summaryBn} বলুন, আজ আমি কীভাবে সাহায্য করতে পারি?`;

  const periodGreetingEn =
    time.period === 'night'
      ? `Welcome${enNamePrefix}! It is night in Dhaka (${time.clock12En}).`
      : `Welcome${enNamePrefix}! ${time.greetingEn}.`;

  const weatherSentenceEn = weather.available && typeof weather.temperatureC === 'number'
    ? `Dhaka weather is ${weather.conditionEn.toLowerCase()} at ${weather.temperatureC}°C. ${weather.adviceEn}`
    : `Current Dhaka time is ${time.clock12En}. ${weather.adviceEn}`;

  const welcomeMessageEn = `${periodGreetingEn} ${weatherSentenceEn} ${systemCheck.summaryEn} How can I help you?`;

  return {
    timezone: 'Asia/Dhaka',
    time,
    weather,
    systemCheck,
    welcomeMessageBn,
    welcomeMessageEn,
  };
}
