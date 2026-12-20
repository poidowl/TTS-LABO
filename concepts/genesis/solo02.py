"""Symbolic kana gestures -> shared vocal body -> 132-byte Genesis FS01."""
from dataclasses import dataclass
import math
import struct
import numpy as np
from independent import manual, level


@dataclass(frozen=True)
class Event:
    symbol: str
    hops: int
    start_hz: float
    end_hz: float


def resolve(reading):
    """Pronunciation kana only. Time and pitch, no spectral settings."""
    units = [cv for cv, _, _ in manual(reading)]
    events = []
    pending = 0
    for i, (c, v) in enumerate(units):
        if v == "cl":
            pending += 8
            continue
        c = {("s","i"):"sh", ("t","i"):"ch", ("t","u"):"ts",
             ("z","i"):"j", ("d","i"):"j", ("d","u"):"z",
             ("h","u"):"f"}.get((c,v),c)
        c = {"sy":"sh","zy":"j","ty":"ch","dy":"j"}.get(c,c)
        glide = c.endswith("y") and len(c)>1
        if glide:
            c = c[:-1]
        def pitch(j):
            x = j/len(units)
            return 218 + min(j,1)*28 - 31*x - 14*x**5 + 6*math.sin(j*1.36)
        f, g = pitch(i), pitch(i+1)
        long_fricative = c in ("s","sh","h","f")
        if pending and not long_fricative:
            events.append(Event("cl",pending,f,f))
        if c:
            length = {"s":10,"sh":10,"f":7,"h":6,"r":3,"n":6,"m":6,
                      "w":4,"y":4,"ts":10,"ch":10}.get(c,7)
            events.append(Event(c,length+(pending if long_fricative else 0),f,f))
        pending = 0
        if glide:
            events.append(Event("y",3,f,f))
        next_c = units[i+1][0] if i+1<len(units) else ""
        if v=="N":
            v = "m" if next_c in ("p","b","m") else "n" if next_c in ("t","d","n") else v
        short = v in ("i","u") and c in ("k","s","sh","t","h","f","ts","ch")
        length = 13 if i+1==len(units) else 10 if not c else 7 if short else 9
        if short and next_c in ("k","s","t","h","p"):
            length = 4
        events.append(Event(v,length,f,g))
    if pending:
        events.append(Event("cl",pending,pitch(len(units)),pitch(len(units))))
    return events


# Hand-designed, shared acoustic targets. No measured speaker table.
TARGET = dict(a=(875,1610,3050),i=(340,2770,3530),u=(415,1640,3030),
              e=(570,2260,3050),o=(550,1050,2840),N=(285,1270,2450),
              m=(275,1000,2490),n=(290,1950,2750),y=(325,2650,3290),
              w=(365,990,2420),r=(440,1710,2560))
FREQUENCIES = 400*30**((np.arange(36)+.5)/36)-200
H = np.arange(1,25)


def bell(freq, centre, width):
    return np.exp(-.5*((freq-centre)/width)**2)


def body(events):
    """Interpolate tract state. One phase clock through all connected gestures."""
    rows = np.zeros((sum(e.hops for e in events)+16,132),"u1")
    if not events or len(rows)>3000:
        raise ValueError("invalid length")
    phase, prev_f0, tract, t = 0., events[0].start_hz, None, 8
    for i,e in enumerate(events):
        s = e.symbol
        if s not in TARGET and s not in {"cl","s","sh","h","f","v","z","j","ts","ch","k","t","p","g","b","d"}:
            raise ValueError(s)
        nxt = next((a.symbol for a in events[i+1:] if a.symbol in TARGET),"a")
        goal = np.array(TARGET.get(s,TARGET[nxt]),float)
        if s in ("b","p","f","v"):
            goal[1] = 1100
        elif s in ("d","t","z","s","ts"):
            goal[1] = 1900
        elif s in ("g","k"):
            goal[1] = (goal[1]+2600)/2
        if tract is None:
            tract = goal
        for j in range(e.hops):
            u = (j+.5)/e.hops
            tract = tract + (goal-tract)*np.array([.62,.49,.52])
            f0 = e.start_hz+(e.end_hz-e.start_hz)*u
            phase = (phase + .005*(f0+prev_f0))%1
            prev_f0 = f0
            row = rows[t]
            t += 1
            if s=="cl":
                continue
            voicing, jet = 1., np.zeros(36)
            if s in ("s","sh","z","j","ts","ch"):
                if s in ("ts","ch") and j<3:
                    continue
                front = s in ("s","ts","z")
                jet = (.023*bell(FREQUENCIES,7100 if front else 4300,1350)
                       + .002*bell(FREQUENCIES,8600,2100))*math.sin(math.pi*u)**.5
                voicing = .36 if s in ("z","j") else 0.
            elif s in ("k","t","p","g","d","b"):
                voiced = s in ("g","d","b")
                voicing = (.17 if j<e.hops-2 else .5) if voiced else 0.
                rel = j-(e.hops-3)
                if rel>=0:
                    centre = 1100 if s in ("p","b") else 3600 if s in ("t","d") else goal[1]
                    jet = (.028*bell(FREQUENCIES,centre,730)+.004*bell(FREQUENCIES,6500,2600))*math.exp(-rel)
            elif s in ("h","f","v"):
                jet = .009*(bell(FREQUENCIES,tract[1],620)+bell(FREQUENCIES,4600,2400))
                voicing = .25 if s=="v" else 0.
            elif s=="r":
                voicing = .07 if j==1 else .58
            elif s in ("n","m","N"):
                voicing = .37
            if voicing:
                f = np.rint(f0*H*4)/4
                # Glottal rolloff, moving resonances and a shared high-frequency tail.
                env = (.055 + sum(w*bell(f,p,bw) for p,w,bw in
                    zip(tract,(1.,.85,.53),(105,145,200))) + .14*bell(f,4100,350))
                amp = env/H**.79
                amp *= .091*voicing/np.linalg.norm(amp)
                atoms = row[:96].reshape(24,4)
                q = (4*f).astype(int)
                atoms[:,0],atoms[:,1],atoms[:,2] = q%256,q//256,level(amp)
                atoms[:,3] = np.rint(256*phase*H).astype(int)%256
                atoms[atoms[:,2]==0] = 0
                jet += .00045*voicing*bell(FREQUENCIES,3800,1700)
            row[96:] = level(jet)
    return struct.pack("<4sIII",b"FS01",48000,len(rows)*480,len(rows))+rows.tobytes()


def score(reading):
    return body(resolve(reading))
