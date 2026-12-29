# カメラのレンズに、似た形の別の物に置き換わった風景が写っている絵。山=おにぎり
import cairocffi as C,numpy as np,cv2,math,random
N=1024;random.seed(4)
def layer():
    s=C.ImageSurface(C.FORMAT_ARGB32,N,N);return s,C.Context(s)
def arr(s): return np.frombuffer(bytes(s.get_data()),np.uint8).reshape(N,N,4).copy()
rng=np.random.default_rng(3)
# 紙のざらつきと、手描きの縁のゆれ
def noise(sc,seed):
    r=np.random.default_rng(seed);return cv2.resize(r.standard_normal((N//sc+2,N//sc+2)).astype(np.float32),(N,N),interpolation=cv2.INTER_CUBIC)
grain=noise(5,1)*2.4+noise(26,2)*3.2
wx,wy=noise(22,5)*2.6,noise(22,6)*2.6
X,Y=np.meshgrid(np.arange(N,dtype=np.float32),np.arange(N,dtype=np.float32))
def paste(base,draw,k=1):
    s,c=layer();draw(c);a=cv2.remap(arr(s),X+wx*k,Y+wy*k,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype(np.float32);al=a[...,3:]/255
    a[...,:3]+=grain[...,None]*al;return base*(1-al)+np.clip(a[...,:3],0,255)
def rgb(h): return tuple(int(h[i:i+2],16)/255 for i in(0,2,4))
def fill(c,h,a=1): c.set_source_rgba(*rgb(h),a);c.fill()
def line(c,h,w): c.set_source_rgb(*rgb(h));c.set_line_width(w);c.set_line_cap(C.LINE_CAP_ROUND);c.set_line_join(C.LINE_JOIN_ROUND);c.stroke()
def ell(c,x,y,a,b,r=0): c.save();c.translate(x,y);c.rotate(r);c.scale(a,b);c.arc(0,0,1,0,7);c.restore()
def blobpath(c,pts):
    n=len(pts);m=[((pts[i][0]+pts[(i+1)%n][0])/2,(pts[i][1]+pts[(i+1)%n][1])/2) for i in range(n)];c.move_to(*m[-1])
    for i in range(n):
        p0=m[i-1];p=pts[i];q=m[i];c.curve_to(p0[0]+(p[0]-p0[0])*2/3,p0[1]+(p[1]-p0[1])*2/3,q[0]+(p[0]-q[0])*2/3,q[1]+(p[1]-q[1])*2/3,*q)
    c.close_path()
def sky(c): c.rectangle(-9,-9,N+18,N+18);fill(c,'9fd8ea')
def onigiri(c,x,y,k,sh='fdfdf8'):
    c.save();c.translate(x,y);c.scale(k,k)
    P=[(0,-300),(120,-250),(290,70),(270,240),(0,250),(-270,240),(-290,70),(-120,-250)]
    blobpath(c,P);fill(c,'e6e4dc');c.translate(-7,-9);blobpath(c,[(a*.97,b*.97) for a,b in P]);fill(c,sh)
    r=random.Random(int(x))
    for _ in range(46):
        a,b=r.uniform(-190,190),r.uniform(-200,190)
        if abs(a)<(b+300)*.52: ell(c,a,b,14,6.5,r.uniform(0,3));c.set_source_rgb(*rgb('ebe9e1'));c.set_line_width(4);c.stroke()
    blobpath(c,[(-96,60),(96,60),(104,80),(104,238),(0,246),(-104,238),(-104,80)]);fill(c,'2f3a35');c.move_to(-66,96);c.line_to(-66,206);line(c,'45534c',9);c.restore()
def hill(c):
    blobpath(c,[(-80,700),(200,650),(520,690),(830,640),(1110,690),(1110,1110),(-80,1110)]);fill(c,'9ccc5c')
    blobpath(c,[(-80,850),(260,800),(640,860),(1110,800),(1110,1110),(-80,1110)]);fill(c,'86bb4b')
# レンズの中の風景
b=np.zeros((N,N,3),np.float32)
for d in(sky,lambda c:onigiri(c,512,500,1.22),hill): b=paste(b,d)
CX,CY,R=512,512,330
view=cv2.resize(b,(R*2,R*2),interpolation=cv2.INTER_AREA)
# レンズ。外から、筒、目盛りの付いた輪、内側の段
def back(c): c.rectangle(-9,-9,N+18,N+18);fill(c,'f9d65c')
def shade(c): ell(c,CX+6,CY+22,458,458);fill(c,'e0b63e')
def barrel(c):
    ell(c,CX,CY,456,456);fill(c,'3a3c41');ell(c,CX,CY,418,418);fill(c,'d3d6da');ell(c,CX,CY,398,398);fill(c,'2b2d31')
    # 筒に刻まれた目盛り
    for k in range(-5,6):
        t=-math.pi/2+k*.105;n=22 if k%5 else 34;c.move_to(CX+math.cos(t)*352,CY+math.sin(t)*352);c.line_to(CX+math.cos(t)*(352+n),CY+math.sin(t)*(352+n));line(c,'d9553f' if k==0 else 'eceef0',9)
    ell(c,CX,CY,344,344);fill(c,'17181b')
b=np.zeros((N,N,3),np.float32)
for d in(back,shade,barrel): b=paste(b,d,.45)
full=b.copy();full[CY-R:CY+R,CX-R:CX+R]=view
s,c=layer();ell(c,CX,CY,R,R);fill(c,'ffffff');m=cv2.remap(arr(s),X+wx*.45,Y+wy*.45,cv2.INTER_LINEAR)[...,3:].astype(np.float32)/255
b=b*(1-m)+full*m
# ガラスの映り込み
def shine(c):
    c.set_line_cap(C.LINE_CAP_ROUND);c.set_source_rgba(1,1,1,.9);c.set_line_width(34)
    c.arc(CX,CY,R-52,3.45,4.2);c.stroke();c.arc(CX,CY,R-52,4.42,4.5);c.stroke()
    c.set_source_rgba(1,1,1,.4);c.set_line_width(20);c.arc(CX,CY,R-44,.35,1.0);c.stroke()
b=paste(b,shine,.6)
cv2.imwrite('app-icon-1024.png',np.clip(b,0,255).astype(np.uint8))
