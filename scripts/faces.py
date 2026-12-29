# 題名からは分からないが顔が描かれている素材を探し、public/engine/faces.bin(題名のハッシュの一覧)を作る。素材を増やしたときに、リポジトリの直下で実行する
import numpy as np,io,json,time,cv2,onnxruntime as ort,os
from multiprocessing import Pool
from PIL import Image
S='public/irasutoya/';R=np.fromfile(S+'rec.bin','<u4').reshape(-1,8)
fn='public/models/face.onnx'
sess=None
def one(i):
    global sess
    if sess is None:
        o=ort.SessionOptions();o.intra_op_num_threads=1;sess=ort.InferenceSession(fn,o)
    o,s=int(R[i,1]),int(R[i,2]);f=open(S+'pack-%02d.bin'%(s>>20),'rb');f.seek(o);m=Image.open(io.BytesIO(f.read(s&1048575))).convert('RGBA')
    b=Image.new('RGBA',m.size,'white');b.alpha_composite(m);b=b.convert('RGB');best=0
    for sz in(220,480):
        k=sz/max(b.size);q=b.resize((max(1,int(b.width*k)),max(1,int(b.height*k))));c=np.full((640,640,3),255,np.float32);c[80:80+q.height,80:80+q.width]=np.asarray(q)[:,:,::-1]
        x=sess.run(None,{sess.get_inputs()[0].name:c.transpose(2,0,1)[None]});d=dict(zip([a.name for a in sess.get_outputs()],x))
        for st in(8,16,32): best=max(best,float(np.sqrt(np.clip(d[f'cls_{st}'],0,1)*np.clip(d[f'obj_{st}'],0,1)).max()))
    return best
if __name__=='__main__':
    t=time.time()
    with Pool(os.cpu_count()) as p: v=np.array(p.map(one,range(len(R)),chunksize=100))
    N=json.load(open(S+'names.json'))
    def h(t):
        x=2166136261
        for u in np.frombuffer(t.encode('utf-16-le'),'<u2'): x=((x^int(u))*16777619)&0xffffffff
        return x
    H=np.array(sorted({h(N[i]) for i in range(len(N)) if v[i]>.6 and not R[i,3]&4}),dtype='<u4');H.tofile('public/engine/faces.bin');print(len(H))
