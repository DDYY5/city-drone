// PLATEAU b3dm leaf tiles -> lightweight glb (local ENU, meshopt, KTX2)
import fs from 'fs';
import sharp from 'sharp';
import {encodeToKTX2} from 'ktx2-encoder';
import {Document} from '@gltf-transform/core';
import {EXTMeshoptCompression,KHRTextureBasisu,KHRMeshQuantization} from '@gltf-transform/extensions';
import {weld,simplify,quantize,reorder,dedup,prune} from '@gltf-transform/functions';
import {MeshoptSimplifier,MeshoptEncoder} from 'meshoptimizer';
import {readB3dm,io} from './b3dm.mjs';
await MeshoptSimplifier.ready;

const LON0=136.9066,LAT0=35.1815,GEOID=37.5;
const R=Math.PI/180,a=6378137,f=1/298.257223563,e2=f*(2-f);
const sl=Math.sin(LAT0*R),cl=Math.cos(LAT0*R),so=Math.sin(LON0*R),co=Math.cos(LON0*R);
const N0=a/Math.sqrt(1-e2*sl*sl);
const O=[N0*cl*co,N0*cl*so,N0*(1-e2)*sl];
// ECEF -> three.js local (x=east, y=up, z=south)
function enu(X,Y,Z,out,o){
  const dx=X-O[0],dy=Y-O[1],dz=Z-O[2];
  const e=-so*dx+co*dy, n=-sl*co*dx-sl*so*dy+cl*dz, u=cl*co*dx+cl*so*dy+sl*dz;
  // 地球の丸みを補正（原点から離れるほど下がる分を戻す）
  const curv=(e*e+n*n)/(2*a);
  out[o]=e;out[o+1]=u+curv-GEOID;out[o+2]=-n;
}
function toLonLat(x,y,z){ // local -> lon/lat (逆変換)
  const e=x,n=-z,u=y+GEOID-(e*e+n*n)/(2*a);
  const X=O[0]-so*e-sl*co*n+cl*co*u, Y=O[1]+co*e-sl*so*n+cl*so*u, Z=O[2]+cl*n+sl*u;
  const lon=Math.atan2(Y,X),p=Math.hypot(X,Y);let lat=Math.atan2(Z,p*(1-e2));
  for(let k=0;k<4;k++){const s=Math.sin(lat),N=a/Math.sqrt(1-e2*s*s),h=p/Math.cos(lat)-N;lat=Math.atan2(Z,p*(1-e2*N/(N+h)))}
  return [lon/R,lat/R];
}
const AZ=17,AN=2**AZ;
const pix=(lon,lat)=>[(lon+180)/360*AN*256,(1-Math.asinh(Math.tan(lat*R))/Math.PI)/2*AN*256];
async function aerialMosaic(px0,py0,px1,py1){
  const tx0=Math.floor(px0/256),ty0=Math.floor(py0/256),tx1=Math.floor(px1/256),ty1=Math.floor(py1/256);
  const W=(tx1-tx0+1)*256,H=(ty1-ty0+1)*256,comp=[];
  for(let x=tx0;x<=tx1;x++)for(let y=ty0;y<=ty1;y++){const f=`/tmp/pl/aerial/${x}_${y}.jpg`;if(fs.existsSync(f)&&fs.statSync(f).size>0)comp.push({input:f,left:(x-tx0)*256,top:(y-ty0)*256})}
  const base=await sharp({create:{width:W,height:H,channels:3,background:{r:110,g:112,b:115}}}).composite(comp).png().toBuffer();
  const L=Math.floor(px0)-tx0*256,T=Math.floor(py0)-ty0*256,w=Math.max(1,Math.ceil(px1-px0)),h=Math.max(1,Math.ceil(py1-py0));
  return {img:await sharp(base).extract({left:L,top:T,width:Math.min(w,W-L),height:Math.min(h,H-T)}).png().toBuffer(),x0:Math.floor(px0),y0:Math.floor(py0),w:Math.min(w,W-L),h:Math.min(h,H-T)};
}
const PAL=[[.85,.84,.81],[.81,.83,.85],[.88,.86,.81],[.79,.8,.82],[.85,.82,.77],[.75,.78,.81]];
const decode=async b=>{const {data,info}=await sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true});return {width:info.width,height:info.height,data:new Uint8Array(data)}};
async function ktx(img,max){
  const png=await sharp(img).resize(max,max,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  const k=await encodeToKTX2(new Uint8Array(png),{isUASTC:false,qualityLevel:110,compressionLevel:2,generateMipmap:true,isSetKTX2SRGBTransferFunc:true,imageDecoder:decode});
  return k;
}
async function avgColor(img){const s=await sharp(img).resize(1,1).raw().toBuffer();return [s[0]/255,s[1]/255,s[2]/255]}

const ward=process.argv[2],outDir=`/tmp/pl/out2/${ward}`;fs.mkdirSync(outDir,{recursive:true});
const meta=JSON.parse(fs.readFileSync(`/tmp/pl/raw/${ward}/meta.json`));
const index=[];
for(const [i,l] of meta.leaves.entries()){
  const fo=`${outDir}/${i}.json`;
  if(fs.existsSync(fo)){index.push(JSON.parse(fs.readFileSync(fo)));continue}
  let src;try{src=await readB3dm(l.file)}catch(err){console.error('read fail',l.file,err.message);continue}
  const {doc,rtc}=src;const root=doc.getRoot();
  // collect geometry
  const parts=[];let min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9];
  for(const node of root.listNodes()){
    const mesh=node.getMesh();if(!mesh)continue;
    const M=node.getWorldMatrix();
    for(const p of mesh.listPrimitives()){
      const pos=p.getAttribute('POSITION');if(!pos)continue;
      const n=pos.getCount(),arr=new Float32Array(n*3),v=[0,0,0];
      for(let k=0;k<n;k++){
        pos.getElement(k,v);
        const x=M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],y=M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13],z=M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14];
        // glTF y-up -> 3D Tiles z-up: (x, -z, y)
        enu(rtc[0]+x,rtc[1]-z,rtc[2]+y,arr,k*3);
        for(let c=0;c<3;c++){min[c]=Math.min(min[c],arr[k*3+c]);max[c]=Math.max(max[c],arr[k*3+c])}
      }
      const uv=p.getAttribute('TEXCOORD_0');
      const idx=p.getIndices()?p.getIndices().getArray():null;
      const mat=p.getMaterial();const tex=mat?.getBaseColorTexture();
      parts.push({pos:arr,uv:uv?uv.getArray().slice():null,idx:idx?Uint32Array.from(idx):null,tex,color:mat?mat.getBaseColorFactor().slice(0,3):[.8,.8,.8]});
    }
  }
  if(!parts.length)continue;
  // 写真のない部分: 屋根(上向きの面)と壁に分ける
  const nparts=[];let roofPts=[];
  for(const p of parts){
    if(p.tex&&p.uv){nparts.push(p);continue}
    const ix=p.idx||Uint32Array.from({length:p.pos.length/3},(_,k)=>k);
    const roof=[],wall=[],wuv=[];
    for(let t=0;t<ix.length;t+=3){
      const A=ix[t]*3,B=ix[t+1]*3,C=ix[t+2]*3,P=p.pos;
      const ux=P[B]-P[A],uy=P[B+1]-P[A+1],uz=P[B+2]-P[A+2],vx=P[C]-P[A],vy=P[C+1]-P[A+1],vz=P[C+2]-P[A+2];
      let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const nl=Math.hypot(nx,ny,nz)||1;nx/=nl;ny/=nl;nz/=nl;
      const tri=[A,B,C];
      if(Math.abs(ny)>0.5){for(const q of tri){roof.push(P[q],P[q+1],P[q+2])}}
      else{for(const q of tri){wall.push(P[q],P[q+1],P[q+2])}}
    }
    let col=p.color;if(col[0]>0.95&&col[1]>0.95&&col[2]>0.95)col=PAL[(i*7+ +ward)%PAL.length];
    if(roof.length){const rp=new Float32Array(roof);nparts.push({pos:rp,idx:null,roof:true,color:col});roofPts.push(rp)}
    if(wall.length)nparts.push({pos:new Float32Array(wall),idx:null,facade:true,color:col});
  }
  parts.length=0;parts.push(...nparts);
  // 屋根用の航空写真（区画の範囲を切り抜く）
  let aerial=null;
  if(roofPts.length){
    let a0=1e18,b0=1e18,a1=-1e18,b1=-1e18;
    for(const rp of roofPts)for(let k=0;k<rp.length;k+=3){const [lo,la]=toLonLat(rp[k],rp[k+1],rp[k+2]);const [px,py]=pix(lo,la);a0=Math.min(a0,px);b0=Math.min(b0,py);a1=Math.max(a1,px);b1=Math.max(b1,py)}
    aerial=await aerialMosaic(a0-1,b0-1,a1+1,b1+1);
    for(const p of parts)if(p.roof){const uv=new Float32Array(p.pos.length/3*2);for(let k=0;k<p.pos.length/3;k++){const [lo,la]=toLonLat(p.pos[k*3],p.pos[k*3+1],p.pos[k*3+2]);const [px,py]=pix(lo,la);uv[k*2]=(px-aerial.x0)/aerial.w;uv[k*2+1]=(py-aerial.y0)/aerial.h}p.uv=uv;p.tex='aerial'}}
  const c=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
  const radius=Math.hypot(max[0]-min[0],max[1]-min[1],max[2]-min[2])/2;
  const texImgs=new Map();for(const p of parts)if(p.tex&&!texImgs.has(p.tex))texImgs.set(p.tex,p.tex==='aerial'?aerial.img:p.tex.getImage());
  
  const entry={w:+ward,i,c:c.map(x=>+x.toFixed(2)),r:+radius.toFixed(1),y0:+min[1].toFixed(1),y1:+max[1].toFixed(1),t:parts.some(p=>p.tex&&p.tex!=='aerial')};
  for(const lvl of ['h','l']){
    const d=new Document();const buf=d.createBuffer();
    const sc=d.createScene();const nd=d.createNode().setTranslation(c);sc.addChild(nd);
    const ms=d.createMesh();nd.setMesh(ms);
    const ktxCache=new Map();
    for(const p of parts){
      const n=p.pos.length/3,lp=new Float32Array(n*3);
      for(let k=0;k<n;k++){lp[k*3]=p.pos[k*3]-c[0];lp[k*3+1]=p.pos[k*3+1]-c[1];lp[k*3+2]=p.pos[k*3+2]-c[2]}
      const prim=d.createPrimitive().setAttribute('POSITION',d.createAccessor().setType('VEC3').setArray(lp).setBuffer(buf));
      if(p.idx)prim.setIndices(d.createAccessor().setType('SCALAR').setArray(p.idx).setBuffer(buf));
      const mat=d.createMaterial().setMetallicFactor(0).setRoughnessFactor(1);
      if(p.tex&&p.uv){
        // 遠景用は小さいテクスチャ、近景用は1024px まで
        const key=p.tex;let t=ktxCache.get(key);
        if(!t){const big=key==='aerial'?(lvl==='h'?512:128):(lvl==='h'?2048:512);const img=await ktx(texImgs.get(key),big);t=d.createTexture().setImage(img).setMimeType('image/ktx2');ktxCache.set(key,t)}
        prim.setAttribute('TEXCOORD_0',d.createAccessor().setType('VEC2').setArray(p.uv).setBuffer(buf));
        mat.setBaseColorTexture(t);
      }else if(p.facade){
        mat.setName('facade').setBaseColorFactor([...p.color,1]);
      }else{
        mat.setBaseColorFactor([...p.color,1]);
      }
      prim.setMaterial(mat);ms.addPrimitive(prim);
    }
    d.createExtension(KHRTextureBasisu).setRequired(true);
    await d.transform(dedup(),weld(),...(lvl==='l'?[simplify({simplifier:MeshoptSimplifier,ratio:0.3,error:0.01,lockBorder:false})]:[]),prune(),reorder({encoder:MeshoptEncoder}),quantize({quantizePosition:16,quantizeTexcoord:12}));
    d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
    const glb=await io.writeBinary(d);
    fs.writeFileSync(`${outDir}/${i}_${lvl}.glb`,glb);
    entry[lvl]=glb.length;
  }
  fs.writeFileSync(fo,JSON.stringify(entry));index.push(entry);
  if(i%20===0)console.log(ward,i,'/',meta.leaves.length,entry.h,entry.l,entry.t);
}
fs.writeFileSync(`${outDir}/index.json`,JSON.stringify(index));
console.log('done',ward,index.length);
