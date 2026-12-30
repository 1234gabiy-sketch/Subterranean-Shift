export const MOVEMENT_TUNING=Object.freeze({walk:8.8,sprint:13.4,crouch:4.2,waterMultiplier:0.9,sprintDrain:16,staminaRecovery:24,acceleration:24});
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const has=(keys,code)=>keys?.has?.(code)===true;
export function getMovementIntent(keys=new Set(),touchInput={},yaw=0){
  const digitalForward=(has(keys,'KeyW')?1:0)-(has(keys,'KeyS')?1:0);
  const digitalRight=(has(keys,'KeyD')?1:0)-(has(keys,'KeyA')?1:0);
  const touchY=clamp(Number(touchInput.y)||0,-1,1),touchX=clamp(Number(touchInput.x)||0,-1,1);
  const forwardAxis=digitalForward+(Math.abs(touchY)>0.15?-touchY:0),rightAxis=digitalRight+(Math.abs(touchX)>0.15?touchX:0);
  const length=Math.hypot(forwardAxis,rightAxis);if(length<0.001)return{x:0,z:0,magnitude:0};
  const scale=length>1?1/length:1,forward=forwardAxis*scale,right=rightAxis*scale;
  const x=Math.sin(yaw)*forward+Math.cos(yaw)*right,z=-Math.cos(yaw)*forward+Math.sin(yaw)*right;
  return{x,z,magnitude:Math.min(1,Math.hypot(x,z))};
}
export function getMovementSpeed({sprintRequested=false,stamina=100,crouched=false,inWater=false}={}){
  const speed=crouched?MOVEMENT_TUNING.crouch:sprintRequested&&stamina>1?MOVEMENT_TUNING.sprint:MOVEMENT_TUNING.walk;
  return inWater?speed*MOVEMENT_TUNING.waterMultiplier:speed;
}
export function approachVelocity(current,target,dt,acceleration=MOVEMENT_TUNING.acceleration){
  const safeDt=clamp(Number(dt)||0,0,0.1),safeAcceleration=clamp(Number(acceleration)||0,0,100);
  return current+(target-current)*(1-Math.exp(-safeAcceleration*safeDt));
}
export function updateStamina(current,dt,sprinting){
  const safeDt=clamp(Number(dt)||0,0,0.1);
  return clamp(current+safeDt*(sprinting?-MOVEMENT_TUNING.sprintDrain:MOVEMENT_TUNING.staminaRecovery),0,100);
}
