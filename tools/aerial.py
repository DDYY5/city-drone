import json,math,os,urllib.request,concurrent.futures as cf
LON0,LAT0=136.9066,35.1815
KX=111320*math.cos(math.radians(LAT0));KY=110940
t=json.load(open('/home/user/city-drone/data/tiles.json'))
need=set();Z=17;n=2**Z
def txy(lon,lat):return ((lon+180)/360*n,(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n)
for w,i,x,y,z,r in t:
    rr=min(r,400)+20
    lo0,la0=LON0+(x-rr)/KX,LAT0-(z+rr)/KY; lo1,la1=LON0+(x+rr)/KX,LAT0-(z-rr)/KY
    a=txy(lo0,la1);b=txy(lo1,la0)
    for X in range(int(a[0]),int(b[0])+1):
        for Y in range(int(a[1]),int(b[1])+1): need.add((X,Y))
print('tiles',len(need),flush=True)
os.makedirs('/tmp/pl/aerial',exist_ok=True)
def get(k):
    X,Y=k;f=f'/tmp/pl/aerial/{X}_{Y}.jpg'
    if os.path.exists(f):return 0
    for _ in range(3):
        try:
            b=urllib.request.urlopen(f'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{Z}/{X}/{Y}.jpg',timeout=30).read();open(f,'wb').write(b);return len(b)
        except urllib.error.HTTPError as e:
            if e.code==404:open(f,'wb').write(b'');return 0
        except Exception as e:pass
    return 0
with cf.ThreadPoolExecutor(6) as ex:tot=sum(ex.map(get,sorted(need)))
print('bytes',tot)
