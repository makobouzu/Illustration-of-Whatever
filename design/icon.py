# 風景の部品を、似た形の別の物に置き換えた絵。山=おにぎり、太陽=みかん、雲=ひつじ、木=ブロッコリー、家=食パン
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
def paste(base,draw):
    s,c=layer();draw(c);a=cv2.remap(arr(s),X+wx,Y+wy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype(np.float32);al=a[...,3:]/255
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
def sun(c):
    ell(c,846,214,116,108);fill(c,'f39a2d');ell(c,828,190,84,72);fill(c,'f9b04a')
    c.move_to(846,116);c.line_to(852,92);line(c,'7a5a2c',14);ell(c,890,86,42,19,-.35);fill(c,'5fa548')
    for x,y in((794,240),(838,276),(892,250),(914,198),(872,226)): ell(c,x,y,5,5);fill(c,'dd8420')
def sheep(c,x,y,k,f=1):
    c.save();c.translate(x,y);c.scale(k*f,k)
    for lx in(-58,-20,28,62): c.move_to(lx,60);c.line_to(lx,104);line(c,'5b4a42',17)
    for a in range(11): t=a/11*6.283;ell(c,math.cos(t)*98,math.sin(t)*54,42,38);fill(c,'ffffff')
    ell(c,0,0,104,60);fill(c,'ffffff')
    for a,b in((-40,-14),(16,16),(44,-22)): c.arc(a,b,17,.4,4.4);line(c,'e3dcd6',7)
    ell(c,-128,-16,40,48,.15);fill(c,'5b4a42');ell(c,-96,-44,25,12,.5);fill(c,'5b4a42');ell(c,-142,-20,5.5,7);fill(c,'ffffff');ell(c,-118,-20,5.5,7);fill(c,'ffffff');c.restore()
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
def broc(c,x,y,k):
    c.save();c.translate(x,y);c.scale(k,k);blobpath(c,[(-46,20),(46,20),(40,190),(0,200),(-40,190)]);fill(c,'b9d77c')
    c.move_to(-22,70);c.line_to(-74,16);line(c,'b9d77c',34);c.move_to(22,70);c.line_to(74,16);line(c,'b9d77c',34)
    B=[(-112,-8,62),(112,-8,62),(-62,-84,74),(62,-84,74),(0,-122,72),(0,-26,88)]
    for a,b,r in B: ell(c,a,b,r,r*.92);fill(c,'3f8a3e')
    for a,b,r in B: ell(c,a-9,b-12,r*.76,r*.68);fill(c,'56a14c')
    r=random.Random(int(x))
    for _ in range(34):
        q=r.choice(B);ell(c,q[0]+r.uniform(-.6,.6)*q[2],q[1]+r.uniform(-.6,.6)*q[2],7,6);fill(c,r.choice(['7dbf66','357a36']))
    c.restore()
def bus(c): # 家=食パン
    c.save();c.translate(632,776);P=[(-150,-120),(-120,-196),(0,-176),(120,-196),(150,-120),(122,-70),(124,104),(0,112),(-124,104),(-122,-70)]
    blobpath(c,P);fill(c,'c98645');c.scale(.87,.87);c.translate(0,-4);blobpath(c,P);fill(c,'fbe3b4');c.scale(1/.87,1/.87)
    c.rectangle(-36,14,72,92);fill(c,'a8662f');ell(c,20,62,6,6);fill(c,'fbe3b4')
    for a in(-78,38): c.rectangle(a,-88,44,48);fill(c,'8fcbe0');c.rectangle(a,-88,44,48);line(c,'a8662f',7)
    c.restore()
b=np.zeros((N,N,3),np.float32)
for d in(sky,sun,lambda c:sheep(c,520,150,.74),lambda c:onigiri(c,742,560,.74,'f4f3ec'),lambda c:onigiri(c,346,500,1.06),hill,bus,lambda c:broc(c,884,790,.94),lambda c:broc(c,136,836,1.08)): b=paste(b,d)
cv2.imwrite('app-icon-1024.png',np.clip(b,0,255).astype(np.uint8))
