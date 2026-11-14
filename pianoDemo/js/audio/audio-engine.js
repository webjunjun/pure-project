/**
 * Web Audio 钢琴合成引擎
 * 不依赖采样文件，全部由振荡器实时合成：
 * - 每个音两条略微失谐的振荡器（模拟同音三根琴弦的拍频）
 * - 滤波器包络模拟"击弦瞬间明亮、随后变暗"的频谱变化
 * - 独立的噪声瞬态模拟击弦/击槌声
 * - 固定容量声部池，超出时抢占最旧声部并淡出，避免爆音
 *
 * @param {object} [options]
 * @param {number} [options.maxVoices] 最大复音数，默认按 CPU 核数分档
 */
function createAudioEngine(options = {}) {
  const MAX_VOICES =
    options.maxVoices ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4 ? 12 : 18);
  const MIN_GAIN = 0.0001;
  const A4 = 440;

  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let voices = [];
  const waveCache = new Map();
  let volume = 0.8;

  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const midiToFreq = (midi) => A4 * Math.pow(2, (midi - 69) / 12);

  /** 把自动化曲线"冻结"在当前值，之后才能叠加新的淡出曲线 */
  function holdParam(param, time) {
    if (typeof param.cancelAndHoldAtTime === "function") {
      param.cancelAndHoldAtTime(time);
    } else {
      const current = param.value;
      param.cancelScheduledValues(time);
      param.setValueAtTime(current, time);
    }
  }

  /** 短噪声缓冲，用于击弦瞬态 */
  function createNoiseBuffer(audioCtx) {
    const length = Math.floor(audioCtx.sampleRate * 0.08);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    return buffer;
  }

  /** 按音区分档生成谐波表，低音区谐波更丰富 */
  function getWave(midi) {
    const register = midi < 48 ? "low" : midi < 72 ? "mid" : "high";
    const cached = waveCache.get(register);
    if (cached) return cached;

    const count = register === "low" ? 20 : register === "mid" ? 16 : 10;
    const power = register === "low" ? 1.45 : register === "mid" ? 1.3 : 1.1;
    const real = new Float32Array(count + 1);
    const imag = new Float32Array(count + 1);
    for (let i = 1; i <= count; i++) {
      // 偶次谐波略弱，听感更接近钢琴而非锯齿波
      imag[i] = (i % 2 === 0 ? 0.72 : 1) / Math.pow(i, power);
    }
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    waveCache.set(register, wave);
    return wave;
  }

  /** 惰性创建 AudioContext：必须在用户手势里首次调用，否则 iOS/微信会拉起静音上下文 */
  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;

    ctx = new AudioCtor({ latencyHint: "interactive" });

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 20;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;

    master = ctx.createGain();
    master.gain.value = volume * 0.85;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    noiseBuffer = createNoiseBuffer(ctx);
    return ctx;
  }

  function disposeVoice(voice) {
    voices = voices.filter((v) => v !== voice);
    voice.nodes.forEach((node) => {
      try {
        node.disconnect();
      } catch (e) {
        /* 已断开，忽略 */
      }
    });
  }

  /** 松键淡出：禁止硬停，否则会有 click 爆音 */
  function releaseVoice(voice, fade = 0.14) {
    if (voice.releasing) return;
    voice.releasing = true;

    const now = ctx.currentTime;
    const duration = Math.max(0.02, fade);
    holdParam(voice.voiceGain.gain, now);
    voice.voiceGain.gain.linearRampToValueAtTime(0, now + duration);
    holdParam(voice.toneFilter.frequency, now);
    voice.toneFilter.frequency.exponentialRampToValueAtTime(
      Math.max(220, voice.toneFilter.frequency.value * 0.55),
      now + duration
    );

    voice.sources.forEach((source) => {
      try {
        source.stop(now + duration + 0.02);
      } catch (e) {
        /* 尚未 start 或已停止 */
      }
    });
  }

  /** 声部已满时抢占最旧的一个（正在释放的不参与计数） */
  function stealVoice() {
    const active = voices.filter((voice) => !voice.releasing);
    if (active.length < MAX_VOICES) return;
    active.sort((a, b) => a.startTime - b.startTime);
    releaseVoice(active[0], 0.05);
  }

  function noteOn(midi, velocity = 0.72) {
    if (!ensureContext()) return;
    if (ctx.state === "suspended" || ctx.state === "interrupted") {
      ctx.resume();
    }

    const now = ctx.currentTime + 0.002;
    const vel = clamp(velocity, 0.05, 1);
    const freq = midiToFreq(midi);
    stealVoice();

    // 音量包络：极快起音 + 指数衰减，音符长度由音高决定
    const peak = clamp(0.34 * Math.pow(vel, 1.35), 0.01, 0.42);
    const decay = clamp(3.6 * Math.pow(261.63 / freq, 0.62), 0.6, 12);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0, now);
    voiceGain.gain.linearRampToValueAtTime(peak, now + 0.004);
    voiceGain.gain.exponentialRampToValueAtTime(peak * 0.3, now + 0.12);
    voiceGain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + decay);

    // 滤波包络：力度越大越亮，高次谐波先衰减
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = "lowpass";
    toneFilter.Q.value = 0.3;
    const openCutoff = clamp((900 + freq * 7) * (0.45 + 0.55 * vel), 1200, 16000);
    const closedCutoff = clamp(420 + freq * 1.6, 500, 4200);
    toneFilter.frequency.setValueAtTime(openCutoff, now);
    toneFilter.frequency.exponentialRampToValueAtTime(
      closedCutoff,
      now + Math.min(0.9, decay * 0.4)
    );

    const wave = getWave(midi);
    const oscA = ctx.createOscillator();
    oscA.setPeriodicWave(wave);
    oscA.frequency.setValueAtTime(freq, now);
    oscA.detune.setValueAtTime(-3 + Math.random() * 2, now);

    const oscB = ctx.createOscillator();
    oscB.setPeriodicWave(wave);
    oscB.frequency.setValueAtTime(freq, now);
    oscB.detune.setValueAtTime(4 + Math.random() * 3, now);

    const gainA = ctx.createGain();
    gainA.gain.value = 0.75;
    const gainB = ctx.createGain();
    gainB.gain.value = 0.25;

    oscA.connect(gainA);
    oscB.connect(gainB);
    gainA.connect(toneFilter);
    gainB.connect(toneFilter);
    toneFilter.connect(voiceGain);
    voiceGain.connect(master);

    // 击弦瞬态：一小段带通噪声
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = clamp(freq * 5, 1200, 6000);
    noiseFilter.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.16 * vel, now);
    noiseGain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.05);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(voiceGain);

    const voice = {
      midi,
      startTime: now,
      releasing: false,
      voiceGain,
      toneFilter,
      sources: [oscA, oscB, noise],
      nodes: [oscA, gainA, oscB, gainB, toneFilter, voiceGain, noise, noiseFilter, noiseGain],
    };

    oscA.onended = () => disposeVoice(voice);
    voices.push(voice);

    oscA.start(now);
    oscB.start(now);
    noise.start(now);
    const stopAt = now + decay + 0.12;
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    noise.stop(Math.min(stopAt, now + 0.09));
  }

  /** 释放该音的所有声部（同一音高可能因踏板重复触发而叠加） */
  function noteOff(midi) {
    if (!ctx) return;
    voices
      .filter((voice) => voice.midi === midi && !voice.releasing)
      .forEach((voice) => releaseVoice(voice));
  }

  /** 切后台 / 来电 / 输出中断时清空所有声部，防止"卡住的音" */
  function panic() {
    if (!ctx) return;
    voices.forEach((voice) => releaseVoice(voice, 0.03));
  }

  function resume() {
    ensureContext();
    if (ctx && ctx.state !== "running") ctx.resume();
  }

  function setVolume(value) {
    volume = clamp(value, 0, 1);
    if (master) master.gain.setTargetAtTime(volume * 0.85, ctx.currentTime, 0.02);
  }

  return {
    noteOn,
    noteOff,
    panic,
    resume,
    setVolume,
    get state() {
      return ctx ? ctx.state : "closed";
    },
    get latency() {
      if (!ctx) return 0;
      return (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    },
  };
}
