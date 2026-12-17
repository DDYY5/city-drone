import fs from 'fs';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;
export const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco3d.createDecoderModule(),'draco3d.encoder':await draco3d.createEncoderModule(),'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
export async function readB3dm(f){
  const b=fs.readFileSync(f);
  const ftj=b.readUInt32LE(12),ftb=b.readUInt32LE(16),btj=b.readUInt32LE(20),btb=b.readUInt32LE(24);
  const ft=JSON.parse(b.slice(28,28+ftj).toString());
  let glb=b.slice(28+ftj+ftb+btj+btb);
  // glb json chunk
  const jl=glb.readUInt32LE(12);const json=JSON.parse(glb.slice(20,20+jl).toString().replace(/\0+$/,'').trim());
  let rtc=ft.RTC_CENTER||json.extensions?.CESIUM_RTC?.center||[0,0,0];
  if(json.extensions)delete json.extensions.CESIUM_RTC;
  for(const k of ['extensionsRequired','extensionsUsed'])if(json[k]){json[k]=json[k].filter(x=>x!=='CESIUM_RTC');if(!json[k].length)delete json[k]}
  const rest=glb.slice(20+jl);
  let js=Buffer.from(JSON.stringify(json));const pad=(4-js.length%4)%4;js=Buffer.concat([js,Buffer.alloc(pad,0x20)]);
  const head=Buffer.alloc(20);head.write('glTF',0);head.writeUInt32LE(2,4);head.writeUInt32LE(20+js.length+rest.length,8);head.writeUInt32LE(js.length,12);head.write('JSON',16);
  const doc=await io.readBinary(new Uint8Array(Buffer.concat([head,js,rest])));
  return {doc,rtc,ft};
}
