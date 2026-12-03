import test from 'node:test';
import assert from 'node:assert/strict';
import {envelope, flows, job, defaults, delivered} from './transform.ts';

const now = Date.UTC(2026, 0, 1, 12);
const t = now / 1000;
const point = {latitude: 0.1234, longitude: 0.5678};
const weather = {dt:t, main:{temp:12.4,humidity:80}, wind:{speed:2,deg:45}, weather:[{id:800}]};
const air = dt => ({dt, components:{pm2_5:0,pm10:10,so2:2,no2:4,o3:18}});
const inputs = [weather, {list:[{...weather,pop:0.25}]}, {list:[air(t),air(t+3600)]}, {list:[air(t-3600),air(t)]}];
for (const [i,flow] of flows.entries()) test(flow,async()=>{
  const j = job(flow,point,now);
  const raw = {...inputs[i],coord:{lat:j.point.latitude,lon:j.point.longitude}};
  const id = '00000000-0000-4000-8000-000000000001';
  const batch = envelope(j,raw,now,defaults,'OpenWeather',id);
  assert.equal(batch.source.responseId,id);
  assert.deepEqual(batch.source.returnedPoint,j.point);
  assert.equal(delivered(batch,new Date(now).toISOString(),true).cache.servedFrom,'edge');
  if (i===0) assert.equal(batch.data.sample.windKmh.value,7.2);
  if (i===1) assert.equal(batch.data.samples[0].precipitationProbabilityPct.value,25);
  if (i>=2) assert.equal(batch.data.samples[0].ugM3.pm25.value,0);
  if(process.env.EALO_REFERENCE){
    const ref=await import(process.env.EALO_REFERENCE);
    const expected=ref.envelope(ref.job(flow,point,now),raw,now,ref.defaults,'OpenWeather');
    assert.deepEqual(batch,{...expected,source:{...expected.source,responseId:id}});
  }
});
