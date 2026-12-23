# Shared reading and signal tools for the measured point tracks.
import json,pathlib
import numpy as np
from scipy.signal import butter,sosfiltfilt,welch,detrend
HERE=pathlib.Path(__file__).parent
def load(name,least=.6):
    d=json.loads((HERE/f'{name}.json').read_text());t=np.array(d['t']);P={}
    for k,v in d['p'].items():
        a=np.array([x if x else [np.nan]*3 for x in v],float)
        a[(a[:,2]<least)|(a[:,2]>1.001),:2]=np.nan   # above one: flat picture, no texture
        P[k]=a[:,:2]
    return t,P,d
def fill(x):
    x=np.array(x,float);ok=np.isfinite(x)
    return np.interp(np.arange(len(x)),np.flatnonzero(ok),x[ok]) if ok.sum()>2 else x
def band(x,fs,lo=None,hi=None,order=3):
    x=fill(x)
    if lo and hi:sos=butter(order,[lo,hi],'band',fs=fs,output='sos')
    elif lo:sos=butter(order,lo,'high',fs=fs,output='sos')
    else:sos=butter(order,hi,'low',fs=fs,output='sos')
    return sosfiltfilt(sos,x)
def spectrum(x,fs,n=128):
    f,p=welch(detrend(fill(x)),fs,nperseg=min(n,len(x)),noverlap=min(n,len(x))//2)
    return f,p
def peaks(x,fs,n=128,top=4,lo=.4):
    f,p=spectrum(x,fs,n);ix=[i for i in range(1,len(p)-1) if p[i]>p[i-1] and p[i]>=p[i+1] and f[i]>=lo]
    ix.sort(key=lambda i:-p[i]);return [(round(float(f[i]),2),round(float(np.sqrt(p[i]*(f[1]-f[0]))),3)) for i in ix[:top]]
def rms(x):x=np.asarray(x);x=x[np.isfinite(x)];return float(np.sqrt(np.mean((x-x.mean())**2)))
def rows(name,x,fs,unit,scale=1):
    x=fill(x)*scale
    out=[rms(x)]+[rms(band(x,fs,a,b)) for a,b in [(None,.8),(.8,3),(3,7),(7,fs/2*.93)]]
    p2p=np.percentile(x,99)-np.percentile(x,1)
    print(f'{name:26s} rms {out[0]:7.3f} | <0.8 {out[1]:6.3f} | 0.8-3 {out[2]:6.3f} | 3-7 {out[3]:6.3f} | >7 {out[4]:6.3f} | 1-99% {p2p:7.3f} {unit} | peaks {peaks(x,fs)}')
