import {createWorker,OEM,PSM} from 'tesseract.js';

export async function makeReader(){
  const root=new URL('./ocr/',document.baseURI).href;
  const worker=await createWorker('rus+bel',OEM.LSTM_ONLY,{
    workerPath:root+'worker.js',corePath:root+'core.js',langPath:root,
    workerBlobURL:false,errorHandler:()=>{},
  });
  await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO});
  return worker;
}
