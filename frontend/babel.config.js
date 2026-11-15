module.exports = {
  presets: [
    ['@babel/preset-env', { targets: { node: 'current' }, modules: 'commonjs' }],
    ['@babel/preset-typescript', { isTSX: true, allExtensions: true, onlyRemoveTypeImports: false }],
    ['@babel/preset-react', { runtime: 'automatic', importSource: 'react' }],
  ],
  compact: false,
};
