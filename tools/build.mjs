import {build} from 'esbuild';
await build({entryPoints:['src/intro3d.js'],bundle:true,minify:true,format:'esm',target:'es2020',outfile:'assets/js/intro3d.js',legalComments:'none',logLevel:'info'});
