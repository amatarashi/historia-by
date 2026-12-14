import {copyFileSync,mkdirSync} from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tesseract requests exact filenames relative to langPath in both dev and production.
const publicDir='node_modules/.historia-public';
const ocr=publicDir+'/ocr';
mkdirSync(ocr,{recursive:true});
for(const code of ['rus','bel']){
  const name=code+'.traineddata.gz';
  copyFileSync('node_modules/@tesseract.js-data/'+code+'/4.0.0_best_int/'+name,ocr+'/'+name);
}
copyFileSync('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',ocr+'/core.js');
copyFileSync('node_modules/tesseract.js/dist/worker.min.js',ocr+'/worker.js');

export default defineConfig({
  publicDir,
  base: './',
  plugins: [react()],
  build: { outDir: 'dist' },
});
