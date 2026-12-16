import test from 'node:test';
import assert from 'node:assert/strict';
import {reorderVisibleCards} from '../lib/production-card-order.mjs';

test('moves a card forward and backward within its project',()=>{
 assert.deepEqual(reorderVisibleCards(['a','b','c'],['a','b','c'],'a','c'),['b','c','a']);
 assert.deepEqual(reorderVisibleCards(['a','b','c'],['a','b','c'],'c','a'),['c','a','b']);
});
test('preserves hidden cards in their slots when a filter is active',()=>{
 assert.deepEqual(reorderVisibleCards(['a','hidden','b','c'],['a','b','c'],'c','a'),['c','hidden','a','b']);
});
test('rejects cards in other projects, stale visible ordering, duplicates and no-op moves',()=>{
 assert.equal(reorderVisibleCards(['a','b'],['a','b'],'outside','a'),null);
 assert.equal(reorderVisibleCards(['a','b'],['b','a'],'a','b'),null);
 assert.equal(reorderVisibleCards(['a','b'],['a','a'],'a','b'),null);
 assert.equal(reorderVisibleCards(['a','b'],['a','b'],'a','a'),null);
});
