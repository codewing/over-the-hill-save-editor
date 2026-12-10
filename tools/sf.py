import struct
COMMON={}
_o=0
for s in open(__import__('os').path.join(__import__('os').path.dirname(__file__),'common.bin'),'rb').read().split(b'\0'):
    COMMON[_o]=s.decode(); _o+=len(s)+1
class R:
    def __init__(s,d,p=0,le=True): s.d=d; s.p=p; s.e='<' if le else '>'
    def u(s,fmt):
        v=struct.unpack_from(s.e+fmt,s.d,s.p); s.p+=struct.calcsize(fmt); return v[0] if len(v)==1 else v
    def cstr(s):
        e=s.d.index(b'\0',s.p); v=s.d[s.p:e].decode('utf8','replace'); s.p=e+1; return v
    def align(s,n=4): s.p=(s.p+n-1)//n*n
    def bytes_(s,n): v=s.d[s.p:s.p+n]; s.p+=n; return v
class Node:
    pass
class SF:
    def __init__(s,path):
        d=s.d=path if isinstance(path,(bytes,bytearray)) else open(path,'rb').read()
        r=R(d,0,False)
        r.u('IIII'); ver=r.u('I') if False else None
        r.p=8; s.version=r.u('I'); r.p=16
        endian=r.u('B'); r.u('3s')
        msize,fsize,s.dataOffset,_=r.u('IqqQ')
        r.e='<' if endian==0 else '>'
        s.unity=r.cstr(); r.u('i'); tt=r.u('B')
        s.types=[s.readtype(r,tt,False) for _ in range(r.u('i'))]
        s.objects=[]
        n=r.u('i')
        for _ in range(n):
            r.align(); pid,bs,bz,ti=r.u('qqIi')
            s.objects.append((pid,s.dataOffset+bs,bz,ti))
        for _ in range(r.u('i')): r.u('i'); r.align(); r.u('q')
        s.externals=[]
        for _ in range(r.u('i')):
            r.cstr(); r.bytes_(16); r.u('i'); s.externals.append(r.cstr())
        s.r=r; s.e=r.e
    def readtype(s,r,tt,ref):
        t=Node(); t.classID=r.u('i'); r.u('B'); t.scriptIdx=r.u('h')
        if t.classID==114: r.bytes_(16)
        r.bytes_(16); t.nodes=None
        if tt:
            nn,sb=r.u('ii'); raw=[]
            for _ in range(nn): raw.append(r.u('HBBIIiiiQ'))
            strs=r.bytes_(sb)
            def gs(o):
                if o&0x80000000: return COMMON.get(o&0x7fffffff,'?')
                e=strs.index(b'\0',o); return strs[o:e].decode()
            t.nodes=[(lv,gs(ts),gs(ns),bs,mf) for (v,lv,fl,ts,ns,bs,ix,mf,h) in raw]
            if not ref: [r.u('i') for _ in range(r.u('i'))]
        return t
    def tree(s,nodes):
        # build nested
        root=None; stack=[]
        for lv,ty,nm,bs,mf in nodes:
            n=[ty,nm,bs,mf,[]]
            while stack and stack[-1][0]>=lv: stack.pop()
            if stack: stack[-1][1][4].append(n)
            else: root=n
            stack.append((lv,n))
        return root
    def read(s,obj):
        pid,start,size,ti=obj; t=s.types[ti]
        if not hasattr(t,'root'): t.root=s.tree(t.nodes)
        r=R(s.d,start,s.e=='<')
        return s.rv(r,t.root)
    def rv(s,r,n):
        ty,nm,bs,mf,ch=n
        prim={'SInt8':'b','UInt8':'B','char':'c','bool':'?','SInt16':'h','UInt16':'H','short':'h','unsigned short':'H','SInt32':'i','UInt32':'I','int':'i','unsigned int':'I','Type*':'I','SInt64':'q','UInt64':'Q','long long':'q','unsigned long long':'Q','FileSize':'Q','float':'f','double':'d'}
        if ty in prim and not ch:
            v=r.u(prim[ty]); 
            if ty=='char': v=v.decode('latin1')
        elif ty=='string':
            l=r.u('i'); v=r.bytes_(l).decode('utf8','replace'); 
            r.align()
            return v
        elif ch and ch[0][0]=='Array':
            arr=ch[0]; cnt=r.u('i'); el=arr[4][1]
            PR={'SInt8':'b','SInt16':'h','UInt16':'H','SInt32':'i','UInt32':'I','int':'i','unsigned int':'I','float':'f','SInt64':'q','UInt64':'Q','double':'d','bool':'?'}
            if el[0] in ('UInt8','char') and not el[4]: v=r.bytes_(cnt)
            elif el[0] in PR and not el[4]:
                import array
                v=array.array(PR[el[0]]); v.frombytes(r.bytes_(cnt*v.itemsize))
            else: v=[s.rv(r,el) for _ in range(cnt)]
            if arr[3]&0x4000: r.align()
        elif ty=='TypelessData':
            v=r.bytes_(r.u('i'))
        else:
            v={}
            for c in ch: v[c[1]]=s.rv(r,c)
        if mf&0x4000: r.align()
        return v
