let context: AudioContext | null = null;

export function enableAudio(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  if (!context) {
    const AudioContextConstructor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioContextConstructor) {
      return false;
    }

    context = new AudioContextConstructor();
  }

  void context.resume();
  return true;
}

export function playTick(intensity = 1): void {
  if (!context || context.state !== 'running') {
    return;
  }

  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(1150 + Math.random() * 140, now);
  gain.gain.setValueAtTime(0.06 * intensity, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.04);
}
