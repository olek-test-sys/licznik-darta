# Rysuje ikony aplikacji (tarcza) bez dodatkowych bibliotek
import math, struct, zlib
BG,BK,CR,RD,GR=(18,19,15),(30,31,24),(240,227,192),(207,59,46),(28,138,85)
def px(x,y):
    r=math.hypot(x,y)/0.76
    if r>1: return BG
    if r<.10: return RD
    if r<.20: return GR
    s=int(((math.degrees(math.atan2(y,x))+9)%360)//18)%2
    if .52<r<.64 or r>.88: return RD if s else GR
    return BK if s else CR
for n in (192,512):
    raw=bytearray()
    for j in range(n):
        raw.append(0)
        for i in range(n):
            c=[px(((i+a)/n)*2-1,((j+b)/n)*2-1) for a in(.25,.75) for b in(.25,.75)]
            raw+=bytes(sum(k)//4 for k in zip(*c))
    ch=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    open(f'docs/icons/{n}.png','wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',n,n,8,2,0,0,0))+ch(b'IDAT',zlib.compress(bytes(raw),9))+ch(b'IEND',b''))
