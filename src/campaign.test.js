import test from 'node:test';
import assert from 'node:assert/strict';
import { createCampaign, beginCampaignMissions, completeCampaignMission, containCampaignMonster, finishCampaignExtraction } from './campaign.js';
test('cutscene termina e desbloqueia a primeira missão', () => {
  const initial=createCampaign();
  assert.equal(initial.phase,'cutscene');
  assert.equal(beginCampaignMissions(initial).phase,'missions');
});
test('não permite saltar a ordem das duas missões', () => {
  const result=completeCampaignMission(beginCampaignMissions(createCampaign()),'stabilize-pressure');
  assert.equal(result.accepted,false);
  assert.equal(result.campaign.missionIndex,0);
});
test('a primeira missão conclui sem libertar o monstro', () => {
  const result=completeCampaignMission(beginCampaignMissions(createCampaign()),'restore-power');
  assert.equal(result.accepted,true);
  assert.equal(result.releasedMonster,false);
  assert.equal(result.campaign.phase,'missions');
  assert.equal(result.campaign.missionIndex,1);
});
test('a segunda missão só liberta o monstro depois das duas concluídas', () => {
  let state=beginCampaignMissions(createCampaign());
  state=completeCampaignMission(state,'restore-power').campaign;
  const result=completeCampaignMission(state,'stabilize-pressure');
  assert.equal(result.accepted,true);
  assert.equal(result.releasedMonster,true);
  assert.equal(result.campaign.phase,'monster');
  assert.equal(result.campaign.monsterReleased,true);
});
test('a prensa e o elevador exigem a sequência correta', () => {
  let state=beginCampaignMissions(createCampaign());
  state=completeCampaignMission(state,'restore-power').campaign;
  state=completeCampaignMission(state,'stabilize-pressure').campaign;
  const trapped=containCampaignMonster(state);
  assert.equal(trapped.accepted,true);
  assert.equal(trapped.campaign.phase,'escape');
  assert.equal(finishCampaignExtraction(trapped.campaign).extracted,true);
  assert.equal(finishCampaignExtraction(state).extracted,false);
});

test('não permite completar missões antes da cutscene',()=>{const r=completeCampaignMission(createCampaign(),'restore-power');assert.equal(r.accepted,false);assert.equal(r.campaign.phase,'cutscene');});
test('não permite completar a mesma missão duas vezes',()=>{let s=beginCampaignMissions(createCampaign());s=completeCampaignMission(s,'restore-power').campaign;const d=completeCampaignMission(s,'restore-power');assert.equal(d.accepted,false);assert.equal(d.campaign.completed.length,1);});
test('não permite armar a prensa antes da libertação do monstro',()=>{assert.equal(containCampaignMonster(beginCampaignMissions(createCampaign())).accepted,false);});
test('não permite duas contenções nem extração prematura',()=>{let s=beginCampaignMissions(createCampaign());s=completeCampaignMission(s,'restore-power').campaign;s=completeCampaignMission(s,'stabilize-pressure').campaign;const a=containCampaignMonster(s),b=containCampaignMonster(a.campaign);assert.equal(a.accepted,true);assert.equal(b.accepted,false);assert.equal(finishCampaignExtraction(s).extracted,false);});
