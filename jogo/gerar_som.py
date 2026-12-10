"""Trilha sonora sintetizada (sem arquivos externos) para as animações da caixa surpresa."""
import numpy as np, wave, os, subprocess
SR = 44100
rng = np.random.default_rng(7)

def _env(n, a=0.005, r=0.3):
    t = np.arange(n) / SR
    return np.minimum(t / a, 1) * np.exp(-t / r)

def _mix(buf, snd, t0, g=1.0):
    i = int(t0 * SR); j = min(len(buf), i + len(snd))
    if i < len(buf): buf[i:j] += snd[:j - i] * g

def _sino(freq, dur=1.2, r=0.35):
    n = int(dur * SR); t = np.arange(n) / SR
    s = np.sin(2*np.pi*freq*t) + .5*np.sin(2*np.pi*freq*2.01*t) + .25*np.sin(2*np.pi*freq*3.97*t)
    return s * _env(n, .003, r)

def _baque(f=90, dur=.18):
    n = int(dur * SR); t = np.arange(n) / SR
    return np.sin(2*np.pi*(f + 60*np.exp(-t*40))*t) * _env(n, .002, .06)

def _ruido(dur, f0, f1, g=1.0):          # "whoosh": ruído filtrado com varredura
    n = int(dur * SR); x = rng.standard_normal(n); t = np.linspace(0, 1, n)
    fc = f0 + (f1 - f0) * t; y = np.zeros(n); a = np.exp(-2*np.pi*fc/SR)
    for k in range(1, n): y[k] = (1 - a[k]) * x[k] + a[k] * y[k-1]
    env = np.sin(np.pi * t) ** 1.5
    return y / (np.abs(y).max() + 1e-9) * env * g

MUSICA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "farmanutri-playback.mp3")

def _musica():   # refrão "FARMANUTRI" enviado pela loja (mono, 44,1 kHz)
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", MUSICA, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(float) / 32768

def gerar_wav(ganhou, caminho, dur):
    usa_musica = ganhou and os.path.exists(MUSICA)
    buf = np.zeros(int(dur * SR))
    for k in range(5):                                   # balanço da caixa
        _mix(buf, _baque(85 + 8*k), .12 + k*.21, .55 + .08*k)
    _mix(buf, _baque(140, .12), 1.0, .9)                 # estalo da tampa
    _mix(buf, _ruido(.55, 500, 3500, .45), 1.0)
    if usa_musica:                                       # jingle entra com a tampa e termina junto com o vídeo
        m = _musica(); m = m[:int((dur - .5) * SR)]
        _mix(buf, m * np.minimum(1, np.arange(len(m)) / (.03 * SR)), .5, 1.0)
        buf[:int(1.0 * SR)] *= .6                        # balanço mais baixo
    elif ganhou:
        t = np.arange(int(.9*SR)) / SR                   # brilho subindo
        _mix(buf, np.sin(2*np.pi*(500 + 1100*t/.9)**1 * t) * np.sin(np.pi*t/.9) * .18, 1.5)
        for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):   # fanfarra C-E-G-C
            _mix(buf, _sino(f, 1.4, .45), 1.9 + i*.12, .5)
        for f in (523.25, 659.25, 783.99):                          # acorde final
            _mix(buf, _sino(f, 2.2, .9), 2.4, .22)
        for k in range(3):                                          # giros do logo
            _mix(buf, _ruido(.7, 800, 2500, .12), 1.9 + k*.85)
        for tp in np.arange(2.5, dur - .6, .33):                    # faíscas
            _mix(buf, _sino(float(rng.choice([1568, 2093, 2637, 3136])), .5, .12), tp + rng.uniform(0, .1), .13)
    else:
        n = int(1.3*SR); t = np.arange(n) / SR              # "uóóó" descendente
        f = 330 - 110*t/1.3 + 6*np.sin(2*np.pi*6*t)
        ph = 2*np.pi*np.cumsum(f)/SR
        s = (np.sin(ph) + .4*np.sin(2*ph)) * np.minimum(t/.05, 1) * np.exp(-t/1.1)
        _mix(buf, s, 1.5, .5)
        _mix(buf, _baque(70, .3), 2.9, .5)
    buf = np.tanh(buf * 1.1) * .85
    fade = np.minimum(1, np.linspace(0, 1, len(buf))[::-1] * 40)   # fecha o final sem estalo
    buf *= fade
    with wave.open(caminho, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((buf * 32767).astype(np.int16).tobytes())
