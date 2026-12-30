import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePlayerStatePayload} from './multiplayer.js';
test('achata o antigo formato aninhado de posição',()=>{const s=normalizePlayerStatePayload({state:{x:12,y:.6,z:-14,yaw:1.2,sprinting:true}});assert.equal(s.x,12);assert.equal(s.y,.6);assert.equal(s.z,-14);assert.equal(s.yaw,1.2);assert.equal(s.sprinting,true);});
test('aceita estado plano sem criar camada aninhada',()=>{const s=normalizePlayerStatePayload({x:-2,z:9,hidden:true});assert.equal(s.x,-2);assert.equal(s.z,9);assert.equal(s.hidden,true);});
test('posições e avatares inválidos ficam em valores seguros',()=>{const s=normalizePlayerStatePayload({x:'NaN',z:Infinity,yaw:'bad',avatar:{color:'#ff0000',suit:'face'}});assert.equal(s.x,0);assert.equal(s.z,0);assert.equal(s.yaw,0);assert.deepEqual(s.avatar,{color:'#69776b',suit:'utility'});});
