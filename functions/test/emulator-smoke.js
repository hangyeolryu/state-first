// firebase emulators:exec 안에서 실행된다(FIRESTORE_EMULATOR_HOST가 자동 설정됨).
// inquiries 문서 생성 → notifyInquiry 트리거 → mail/inquiry-<id> 문서 생성까지 확인한다.
'use strict';
const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST가 없어. `firebase emulators:exec` 안에서 실행해야 해.');
const projectId = process.env.GCLOUD_PROJECT || 'state-first';
initializeApp({ projectId });
const db = getFirestore();

const sample = {
  name: '김하늘', contactType: 'email', contact: 'student@example.com', grade: '11학년',
  memo: '컴공 희망. 캐나다 코업 관심 <script>alert(1)</script>',
  schools: ['University of Waterloo', 'UBC', 'University of Toronto'],
  answers: { grade: 'top10', budget: 7000 },
  results: {
    top: [
      { n: 'University of Waterloo', pct: 91, fit: 'reach' }, { n: 'UBC', pct: 88, fit: 'match' },
      { n: 'Simon Fraser University', pct: 84, fit: 'safe' }, { n: 'University of Toronto', pct: 83, fit: 'reach' },
      { n: 'McMaster University', pct: 80, fit: 'match' }, { n: 'Western University', pct: 78, fit: 'match' },
      { n: 'University of Calgary', pct: 75, fit: 'safe' }, { n: 'University of Alberta', pct: 73, fit: 'safe' },
    ],
    regions: [{ s: 'ON', pct: 86 }, { s: 'BC', pct: 84 }, { s: 'AB', pct: 71 }],
  },
  consent: true, ua: 'smoke-test', page: 'http://localhost/#result',
  createdAt: FieldValue.serverTimestamp(),
};

(async () => {
  const ref = await db.collection('inquiries').add(sample);
  console.log('inquiries 문서 생성:', ref.id);

  const mailRef = db.collection(process.env.MAIL_COLLECTION || 'mail').doc(`inquiry-${ref.id}`);
  let mail;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const snap = await mailRef.get();
    if (snap.exists) { mail = snap.data(); break; }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(mail, '30초 안에 mail 문서가 생성되지 않았어(함수 트리거 실패).');

  assert.deepEqual(mail.to, (process.env.NOTIFY_TO || '').split(',').map((s) => s.trim()).filter(Boolean));
  assert.equal(mail.replyTo, sample.contact);
  assert.equal(mail.inquiryId, ref.id);
  assert.match(mail.message.subject, /상담 신청 · 김하늘 \(이메일\)/);
  const t = mail.message.text;
  for (const needle of ['이름: 김하늘', '연락: 이메일 · student@example.com', '학년: 11학년', '컴공 희망',
    '관심 학교 (3곳)', '- University of Waterloo', '매칭 TOP 8', '1. University of Waterloo · 91% · 도전',
    '2. UBC · 88% · 적정', '3. Simon Fraser University · 84% · 안정', '지역 TOP 3', '1. ON · 86%', 'KST', `inquiries/${ref.id}`]) {
    assert.ok(t.includes(needle), `본문에 "${needle}" 없음:\n${t}`);
  }
  assert.ok(!mail.message.html.includes('<script>'), 'HTML 본문에 이스케이프되지 않은 <script>가 있어');
  assert.ok(mail.message.html.includes('&lt;script&gt;'), 'HTML 이스케이프 확인 실패');

  console.log('\n--- mail 문서 ---');
  console.log(JSON.stringify({ to: mail.to, replyTo: mail.replyTo, subject: mail.message.subject }, null, 2));
  console.log('\n--- text 본문 ---\n' + t);
  console.log('\n✅ 에뮬레이터 테스트 통과');
  process.exit(0);
})().catch((e) => { console.error('❌', e); process.exit(1); });
