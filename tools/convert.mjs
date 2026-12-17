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
const decode=async b=>{const {data,info}=await sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true});return {width:info.width,height:info.height,data:new Uint8Array(data)}};
async function ktx(img,max){
  const png=await sharp(img).resize(max,max,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  const k=await encodeToKTX2(new Uint8Array(png),{isUASTC:false,qualityLevel:110,compressionLevel:2,generateMipmap:true,isSetKTX2SRGBTransferFunc:true,imageDecoder:decode});
  return k;
}
async function avgColor(img){const s=await sharp(img).resize(1,1).raw().toBuffer();return [s[0]/255,s[1]/255,s[2]/255]}

const ward=process.argv[2],outDir=`/tmp/pl/out/${ward}`;fs.mkdirSync(outDir,{recursive:true});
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
  const c=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
  const radius=Math.hypot(max[0]-min[0],max[1]-min[1],max[2]-min[2])/2;
  const texImgs=new Map();for(const p of parts)if(p.tex&&!texImgs.has(p.tex))texImgs.set(p.tex,p.tex.getImage());
  const avg=new Map();for(const [t,img] of texImgs)avg.set(t,await avgColor(img));
  const entry={w:+ward,i,c:c.map(x=>+x.toFixed(2)),r:+radius.toFixed(1),y0:+min[1].toFixed(1),y1:+max[1].toFixed(1),t:texImgs.size>0};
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
        if(!t){const img=await ktx(texImgs.get(key),lvl==='h'?1024:256);t=d.createTexture().setImage(img).setMimeType('image/ktx2');ktxCache.set(key,t)}
        prim.setAttribute('TEXCOORD_0',d.createAccessor().setType('VEC2').setArray(p.uv).setBuffer(buf));
        mat.setBaseColorTexture(t);
      }else{
        mat.setBaseColorFactor([...p.color,1]);
      }
      prim.setMaterial(mat);ms.addPrimitive(prim);
    }
    d.createExtension(KHRTextureBasisu).setRequired(true);
    await d.transform(dedup(),weld(),...(lvl==='l'?[simplify({simplifier:MeshoptSimplifier,ratio:0.3,error:0.01,lockBorder:false})]:[]),prune(),reorder({encoder:MeshoptEncoder}),quantize({quantizePosition:16,quantizeTexcoord:14}));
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
