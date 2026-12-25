import { useCallback, useEffect, useState } from 'react';

/** The current time, refreshed on an interval, for timers on orders and tables. */
export const useNow = (ms = 15000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
};

/** Remember a small preference on this device. */
export const useStored = (key, initial) => {
  const [value, setValue] = useState(() => { try { return JSON.parse(localStorage.getItem(`hss.${key}`)) ?? initial; } catch { return initial; } });
  const set = useCallback((v) => { setValue(v); localStorage.setItem(`hss.${key}`, JSON.stringify(v)); }, [key]);
  return [value, set];
};
