import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  {
    files: ['vite.config.js', 'eslint.config.js', 'server/**/*.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  // design-check runs Node, and passes its audit function into the page
  {
    files: ['scripts/**/*.mjs', '.claude/hooks/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
];
