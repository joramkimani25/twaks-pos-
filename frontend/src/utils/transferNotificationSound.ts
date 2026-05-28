/** Stock-out transfer alert (public/mixkit-clear-announce-tones-2861.wav) */
export const TRANSFER_STOCK_OUT_SOUND_URL = '/mixkit-clear-announce-tones-2861.wav';

let audio: HTMLAudioElement | null = null;

function getAudio(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio(TRANSFER_STOCK_OUT_SOUND_URL);
    audio.preload = 'auto';
  }
  return audio;
}

/** Play once; browsers may block until the user has interacted with the page. */
export async function playStockOutTransferSound(): Promise<void> {
  try {
    const el = getAudio();
    el.currentTime = 0;
    await el.play();
  } catch {
    /* autoplay policy or missing file */
  }
}

let unlockBound = false;

/** Call once so later alert sounds are allowed (browser autoplay policy). */
export function bindTransferSoundUnlock(): void {
  if (unlockBound || typeof document === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const el = getAudio();
    el.volume = 1;
    void el.play()
      .then(() => {
        el.pause();
        el.currentTime = 0;
      })
      .catch(() => {});
    document.removeEventListener('pointerdown', unlock);
    document.removeEventListener('keydown', unlock);
  };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
}
