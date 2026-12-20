"""Generates the video's original background music and mouse-click sound (no samples, no downloads).

  python3 scripts/make-audio.py <out_dir>    (needs numpy)

Writes bgm.wav (70 s, 120 BPM, timed to the scene cuts in src/LaunchVideo.tsx) and click.wav.
Convert bgm.wav to public/audio/bgm.mp3 with: npx remotion ffmpeg -y -i bgm.wav -b:a 192k public/audio/bgm.mp3
"""
import sys, wave
import numpy as np

SR = 44100
DUR = 70.0
BEAT = 0.5          # 120 BPM
BAR = 4 * BEAT
N = int(SR * DUR)
rng = np.random.default_rng(7)

# Scene boundaries (seconds) from LaunchVideo.tsx: Hook, Reveal, Configure, Check, Fix, Release, Impact, Outro.
CUTS = [6, 14, 24, 34, 44, 55, 63]
HIT = 3.2           # "It prints." lands (Hook frame 192)

def midi(m): return 440.0 * 2 ** ((m - 69) / 12)
def t_arr(n): return np.arange(n) / SR

def lowpass(x, cutoff, taps=255):
    n = np.arange(taps) - (taps - 1) / 2
    h = np.sinc(2 * cutoff / SR * n) * np.hamming(taps)
    return np.convolve(x, h / h.sum(), mode='same')

def highpass(x, cutoff): return x - lowpass(x, cutoff)

def add(buf, start, sig, gain=1.0):
    i = int(start * SR)
    if i >= len(buf): return
    sig = sig[: len(buf) - i]
    buf[i:i + len(sig)] += gain * sig

def env_adsr(n, a, r):
    e = np.ones(n)
    na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    if na: e[:na] = np.linspace(0, 1, na)
    if nr: e[-nr:] *= np.linspace(1, 0, nr)
    return e

def saw(f, n, detune=0.0):
    ph = (t_arr(n) * f * (1 + detune)) % 1.0
    return 2 * ph - 1

# Am, F, C, G (one chord per bar)
CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
ROOTS = [45, 41, 48, 43]

L = np.zeros(N); R = np.zeros(N)
def both(start, sig, gain=1.0, pan=0.0):
    add(L, start, sig, gain * (1 - max(0, pan)))
    add(R, start, sig, gain * (1 + min(0, pan)))

# --- Hook: low drone and a noise riser into the hit
drone_n = int(HIT * SR)
drone = sum(saw(midi(33), drone_n, d) for d in (-0.004, 0, 0.004)) / 3
drone = lowpass(drone, 300) * np.linspace(0.2, 1, drone_n)
both(0, drone, 0.35)
riser_n = int(2.4 * SR)
riser = highpass(rng.standard_normal(riser_n), 1500) * np.linspace(0, 1, riser_n) ** 3
both(HIT - 2.4, riser, 0.18)

# Hit: sub drop plus a bright chord stab that rings into the reveal
def kick(n_sec=0.45, f0=110, f1=42):
    n = int(n_sec * SR); t = t_arr(n)
    f = f1 + (f0 - f1) * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)
both(HIT, kick(1.2, 140, 35), 0.9)
stab_n = int(2.6 * SR)
stab = sum(saw(midi(m + 12), stab_n, d) for m in CHORDS[0] for d in (-0.003, 0.003))
stab = lowpass(stab, 2500) * np.exp(-t_arr(stab_n) * 1.6)
both(HIT, stab, 0.06)

# --- Pad from the reveal on: one chord per bar, soft attack
def pad_bar(chord, bright):
    n = int(BAR * SR) + int(0.3 * SR)
    sig = sum(saw(midi(m), n, d) for m in chord for d in (-0.005, 0, 0.005))
    return lowpass(sig, bright) * env_adsr(n, 0.25, 0.35)
bar = 0
t = float(CUTS[0])
while t < DUR - 0.5:
    bright = 900 if t < CUTS[1] else (1600 if t < CUTS[5] else 2200)
    both(t, pad_bar(CHORDS[bar % 4], bright), 0.045, pan=0.0)
    bar += 1; t += BAR

# --- Groove sections
def bass_note(m, n_sec):
    n = int(n_sec * SR); tt = t_arr(n)
    s = np.sin(2 * np.pi * midi(m) * tt) + 0.3 * np.sin(4 * np.pi * midi(m) * tt)
    return np.tanh(1.5 * s) * env_adsr(n, 0.005, 0.08)

def pluck(m, n_sec=0.4):
    n = int(n_sec * SR); tt = t_arr(n)
    ph = (tt * midi(m)) % 1.0
    tri = 2 * np.abs(2 * ph - 1) - 1
    return tri * np.exp(-tt * 9)

def hat():
    n = int(0.06 * SR)
    return highpass(rng.standard_normal(n), 7000) * np.exp(-t_arr(n) * 80)

ARP = [0, 1, 2, 1, 2, 0, 1, 2]
t = float(CUTS[0]); step = 0
while t < CUTS[6] - 1e-6:
    b = int((t - CUTS[0]) // BAR) % 4
    in_spot = CUTS[1] <= t < CUTS[5]
    in_impact = CUTS[5] <= t < CUTS[6]
    beat_pos = step % 2 == 0
    # bass on 8ths after the reveal; on beats only during the reveal
    if t >= CUTS[1] or beat_pos:
        both(t, bass_note(ROOTS[b] - 12 + (12 if step % 4 == 3 else 0), BEAT / 2), 0.22)
    # kick on every beat in the spotlights, every other beat in the reveal and impact
    if beat_pos and (in_spot or step % 4 == 0):
        both(t, kick(), 0.55 if in_spot else 0.4)
    # hats on the off-beats from Check onwards
    if not beat_pos and t >= CUTS[2] and not in_impact:
        both(t, hat(), 0.05, pan=0.3)
    # arpeggio from Configure on, alternating sides
    if t >= CUTS[1]:
        chord = CHORDS[b]
        both(t, pluck(chord[ARP[step % 8]] + 12), 0.10, pan=0.35 if step % 2 else -0.35)
    t += BEAT / 2; step += 1

# --- Whooshes into each slide transition
def whoosh(n_sec=0.7):
    n = int(n_sec * SR)
    x = rng.standard_normal(n)
    e = np.sin(np.linspace(0, np.pi, n)) ** 2
    return lowpass(highpass(x, 600), 5000) * e
for c in CUTS[1:6]:
    both(c - 0.45, whoosh(), 0.10)

# --- Outro: final chord and sub, ringing out
end_n = int((DUR - CUTS[6]) * SR)
final = sum(saw(midi(m + o), end_n, d) for m in CHORDS[0] for o in (0, 12) for d in (-0.004, 0.004))
final = lowpass(final, 1800) * np.exp(-t_arr(end_n) * 0.55)
both(CUTS[6], final, 0.04)
both(CUTS[6], kick(1.5, 120, 33), 0.7)

# --- Simple echo for space (dotted eighth), then master
def echo(x, delay=0.375, fb=0.32, mix=0.22):
    d = int(delay * SR); y = x.copy(); tap = np.zeros_like(x)
    for k in range(1, 5):
        tap[d * k:] += x[:-d * k] * fb ** k
    return y + mix * lowpass(tap, 3500)
L, R = echo(L), echo(R, delay=0.36)
peak = max(np.abs(L).max(), np.abs(R).max())
L, R = L / peak * 0.89, R / peak * 0.89     # -1 dBFS

def write(path, left, right=None):
    right = left if right is None else right
    data = np.empty(len(left) * 2, dtype=np.int16)
    data[0::2] = np.clip(left * 32767, -32768, 32767)
    data[1::2] = np.clip(right * 32767, -32768, 32767)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())

out = sys.argv[1].rstrip('/') + '/'
write(out + 'bgm.wav', L, R)

# --- Mouse click: a sharp press and a softer release 70 ms later
def tick(n_sec, f, decay):
    n = int(n_sec * SR); tt = t_arr(n)
    body = np.sin(2 * np.pi * f * tt) * np.exp(-tt * decay)
    snap = highpass(rng.standard_normal(n), 2500) * np.exp(-tt * decay * 3)
    return 0.6 * body + 0.5 * snap
click = np.zeros(int(0.16 * SR))
press = tick(0.03, 2900, 260); release = tick(0.025, 3600, 320) * 0.45
click[:len(press)] += press
s = int(0.07 * SR); click[s:s + len(release)] += release
click = click / np.abs(click).max() * 0.8
write(out + 'click.wav', click)
print('wrote', out + 'bgm.wav', 'and', out + 'click.wav')
