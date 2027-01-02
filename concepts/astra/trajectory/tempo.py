"""Clock from fixed-size acoustic observations. No duration input to predict()."""
import numpy as np
from scipy.ndimage import gaussian_filter1d
from arc import distance
from path2 import pitch

GRID=np.linspace(0,1,33)


def sample(x):
    s=np.r_[0,np.cumsum(distance(x))]
    # Pitch and 40 bands. No phase, shimmer, knot indices or time as channels.
    y=np.column_stack((48*np.log2(pitch(x)),np.maximum(x[:,np.r_[4:32,40:52]]*.5-95,-70)))
    return s,resample(s,y)


def resample(s,y):
    return np.column_stack([np.interp(GRID*s[-1],s,c) for c in y.T])


def cues(y):
    assert y.shape==(33,41)
    f=gaussian_filter1d(y,1.6,axis=0)
    level=10*np.log10(np.sum(10**(f[:,1:29]/10),axis=1))
    strength=np.clip((level-level.max())/12,-2,0)
    f[:,0]*=np.sqrt(40)
    d=np.diff(f,axis=0)
    d/=np.maximum(np.linalg.norm(d,axis=1,keepdims=True),1e-9)
    turn=np.r_[0,np.linalg.norm(d[1:]-d[:-1],axis=1),0]
    bend=gaussian_filter1d(turn,1.5)
    return np.stack([bend,strength,np.sin(np.pi*GRID)])


def predict(features,params):
    # Integrate positive time per unit of acoustic distance.
    cost=np.exp(np.asarray(params)@features)
    t=np.r_[0,np.cumsum(cost[1:]+cost[:-1])]
    return t/t[-1]
