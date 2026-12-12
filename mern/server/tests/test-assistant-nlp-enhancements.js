const assert = require('assert');
const { parseNaturalDateContext } = require('../src/utils/dateParser');
const assistantIntegration = require('../src/integrations/assistant');

async function runTests() {
  console.log('--- RUNNING NLP & INTENT ASSISTANT ENHANCEMENT TESTS ---');

  // Test 1: "to phir meri kon kon si bookings h" Intent Detection
  {
    const ctx = parseNaturalDateContext('to phir meri kon kon si bookings h', []);
    assert.strictEqual(ctx.intents.isBookingLookup, true, 'Should recognize personal booking lookup');
    assert.strictEqual(ctx.intents.wantsSlots, false, 'Personal booking lookup must NOT be marked wantsSlots');
    console.log('✅ Test 1 Passed: Intent classified as isBookingLookup=true, wantsSlots=false');
  }

  // Test 2: Multi-turn slot search history followed by "to phir meri kon kon si bookings h"
  {
    const history = [
      ['user', '2026-11-27 ko slots available hain?'],
      ['assistant', 'Haan, 2026-11-27 ko slots uplabdh hain.']
    ];
    const ctx = parseNaturalDateContext('to phir meri kon kon si bookings h', history);
    assert.strictEqual(ctx.intents.isBookingLookup, true, 'Follow-up must recognize booking lookup');
    assert.strictEqual(ctx.intents.wantsSlots, false, 'Follow-up must NOT treat booking lookup as slot query');
    assert.strictEqual(ctx.explicitDateResolved, false, 'Booking lookup should not inherit explicitDateResolved from history');
    console.log('✅ Test 2 Passed: Multi-turn slot history cleanly separated from booking lookup');
  }

  // Test 3: "kl 5 logo k liye slots available h ??"
  {
    const ctx = parseNaturalDateContext('kl 5 logo k liye slots available h ??', []);
    assert.strictEqual(ctx.targetDate.dateStr, '2026-11-29', 'kl must resolve to tomorrow (2026-11-29)');
    assert.strictEqual(ctx.visitorCount, 5, 'Must extract visitorCount: 5');
    assert.strictEqual(ctx.intents.wantsSlots, true, 'Must recognize wantsSlots');
    assert.strictEqual(ctx.responseLanguage, 'hinglish', 'Must detect hinglish');
    console.log('✅ Test 3 Passed: "kl 5 logo" correctly resolves to 2026-11-29, visitorCount 5');
  }

  // Test 4: "aaj evening me 4 logon ke liye kya available hai?"
  {
    const ctx = parseNaturalDateContext('aaj evening me 4 logon ke liye kya available hai?', []);
    assert.strictEqual(ctx.targetDate.dateStr, '2026-11-28', 'aaj must resolve to today (2026-11-28)');
    assert.strictEqual(ctx.visitorCount, 4, 'Must extract visitorCount: 4');
    assert.strictEqual(ctx.timeOfDay, 'evening', 'Must extract evening');
    console.log('✅ Test 4 Passed: "aaj evening 4 logon" correctly resolves to today evening, visitorCount 4');
  }

  // Test 5: Deterministic synthesis for anonymous personal booking query
  {
    const result = await assistantIntegration.deterministicGroundedSynthesis({
      message: 'to phir meri kon kon si bookings h',
      history: [],
      user: null,
      dateContext: parseNaturalDateContext('to phir meri kon kon si bookings h', [])
    });

    assert.ok(result.reply.toLowerCase().includes('family code') || result.reply.toLowerCase().includes('sign in'),
      'Must prompt for Family Code or sign in');
    assert.ok(!result.reply.includes('seats uplabdh'), 'Must NOT dump seat counts');
    assert.ok(!result.reply.includes('2026-11-27'), 'Must NOT mention past date 2026-11-27');
    console.log('✅ Test 5 Passed: Deterministic reply prompts for Family Code without seat dump');
  }

  // Test 6: Cross-family forbidden access
  {
    const result = await assistantIntegration.deterministicGroundedSynthesis({
      message: 'Check booking for SEC001',
      history: [],
      user: { id: 'u1', role: 'pilgrim', familyCode: 'OTHER1' },
      dateContext: parseNaturalDateContext('Check booking for SEC001', [])
    });

    assert.ok(result.reply.toLowerCase().includes('forbidden'), 'Must enforce Forbidden for cross-family access');
    console.log('✅ Test 6 Passed: Cross-family access rejected with Forbidden');
  }

  console.log('\nALL 6 NLP ENHANCEMENT TESTS PASSED SUCCESSFULLY! 🎉\n');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
