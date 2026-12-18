module.exports = { plugins: [{
  postcssPlugin: 'yukino-speed-theme',
  async OnceExit(root) {
    const {transformThemeColors}=await import('../shared/theme/postcss.mjs');
    transformThemeColors().OnceExit(root);
  }
}] };
