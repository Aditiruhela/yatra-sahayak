const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Yatra = require('../business-time.js');
const source = n => fs.readFileSync(require('node:path').join(__dirname,'..',n),'utf8');
function functionSource(file,name) {
 const text = source(file), begin=text.indexOf(`async function ${name}(`);
 const end=text.indexOf('\n}',begin);
 return text.slice(begin,end+2);
}
// A deliberately small serialized transaction double. Not a Firestore emulator.
function database(initial) {
 let data=structuredClone(initial), tail=Promise.resolve();
 const ref=path=>({path});
 return {collection:c=>({doc:id=>ref(c+'/'+id)}), read:()=>data,
 runTransaction(fn) { const work=tail.then(async()=>{
 const working=structuredClone(data);
 const tx={get:async r=>({exists:r.path in working,data:()=>working[r.path]}),
 set:(r,v)=>{working[r.path]=structuredClone(v)},update:(r,v)=>{Object.assign(working[r.path],structuredClone(v))}};
 const result=await fn(tx);data=working;return result;
 });tail=work.catch(()=>{});return work;}};
}
function cancelHarness(data) {
 const db=database(data), messages=[];
 const context={db,Yatra,Date,console:{error(){}},confirm:()=>true,alert:m=>messages.push(m),loadBookings(){},currentFamilyDocId:'ABC123'};
 vm.createContext(context);vm.runInContext(functionSource('mybookings.js','cancelBooking'),context);
 return {db,messages,cancel:()=>context.cancelBooking('b1')};
}
const future='2099-04-01';
function sample(extra={}) {return {'families/ABC123':{members:[{},{}],bookings:[{bookingId:'b1',visitDate:future,slotId:'n_slot1',status:'confirmed',...extra}]},[ 'slots/'+future+'_n_slot1']:{bookedCount:2}};}
test('IST date rolls over before UTC date',()=>assert.equal(Yatra.date(new Date('2026-11-06T19:00:00Z')),'2026-11-07'));
test('festival 1 AM slot belongs to next civil date',()=>assert.equal(new Date(Yatra.start('2026-11-06','f_slot19')).toISOString(),'2026-11-06T19:30:00.000Z'));
test('festival slot stays valid until 2 AM IST',()=>{
 assert.equal(Yatra.past('2026-11-06','f_slot19',Date.parse('2026-11-06T20:29:00Z')),false);
 assert.equal(Yatra.past('2026-11-06','f_slot19',Date.parse('2026-11-06T20:30:00Z')),true);
});
test('summer and winter have different afternoon slots',()=>assert.equal(Yatra.start('2026-10-01','n_slot7')-Date.parse('2026-10-01T00:00:00+05:30'),15*3600000));
test('summer slot 11 rejected',()=>assert.throws(()=>Yatra.start('2026-04-01','n_slot11')));
test('plain and legacy JSON QR decode identically',()=>assert.equal(Yatra.qr('{"familyCode":"abc123"}'),Yatra.qr('ABC123')));
test('invalid QR rejected',()=>assert.throws(()=>Yatra.qr('{"familyCode":"../bad"}')));
test('HTML is escaped',()=>assert.equal(Yatra.escape('<img>'), '&lt;img&gt;'));
test('cancellation returns people once even on repeat',async()=>{const h=cancelHarness(sample());await h.cancel();await h.cancel();assert.equal(h.db.read()['slots/'+future+'_n_slot1'].bookedCount,0);assert.equal(h.db.read()['families/ABC123'].bookings[0].status,'cancelled')});
test('checked-in cancellation rejected',async()=>{const h=cancelHarness(sample({checkStatus:'checked_in'}));await h.cancel();assert.equal(h.db.read()['slots/'+future+'_n_slot1'].bookedCount,2);assert.match(h.messages[0],/after check-in/)});
test('capacity mismatch does not partially cancel',async()=>{const data=sample();data['slots/'+future+'_n_slot1'].bookedCount=1;const h=cancelHarness(data);await h.cancel();assert.equal(h.db.read()['families/ABC123'].bookings[0].status,'confirmed')});
test('booking counts people, retries once and rejects last-place overflow',async()=>{
 const db=database({}),ctx={db,Yatra,MAX_FAMILY_SIZE:15,ONLINE_RATIO:.65,isSlotPast:()=>false};vm.createContext(ctx);vm.runInContext(functionSource('register.js','bookSlot'),ctx);
 const slot={id:'n_slot1',capacity:10},family={members:[{name:'A'},{name:'B'},{name:'C'},{name:'D'}],bookings:[{bookingId:'one'}]};
 await ctx.bookSlot(future,slot,'ABC123',family);await ctx.bookSlot(future,slot,'ABC123',family);
 assert.equal(db.read()['slots/'+future+'_n_slot1'].bookedCount,4);
 await assert.rejects(()=>ctx.bookSlot(future,slot,'DEF456',{...family,bookings:[{bookingId:'two'}]}));
 assert.equal(db.read()['slots/'+future+'_n_slot1'].bookedCount,4);
});
