export const CAMPAIGN_MISSIONS = Object.freeze(['restore-power', 'stabilize-pressure']);
export function createCampaign() {
  return { phase: 'cutscene', missionIndex: 0, completed: [], monsterReleased: false, crusherUsed: false, extracted: false };
}
export function beginCampaignMissions(campaign) {
  return campaign.phase === 'cutscene' ? { ...campaign, phase: 'missions' } : campaign;
}
export function completeCampaignMission(campaign, missionId) {
  const expected = CAMPAIGN_MISSIONS[campaign.missionIndex];
  if (campaign.phase !== 'missions' || missionId !== expected || !expected) return { campaign, accepted: false, releasedMonster: false };
  const completed = [...campaign.completed, missionId];
  const releasedMonster = completed.length === CAMPAIGN_MISSIONS.length;
  return { campaign: { ...campaign, completed, missionIndex: campaign.missionIndex + 1, phase: releasedMonster ? 'monster' : 'missions', monsterReleased: releasedMonster }, accepted: true, releasedMonster };
}
export function containCampaignMonster(campaign) {
  if (campaign.phase !== 'monster' || !campaign.monsterReleased || campaign.crusherUsed) return { campaign, accepted: false };
  return { campaign: { ...campaign, phase: 'escape', crusherUsed: true }, accepted: true };
}
export function finishCampaignExtraction(campaign) {
  if (campaign.phase !== 'escape' || !campaign.crusherUsed) return campaign;
  return { ...campaign, phase: 'complete', extracted: true };
}
