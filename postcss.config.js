import tailwind from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import {transformThemeColors} from './shared/theme/postcss.mjs';
export default {plugins:[tailwind(),autoprefixer(),transformThemeColors()]};
