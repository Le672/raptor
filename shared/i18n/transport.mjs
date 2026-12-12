export async function translateTexts(items) {
  const signal=AbortSignal.timeout(45000);
  const body=JSON.stringify({items});
  let failure;
  for(const url of ['https://tools.yukino.bond/lab/api/translate','https://www.yukino.bond/api/page-translation']){
    try{
      const response=await fetch(url,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body,signal});
      if(!response.ok)throw Object.assign(new Error('translation request failed'),{status:response.status});
      const data=await response.json();
      if(!Array.isArray(data.translations)||data.translations.length!==items.length||data.translations.some(x=>typeof x!=='string'))throw Error('invalid translation response');
      return data.translations;
    }catch(error){
      failure=error;
      if(signal.aborted||error.status&&error.status!==404&&error.status<500)throw error;
    }
  }
  throw failure;
}
