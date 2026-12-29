import assert from 'node:assert/strict';
import {pickFeedEditorial} from '../src/views/home.mjs';
const hero={id:1,title:'designated',image:'/hero.webp'};
const ordinary=[{id:2,title:'no image'},{id:3,title:'video with image',image:'/video.webp',article_type:'video'}];
const result=pickFeedEditorial({top:hero,hero:[hero],rest:ordinary,all:[hero,...ordinary]});
assert.deepEqual(result.heroSlides.map(a=>a.id),[1,3]);
assert.deepEqual(result.topNews.map(a=>a.id),[2]);
assert.equal(new Set(result.topNews.map(a=>a.id)).size,result.topNews.length);
console.log('PASS homepage fallback for sparse pictures, no duplicate headline');