import { localISO } from "./plan";

/* The opening moment plays once a day: the first time the site loads on a given day, the plan heading decodes and
   the key figures count up from zero while their bars fill. Every later load that day, and every plan or view switch,
   shows them settled, so the numbers can be read at a glance. */

const KEY = "abr-intro-day";

const FIRST_TODAY = (() => {
  try {
    const today = localISO();
    const seen = localStorage.getItem(KEY);
    localStorage.setItem(KEY, today);
    return seen !== today;
  } catch {
    return true;
  }
})();

/** The intro's window: a part of the page mounted in the first seconds of the day's first load plays it. */
const WINDOW_MS = 4000;

/** Whether something mounting now should play the opening (decode, count-up, bar fill). */
export const introNow = () => FIRST_TODAY && performance.now() < WINDOW_MS;
