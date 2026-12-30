export const DEFAULT_SETTINGS=Object.freeze({volume:70,sensitivity:100,quality:'medium',reduceMotion:true});
const clamp=(value,min,max,fallback)=>{const n=Number(value);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;};
export function sanitizeSettings(value={}){return{volume:clamp(value.volume,0,100,70),sensitivity:clamp(value.sensitivity,40,180,100),quality:['low','medium','high'].includes(value.quality)?value.quality:'medium',reduceMotion:value.reduceMotion===undefined?true:Boolean(value.reduceMotion)};}
export function getGraphicsProfile(quality='medium',devicePixelRatio=1){
 const profiles={low:{dprCap:1,shadows:false,shadowMapSize:512},medium:{dprCap:1.35,shadows:true,shadowMapSize:1024},high:{dprCap:1.7,shadows:true,shadowMapSize:1536}};
 const p=profiles[quality]||profiles.medium,dpr=clamp(devicePixelRatio,.75,4,1);
 return{pixelRatio:Math.min(dpr,p.dprCap),shadows:p.shadows,shadowMapSize:p.shadowMapSize};
}
