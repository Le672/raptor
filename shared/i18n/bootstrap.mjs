import {startTheme} from '../theme/browser.mjs';
import '../analytics/client.mjs';
import {startPageTranslation} from './client.mjs';
startTheme();
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>startPageTranslation(),{once:true});
else startPageTranslation();
