// Sędzia: czyta po angielsku tylko wynik zakończonej kolejki (synteza mowy telefonu).
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const small = n => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''));

// Kawałki wypowiedzi z tempem i wysokością głosu: im lepszy wynik, tym wolniej i bardziej podniośle.
export function call(score) {
  if (!score) return [{ text: 'No score', rate: 0.95, pitch: 0.9 }];
  if (score === 180) return [{ text: 'One hundred', rate: 0.55, pitch: 1 }, { text: 'and eighty!', rate: 0.45, pitch: 1.4 }];
  if (score < 100) return [{ text: small(score), rate: 0.95, pitch: 1 }];
  const rest = score % 100, big = score >= 140;
  return [{ text: `One hundred${rest ? ' and ' + small(rest) : ''}${big ? '!' : ''}`, rate: big ? 0.65 : 0.8, pitch: big ? 1.2 : 1.05 }];
}
export const GAME_SHOT = [{ text: 'Game shot!', rate: 0.75, pitch: 1.15 }];

export function say(parts) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const en = speechSynthesis.getVoices().map(v => [v, v.lang.replace('_', '-').toLowerCase()]).filter(([, l]) => l.startsWith('en'));
  const voice = (en.find(([v, l]) => l === 'en-gb' && v.localService) ?? en.find(([, l]) => l === 'en-gb') ?? en[0])?.[0];
  for (const { text, rate, pitch } of parts) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice?.lang ?? 'en-GB'; if (voice) u.voice = voice;
    u.rate = rate; u.pitch = pitch;
    speechSynthesis.speak(u);
  }
}
