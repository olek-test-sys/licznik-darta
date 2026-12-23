export const num = (x, d = 1) => (x === null ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const perc = x => (x === null ? '–' : num(x, x > 0 && x < 10 ? 1 : 0) + '%');
