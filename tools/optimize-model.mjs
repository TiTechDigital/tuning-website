// Usage: node tools/optimize-model.mjs <source.glb> <out.glb>
// One-off tool (not needed for deploys): npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// Source GLB is authored at 1 unit = 100 m; this rescales to metres, gives the REAR light cluster its own material
// (shared with the front lights in the source), merges draw calls by material, WebP-compresses textures (<=1024px),
// quantizes + meshopt-compresses. Geometry/UVs/materials are otherwise untouched.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression,KHRMaterialsClearcoat} from '@gltf-transform/extensions';
import {dedup,prune,flatten,join,textureCompress,quantize,meshopt,weld,getBounds,unpartition,resample} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]||'car.glb');const root=doc.getRoot();
await doc.transform(dedup());
// 1) real-world scale: model is authored at 1 unit = 100 m (cm*0.01 twice) -> scale to metres
const top=root.getDefaultScene().listChildren()[0];top.setScale([100,100,100]);
// 2) dedicated material for the REAR light cluster (shared with the front lights in the source)
const lights=root.listMaterials().find(m=>/Lights1/.test(m.getName()));
const rearLights=lights.clone().setName('REI_RearLights');
for(const n of root.listNodes()){const m=n.getMesh();if(!m)continue;
 for(const p of m.listPrimitives()) if(p.getMaterial()===lights && /RearKit/.test(n.getName())) p.setMaterial(rearLights);}
// 3) keep the spinning wheel parts (tyre+rim, hub, disc; not the caliper) as separate named meshes
//    REI_Wheel_<FL|FR|RL|RR>_<n> so the site can roll them; every other name is cleared so join() merges by material
const WHEEL={'3DWheel Front L':'FL','3DWheel Front R':'FR','3DWheel Rear L':'RL','3DWheel Rear R':'RR'};
const wheelOf=n=>{for(let p=n;p;p=p.getParentNode()) if(WHEEL[p.getName()]) return WHEEL[p.getName()];return null;};
const cnt={};
for(const n of root.listNodes()){const m=n.getMesh();if(!m)continue;const w=wheelOf(n);
 if(w && !/Brake/.test(n.getName())){const id=`REI_Wheel_${w}_${cnt[w]=(cnt[w]||0)+1}`;n.setName(id);m.setName(id);}
 else {n.setName('');m.setName('');}}
await doc.transform(
 flatten(),
 prune(),
);
const out=process.argv[3]||'bmw-m4-gt3.glb';
// keep raw (unjoined) variant for inspection renders
await doc.transform(
 join({keepMeshes:false,keepNamed:true}),
 textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:82}),
 quantize({quantizePosition:14,quantizeNormal:10,quantizeTexcoord:12}),
 meshopt({encoder:MeshoptEncoder,level:'high'}),
);
await io.write(out,doc);
const b=getBounds(root.getDefaultScene());console.log('bounds m',b.min.map(x=>+x.toFixed(2)),b.max.map(x=>+x.toFixed(2)));
console.log('prims after',root.listMeshes().reduce((a,m)=>a+m.listPrimitives().length,0),'mats',root.listMaterials().length);
