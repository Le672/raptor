import '../analytics/client.mjs';
import {startPageTranslation} from './client.mjs';
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>startPageTranslation(),{once:true});
else startPageTranslation();
