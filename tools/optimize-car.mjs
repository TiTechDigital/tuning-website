// Usage: node tools/optimize-car.mjs <source.glb> <out.glb> [lengthMetres=4.7] [flip]
// Prepares any car GLB for the scroll "garage": real-world size (metres), centred on the floor, nose towards +Z,
// the 4 wheels kept as separate meshes named REI_Wheel_<FL|FR|RL|RR>_n (so the site can roll them), everything else
// merged by material, textures -> WebP (<=1024px), quantized + meshopt. Pass "flip" if the car comes out backwards.
// Needs: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,prune,flatten,join,textureCompress,quantize,meshopt,getBounds,weld,simplify,transformPrimitive,joinPrimitives} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const [src,out,lenArg,flipArg]=process.argv.slice(2);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(src);const root=doc.getRoot();const scene=root.getDefaultScene();
// wheel assemblies authored as groups ("3DWheel Front L" …, often hundreds of pieces): remember membership before flattening
const GROUP=/^3D ?Wheel[ _]?(Front|Rear)[ _]?(L|R)/i, corner={};
for(const g of root.listNodes()){const m=g.getName().match(GROUP);if(!m)continue;const k=(m[1][0].toUpperCase()==='F'?'F':'R')+m[2].toUpperCase();
 const walk=n=>{if(n.getMesh())corner[n.getName()+'#'+root.listNodes().indexOf(n)]=k;n.listChildren().forEach(walk)};walk(g);}
const memberOf=n=>corner[n.getName()+'#'+root.listNodes().indexOf(n)];
const members=root.listNodes().filter(n=>n.getMesh()&&memberOf(n)).map(n=>[n,memberOf(n)]);
await doc.transform(dedup(),flatten(),prune());
// bake world transforms and merge mesh nodes by material (+ attribute layout) into new root-level meshes;
// wheel groups get their own merged meshes named REI_Wheel_<corner>_n, everything else is merged unnamed
const grouped=!!members.length;
function mergeNodes(nodes,name){const byKey=new Map();
 const det=M=>M[0]*(M[5]*M[10]-M[6]*M[9])-M[4]*(M[1]*M[10]-M[2]*M[9])+M[8]*(M[1]*M[6]-M[2]*M[5]);
 for(const n of nodes){const M=n.getWorldMatrix();for(const pr of n.getMesh().listPrimitives()){const c=pr.clone();for(const sem of c.listSemantics())c.setAttribute(sem,c.getAttribute(sem).clone());   // deep copy: accessors may be shared
  if(c.getIndices())c.setIndices(c.getIndices().clone());transformPrimitive(c,M);
  if(det(M)<0&&c.getIndices()&&c.getMode()===4){const ix=c.getIndices().clone();const a=ix.getArray().slice();   // mirrored instance: keep faces outward
   for(let t=0;t+2<a.length;t+=3){const x=a[t+1];a[t+1]=a[t+2];a[t+2]=x;}ix.setArray(a);c.setIndices(ix);}
  const key=[pr.getMaterial()?.getName()||'',pr.getMode(),c.listSemantics().slice().sort().join(),!!c.getIndices()].join('|');
  if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(c);}}
 let i=0;for(const [,prims] of byKey){const j=prims.length>1?joinPrimitives(prims):prims[0];if(prims.length>1)prims.forEach(x=>x.dispose());
  const id=name?`${name}_${++i}`:'';scene.addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(j)));}
 nodes.forEach(n=>n.dispose());}
{
 const byK={};const wheelSet=new Set();
 for(const [n,k] of members){if(n.isDisposed())continue;(byK[k]||=[]).push(n);wheelSet.add(n);}
 const rest=root.listNodes().filter(n=>n.getMesh()&&!wheelSet.has(n)&&!n.getSkin());
 for(const [k,nodes] of Object.entries(byK)) mergeNodes(nodes,`REI_Wheel_${k}`);
 if(rest.length>40) mergeNodes(rest,'');            // many small pieces: merge them all (models with few meshes keep join() below)
 // drop the now-empty hierarchy
 for(const n of root.listNodes()) if(!n.getMesh()&&!n.listChildren().length&&n.getParentNode()) n.dispose();
 await doc.transform(prune());
}
// world-space box of a node's mesh
const nodeBox=n=>{const m=n.getMesh();const M=n.getWorldMatrix();const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
 for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION');const v=[0,0,0];for(let i=0;i<a.getCount();i+=Math.max(1,a.getCount()>>9)){a.getElement(i,v);
  const w=[0,1,2].map(r=>M[r]*v[0]+M[4+r]*v[1]+M[8+r]*v[2]+M[12+r]);for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);}}}
 return {mn,mx,c:mn.map((x,k)=>(x+mx[k])/2),s:mn.map((x,k)=>mx[k]-x)};};
let b=getBounds(scene);const size=b.max.map((x,i)=>x-b.min[i]);
const alongX=size[0]>size[2];
// wrap everything in a fixer node: rotate so length runs along Z, scale to metres, centre, sit on y=0
const fix=doc.createNode('REI_Fix');for(const n of scene.listChildren()){scene.removeChild(n);fix.addChild(n);}scene.addChild(fix);
const L=+(lenArg||4.7), s=L/Math.max(size[0],size[2]);
const rot=alongX?[0,Math.SQRT1_2,0,Math.SQRT1_2]:[0,0,0,1];
fix.setScale([s,s,s]).setRotation(rot);
b=getBounds(scene);fix.setTranslation([-(b.min[0]+b.max[0])/2,-b.min[1],-(b.min[2]+b.max[2])/2]);
// nose direction: the engine (or failing that the heavier half of the light geometry) is at the front for most road cars;
// an explicit "flip" overrides
const meshNodes=root.listNodes().filter(n=>n.getMesh());
const frontW=meshNodes.filter(n=>/^REI_Wheel_F/.test(n.getName())), rearW=meshNodes.filter(n=>/^REI_Wheel_R/.test(n.getName()));
const eng=frontW.length?[]:meshNodes.filter(n=>/engine|motor/i.test(n.getName()+n.getMesh().listPrimitives().map(p=>p.getMaterial()?.getName()).join()));
let frontSign=1;
if(eng.length){const z=eng.map(n=>nodeBox(n).c[2]).reduce((a,x)=>a+x,0)/eng.length;frontSign=z>=0?1:-1;console.log('engine centroid z',z.toFixed(2));}
if(frontW.length&&rearW.length){const zf=frontW.map(n=>nodeBox(n).c[2]).reduce((a,x)=>a+x,0)/frontW.length,zr=rearW.map(n=>nodeBox(n).c[2]).reduce((a,x)=>a+x,0)/rearW.length;
 frontSign=zf>=zr?1:-1;console.log('front wheels z',zf.toFixed(2),'rear',zr.toFixed(2));}
if(flipArg==='flip')frontSign*=-1;
if(frontSign<0){const q=fix.getRotation();// pre-multiply 180° about Y
 const r=[0,1,0,0];const m=(a,b)=>[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
 fix.setRotation(m(r,q));const t=fix.getTranslation();fix.setTranslation([-t[0],t[1],-t[2]]);}
// wheels: meshes whose name/material says wheel/tyre/rim (not calipers/brakes), grouped by corner
const WHEEL=/wheel|tire|tyre|\brim/i, NOT=/steer|spare|brake|cal+iper|arch|well/i;
let nW=0;const cnt={};
for(const n of meshNodes){if(grouped){if(!/^REI_Wheel_/.test(n.getName())){n.setName('');n.getMesh().setName('');}else nW++;continue;}
 const tag=n.getName()+' '+n.getMesh().listPrimitives().map(p=>p.getMaterial()?.getName()).join(' ');
 if(WHEEL.test(tag)&&!NOT.test(tag)){const bx=nodeBox(n);if(bx.s[1]<.3||bx.s[1]>1.1){n.setName('');n.getMesh().setName('');continue;}
  const k=(bx.c[2]>0?'F':'R')+(bx.c[0]>0?'L':'R');const id=`REI_Wheel_${k}_${cnt[k]=(cnt[k]||0)+1}`;n.setName(id);n.getMesh().setName(id);nW++;}
 else{n.setName('');n.getMesh().setName('');}}
console.log('wheel meshes',nW,cnt);
await doc.transform(
 join({keepMeshes:false,keepNamed:true}),weld(),
 simplify({simplifier:MeshoptSimplifier,ratio:.6,error:.0004}),
 textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:80}),
 quantize({quantizePosition:14,quantizeNormal:10,quantizeTexcoord:12}),
 meshopt({encoder:MeshoptEncoder,level:'high'}),prune());
await io.write(out,doc);
b=getBounds(scene);console.log('bounds m',b.min.map(x=>+x.toFixed(2)),b.max.map(x=>+x.toFixed(2)));
console.log('prims',root.listMeshes().reduce((a,m)=>a+m.listPrimitives().length,0),'mats',root.listMaterials().length);
