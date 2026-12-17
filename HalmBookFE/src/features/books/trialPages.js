export const TRIAL_PAGE_LIMIT = 3;

export function trialPageCount(...counts) {
    return Math.min(TRIAL_PAGE_LIMIT, ...counts.map(Number).filter(n => Number.isInteger(n) && n > 0));
}
