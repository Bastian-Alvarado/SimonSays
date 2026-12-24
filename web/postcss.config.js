/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */

import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/*
  Tailwind writes space-y-* and divide-* as "any child after another":
    .space-y-2 > :not([hidden]) ~ :not([hidden])
  A page with one such rule restyles everything that follows whenever a child
  is put in or taken out, in every list there is, whether or not it uses the
  class. In the dock, where the newest line goes in before two hundred others,
  a chat message cost a phone 180 ms. "Any child but the first" picks the same
  ones, with the same weight, and costs next to nothing.
*/
const TAIL = ':not([hidden]) ~ :not([hidden])';
export const cheapSpacing = () => ({
  postcssPlugin: 'cheap-spacing',
  Rule(rule) {
    if (rule.selector.includes(TAIL)) rule.selector = rule.selector.split(TAIL).join(':not([hidden]):not(:first-child)');
  },
});
cheapSpacing.postcss = true;

export default {
  plugins: [tailwindcss(), cheapSpacing(), autoprefixer()],
};
