import { defineConfig } from 'vite-plus';

// everything but apps/ is laid out by hand, and stays that way
const ignorePatterns = [
  ...['bindings', 'examples', 'guides', 'modules', 'packages', 'plans', 'scripts', 'spec', 'test', 'vocab', '.github'].map((d) => `${d}/**`),
  '/*.*',
  'apps/*/dist/**',
  'apps/*/data/**',
  '**/*.md',
];

/** Vite+ for the whole repository. The tests run in Bun (`bun test`), since that is what the hosts run in. */
export default defineConfig({
  defaultPackage: './apps/web',
  fmt: { singleQuote: true, printWidth: 120, ignorePatterns },
  lint: {
    ignorePatterns,
    plugins: ['typescript', 'unicorn', 'oxc', 'react', 'jsx-a11y'],
    // the field that a button just opened takes the focus, and code to copy can be scrolled with the keys
    rules: { 'jsx-a11y/no-autofocus': 'off', 'jsx-a11y/no-noninteractive-tabindex': 'off' },
    options: { typeAware: true, typeCheck: true },
  },
});
