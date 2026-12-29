# カメラのレンズに、似た形の別の物に置き換わった風景が写っている絵。山=おにぎり、太陽=みかん、木=ブロッコリー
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
def rrect(c,x,y,w,h,r):
    c.new_sub_path()
    for px,py,t in((x+w-r,y+r,-1),(x+w-r,y+h-r,0),(x+r,y+h-r,1),(x+r,y+r,2)): c.arc(px,py,r,t*math.pi/2,(t+1)*math.pi/2)
    c.close_path()
# レンズの中の風景
b=np.zeros((N,N,3),np.float32)
for d in(sky,lambda c:(c.save(),c.translate(-70,30),sun(c),c.restore()),lambda c:onigiri(c,420,520,1.2),hill,lambda c:broc(c,800,740,1.15)): b=paste(b,d)
CX,CY,R=512,574,252
view=cv2.resize(b,(R*2,R*2),interpolation=cv2.INTER_AREA)
# カメラ
def back(c): c.rectangle(-9,-9,N+18,N+18);fill(c,'9fd8ea')
def shade(c): rrect(c,92,292,856,560,92);fill(c,'5b8fa3',.35)
def top(c):
    rrect(c,196,218,132,110,30);fill(c,'d9553f')                         # シャッター
    blobpath(c,[(352,330),(384,170),(440,158),(584,158),(640,170),(672,330)]);fill(c,'5b4a42')
def body(c):
    rrect(c,80,268,864,560,92);fill(c,'5b4a42')
    rrect(c,80,268,864,150,75);fill(c,'fdf8ec');c.rectangle(80,340,864,84);fill(c,'fdf8ec')
    rrect(c,764,312,112,64,20);fill(c,'f9d65c');rrect(c,776,322,50,22,11);fill(c,'fdf0b8')  # フラッシュ
def ring(c): ell(c,CX,CY,R+56,R+56);fill(c,'fdf8ec');ell(c,CX,CY,R+22,R+22);fill(c,'3d322c')
b=np.zeros((N,N,3),np.float32)
for d in(back,shade,top,body,ring): b=paste(b,d)
full=b.copy();full[CY-R:CY+R,CX-R:CX+R]=view
s,c=layer();ell(c,CX,CY,R,R);fill(c,'ffffff');m=cv2.remap(arr(s),X+wx,Y+wy,cv2.INTER_LINEAR)[...,3:].astype(np.float32)/255
b=b*(1-m)+full*m
def shine(c): c.arc(CX,CY,R-38,3.5,4.3);c.set_source_rgba(1,1,1,.85);c.set_line_width(26);c.set_line_cap(C.LINE_CAP_ROUND);c.stroke()
b=paste(b,shine)
cv2.imwrite('app-icon-1024.png',np.clip(b,0,255).astype(np.uint8))
