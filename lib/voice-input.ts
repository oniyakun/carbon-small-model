// Keep the source recording local so each effect starts from the same audio.
async function encodeVoice(buffer: AudioBuffer) {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const encoder = new Mp3Encoder(1, 24_000, 48);
  const samples = buffer.getChannelData(0);
  const blocks: BlobPart[] = [];
  const pcm = new Int16Array(1152);
  for (let offset = 0; offset < samples.length; offset += pcm.length) {
    const count = Math.min(pcm.length, samples.length - offset);
    for (let i = 0; i < count; i++) {
      const sample = Math.max(-1, Math.min(1, samples[offset + i]));
      pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
    }
    const block = encoder.encodeBuffer(pcm.subarray(0, count));
    if (block.length) blocks.push(new Uint8Array(block));
    if (blocks.length % 48 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  blocks.push(new Uint8Array(encoder.flush()));
  return new Blob(blocks, { type: "audio/mpeg" });
}

export async function processVoiceEffect(blob: Blob, effect: number) {
  const AudioContextClass =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) throw new Error("当前浏览器不支持变声");

  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const rates: Record<number, number> = {
      2: 1.28,
      3: 0.78,
      4: 1.48,
      5: 1,
      6: 1,
      7: 0.58,
    };
    const rate = rates[effect] ?? 1;
    const outputLength = Math.max(1, Math.ceil(Math.min(decoded.length, 30 * decoded.sampleRate) / rate));
    const outputRate = 24_000;
    const offline = new OfflineAudioContext(1, Math.ceil(outputLength * outputRate / decoded.sampleRate), outputRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = rate;

    if (effect === 1) {
      const carrier = offline.createGain();
      carrier.gain.value = 0.62;
      const oscillator = offline.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = 58;
      const depth = offline.createGain();
      depth.gain.value = 0.34;
      oscillator.connect(depth);
      depth.connect(carrier.gain);
      source.connect(carrier);
      carrier.connect(offline.destination);
      oscillator.start();
    } else if (effect === 4) {
      const filter = offline.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 2100;
      filter.Q.value = 1.2;
      source.connect(filter);
      filter.connect(offline.destination);
    } else if (effect === 5) {
      const filter = offline.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1450;
      filter.Q.value = 2.4;
      const compressor = offline.createDynamicsCompressor();
      source.connect(filter);
      filter.connect(compressor);
      compressor.connect(offline.destination);
    } else if (effect === 6) {
      const delay = offline.createDelay(0.1);
      delay.delayTime.value = 0.032;
      source.connect(offline.destination);
      source.connect(delay);
      delay.connect(offline.destination);
    } else if (effect === 7) {
      const delay = offline.createDelay(0.2);
      delay.delayTime.value = 0.11;
      const feedback = offline.createGain();
      feedback.gain.value = 0.41;
      const filter = offline.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1800;
      source.connect(offline.destination);
      source.connect(filter);
      filter.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(offline.destination);
    } else {
      source.connect(offline.destination);
    }

    source.start(0);
    const rendered = await offline.startRendering();
    return encodeVoice(rendered);
  } finally {
    await context.close().catch(() => undefined);
  }
}
