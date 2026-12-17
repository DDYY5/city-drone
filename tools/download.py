import json,os,sys,urllib.request,concurrent.futures as cf
urls=json.load(open('/tmp/pl/urls.json'))
out='/tmp/pl/raw'
jobs=[]
for w in range(23101,23117):
    key=f'{w}_2_t' if f'{w}_2_t' in urls else f'{w}_1_t'
    u=urls[key]; base=u.rsplit('/',1)[0]
    t=json.load(urllib.request.urlopen(u))
    leaves=[]
    def walk(n):
        ch=n.get('children') or []
        if not ch and 'content' in n: leaves.append(n)
        for c in ch: walk(c)
    walk(t['root'])
    d=f'{out}/{w}'; os.makedirs(d,exist_ok=True)
    meta=[]
    for i,l in enumerate(leaves):
        f=f'{d}/{i}.b3dm'; meta.append({'file':f,'region':l['boundingVolume']['region'],'tex':key.endswith('2_t') and '_2_' in key})
        jobs.append((base+'/'+l['content']['uri'],f))
    json.dump({'ward':w,'key':key,'leaves':meta},open(f'{d}/meta.json','w'))
    print(w,key,len(leaves),flush=True)
def get(j):
    u,f=j
    if os.path.exists(f) and os.path.getsize(f)>0: return 0
    for _ in range(3):
        try:
            b=urllib.request.urlopen(u,timeout=60).read(); open(f,'wb').write(b); return len(b)
        except Exception as e: err=e
    print('FAIL',u,err,flush=True); return 0
with cf.ThreadPoolExecutor(12) as ex: tot=sum(ex.map(get,jobs))
print('bytes',tot)
