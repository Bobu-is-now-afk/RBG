import test from 'node:test';
import assert from 'node:assert/strict';
import { createDishFlight } from '../src/components/dishFlight.js';

test('forward and reverse scroll release all three overlays at the padded menu anchor', t => {
  const dishes = ['large','small','xo'].map(product => ({ dataset: { product }, style: {} }));
  let flying, bottom = 720;
  const form = {
    querySelectorAll: () => dishes,
    querySelector: selector => {
      const index = dishes.findIndex(d => selector.includes(d.dataset.product));
      assert.ok(index >= 0);
      return { getBoundingClientRect: () => ({ top: 300 + 140*index, left: 120, width: 100, height: 100 }) };
    },
    toggleAttribute: (_,value) => { flying = value; },
  };
  const paint = createDishFlight(
    { closest: () => form, getBoundingClientRect: () => ({ bottom }) },
    { offsetHeight: 720, querySelector: () => ({ getBoundingClientRect: () => ({ left: 320, top: 120, width: 400, height: 400 }) }) },
  );
  globalThis.innerWidth = 1280;
  t.after(() => { delete globalThis.innerWidth; });
  paint();
  assert.equal(flying,false);
  bottom = 300;
  paint();
  assert.equal(flying,true);
  assert.equal(new Set(dishes.map(d => d.style.transform)).size,3);
  bottom = 3;
  paint();
  assert.equal(flying,false);
  bottom = 500;
  paint();
  assert.equal(flying,true);
  bottom = 725;
  paint();
  assert.equal(flying,false);
});
