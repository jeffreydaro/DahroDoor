const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 44100;
const DURATION_SEC = 2.4;
const NUM_SAMPLES = Math.floor(SAMPLE_RATE * DURATION_SEC);
const OUTPUT_PATH = path.join(__dirname, '..', 'sounds', 'knock-chime.wav');

const dryL = new Float32Array(NUM_SAMPLES);
const dryR = new Float32Array(NUM_SAMPLES);

function addVoice({ freq, start, dur, gain, pan = 0, type = 'sine', attack = 0.015, detuneCents = 0 }) {
    const f = freq * Math.pow(2, detuneCents / 1200);
    const startIdx = Math.floor(start * SAMPLE_RATE);
    const attackSamples = Math.max(1, Math.floor(attack * SAMPLE_RATE));
    const decayRate = Math.log(1000) / dur; // -60 dB at dur seconds

    // Equal-power stereo pan law
    const angle = (pan + 1) * (Math.PI / 4);
    const gainL = gain * Math.cos(angle);
    const gainR = gain * Math.sin(angle);

    const twoPiF = 2 * Math.PI * f;
    for (let i = startIdx; i < NUM_SAMPLES; i++) {
        const t = (i - startIdx) / SAMPLE_RATE;
        if (t > dur * 1.45) break;

        // Smooth raised-cosine attack to avoid clicks
        const envAttack = (i - startIdx) < attackSamples
            ? 0.5 * (1 - Math.cos(Math.PI * (i - startIdx) / attackSamples))
            : 1;
        const envDecay = Math.exp(-decayRate * t);
        const env = envAttack * envDecay;

        const phase = twoPiF * t;
        let sample;
        if (type === 'warmTri') {
            // Soft warm Rhodes-like tone: fundamental + subtle 2nd & 3rd harmonics
            sample = Math.sin(phase) * 0.78
                + Math.sin(phase * 2) * 0.16 * Math.exp(-t * 4.5)
                + Math.sin(phase * 3) * 0.06 * Math.exp(-t * 8.0);
        } else {
            sample = Math.sin(phase);
        }

        const val = sample * env;
        dryL[i] += val * gainL;
        dryR[i] += val * gainR;
    }
}

// 1. Deep, warm low-end foundation (felt nicely on full-range desktop speakers)
addVoice({ freq: 73.42,  start: 0.00, dur: 1.75, gain: 0.21, pan:  0.00, type: 'sine',    attack: 0.045 }); // D2 sub
addVoice({ freq: 146.83, start: 0.00, dur: 1.65, gain: 0.23, pan: -0.14, type: 'sine',    attack: 0.024 }); // D3 warm body
addVoice({ freq: 220.00, start: 0.11, dur: 1.70, gain: 0.14, pan:  0.18, type: 'sine',    attack: 0.032 }); // A3 warm fifth
addVoice({ freq: 293.66, start: 0.00, dur: 1.50, gain: 0.15, pan: -0.22, type: 'warmTri', attack: 0.018 }); // D4 warmth

// 2. Velvety stereo Rhodes D5 -> A5 main chime (matches the iPhone knocker pitch)
addVoice({ freq: 587.33, start: 0.00, dur: 1.20, gain: 0.16, pan: -0.46, type: 'warmTri', attack: 0.012, detuneCents: -8 });
addVoice({ freq: 587.33, start: 0.00, dur: 1.20, gain: 0.14, pan:  0.10, type: 'sine',    attack: 0.015, detuneCents:  8 });

addVoice({ freq: 880.00, start: 0.12, dur: 1.50, gain: 0.15, pan:  0.48, type: 'warmTri', attack: 0.012, detuneCents:  8 });
addVoice({ freq: 880.00, start: 0.12, dur: 1.50, gain: 0.13, pan: -0.10, type: 'sine',    attack: 0.015, detuneCents: -8 });

// 3. Subtle Rhodes tine kiss (gentle, fast decay, never piercing)
addVoice({ freq: 1174.66, start: 0.00, dur: 0.22, gain: 0.035, pan: -0.42, type: 'sine', attack: 0.008 });
addVoice({ freq: 1760.00, start: 0.12, dur: 0.26, gain: 0.026, pan:  0.42, type: 'sine', attack: 0.008 });

// 4. Lush ambient harmonic halo (soft F#4 + A4 bloom underneath the A5)
addVoice({ freq: 369.99, start: 0.12, dur: 1.85, gain: 0.075, pan: -0.36, type: 'sine', attack: 0.095 });
addVoice({ freq: 440.00, start: 0.12, dur: 1.90, gain: 0.085, pan:  0.36, type: 'sine', attack: 0.085 });

// Warm Freeverb-style damped stereo ambient reverb
function applyChannelReverb(input, combDelays, allpassDelays, feedback = 0.80, damp = 0.48) {
    const wet = new Float32Array(input.length);

    for (const delay of combDelays) {
        const buf = new Float32Array(delay);
        let idx = 0;
        let filterStore = 0;
        for (let i = 0; i < input.length; i++) {
            const out = buf[idx];
            filterStore = out * (1 - damp) + filterStore * damp;
            buf[idx] = input[i] + filterStore * feedback;
            wet[i] += out * 0.25;
            idx = (idx + 1) % delay;
        }
    }

    let sig = wet;
    for (const delay of allpassDelays) {
        const buf = new Float32Array(delay);
        const next = new Float32Array(sig.length);
        let idx = 0;
        for (let i = 0; i < sig.length; i++) {
            const bufOut = buf[idx];
            const inp = sig[i];
            next[i] = -inp + bufOut;
            buf[idx] = inp + bufOut * 0.5;
            idx = (idx + 1) % delay;
        }
        sig = next;
    }

    // Gentle warmth lowpass on reverb tail (~3.2 kHz)
    let lp = 0;
    const alpha = 0.36;
    for (let i = 0; i < sig.length; i++) {
        lp = lp + alpha * (sig[i] - lp);
        sig[i] = lp;
    }
    return sig;
}

const wetL = applyChannelReverb(dryL, [1557, 1617, 1491, 1422], [225, 556]);
const wetR = applyChannelReverb(dryR, [1580, 1640, 1514, 1445], [248, 579]);

// Blend dry + cross-fed stereo ambient reverb + smooth tail fade
const outL = new Float32Array(NUM_SAMPLES);
const outR = new Float32Array(NUM_SAMPLES);
const fadeOutSamples = Math.floor(0.14 * SAMPLE_RATE);

let peak = 0;
for (let i = 0; i < NUM_SAMPLES; i++) {
    let l = dryL[i] * 0.72 + wetL[i] * 0.36 + wetR[i] * 0.14;
    let r = dryR[i] * 0.72 + wetR[i] * 0.36 + wetL[i] * 0.14;

    if (i >= NUM_SAMPLES - fadeOutSamples) {
        const u = (NUM_SAMPLES - 1 - i) / fadeOutSamples;
        const fade = 0.5 * (1 - Math.cos(Math.PI * u));
        l *= fade;
        r *= fade;
    }

    outL[i] = l;
    outR[i] = r;
    const m = Math.max(Math.abs(l), Math.abs(r));
    if (m > peak) peak = m;
}

// Normalize safely to -1.5 dBFS (0.84)
const norm = peak > 0 ? 0.84 / peak : 1;

// Encode 16-bit Stereo PCM WAV
const dataBytes = NUM_SAMPLES * 2 * 2; // 2 channels * 2 bytes/sample
const wav = Buffer.alloc(44 + dataBytes);

wav.write('RIFF', 0);
wav.writeUInt32LE(36 + dataBytes, 4);
wav.write('WAVE', 8);
wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16);             // PCM chunk size
wav.writeUInt16LE(1, 20);              // AudioFormat: PCM
wav.writeUInt16LE(2, 22);              // NumChannels: Stereo
wav.writeUInt32LE(SAMPLE_RATE, 24);    // SampleRate
wav.writeUInt32LE(SAMPLE_RATE * 4, 28);// ByteRate
wav.writeUInt16LE(4, 32);              // BlockAlign
wav.writeUInt16LE(16, 34);             // BitsPerSample
wav.write('data', 36);
wav.writeUInt32LE(dataBytes, 40);

let offset = 44;
for (let i = 0; i < NUM_SAMPLES; i++) {
    const sL = Math.max(-1, Math.min(1, outL[i] * norm));
    const sR = Math.max(-1, Math.min(1, outR[i] * norm));
    wav.writeInt16LE(Math.round(sL * 32767), offset);
    wav.writeInt16LE(Math.round(sR * 32767), offset + 2);
    offset += 4;
}

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, wav);
console.log(`Generated stereo chime: ${OUTPUT_PATH} (${(wav.length / 1024).toFixed(1)} KB, ${DURATION_SEC}s, peak=${peak.toFixed(3)})`);
