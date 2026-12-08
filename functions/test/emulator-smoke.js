// firebase emulators:exec 안에서 실행된다(FIRESTORE_EMULATOR_HOST가 자동 설정됨).
// 로컬 HTTP 서버를 가짜 Slack 웹훅으로 띄우고, inquiries 문서 생성 → notifyInquiry 트리거 → 웹훅 POST 수신까지 확인한다.
// functions/.secret.local 의 SLACK_WEBHOOK_URL 이 http://127.0.0.1:8599/hook 이어야 한다.
'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST가 없어. `firebase emulators:exec` 안에서 실행해야 해.');
const projectId = process.env.GCLOUD_PROJECT || 'state-first';
initializeApp({ projectId });
const db = getFirestore();
const PORT = 8599;

const sample = {
  name: '김하늘', contactType: 'email', contact: 'student@example.com', grade: '11학년',
  memo: '컴공 희망. 캐나다 코업 관심 <script>alert(1)</script> & 장학금',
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

const received = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => { received.push({ url: req.url, headers: req.headers, body }); res.writeHead(200); res.end('ok'); });
});

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  console.log(`가짜 Slack 웹훅 수신 서버: http://127.0.0.1:${PORT}/hook`);

  const ref = await db.collection('inquiries').add(sample);
  console.log('inquiries 문서 생성:', ref.id);

  const deadline = Date.now() + 30000;
  while (!received.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 300));
  assert.ok(received.length, '30초 안에 웹훅 POST가 오지 않았어(함수 트리거 또는 .secret.local 확인).');

  const hit = received[0];
  assert.equal(hit.url, '/hook');
  assert.match(hit.headers['content-type'], /application\/json/);
  const payload = JSON.parse(hit.body);
  assert.match(payload.text, /상담 신청 · 김하늘 \(이메일 student@example.com\) · 관심 3곳/);
  const all = JSON.stringify(payload.blocks);
  for (const needle of ['*이름*\\n김하늘', '*연락*\\n이메일 · student@example.com', '*학년*\\n11학년', 'KST', '컴공 희망',
    '*관심 학교 (3곳)*', '• University of Waterloo', '*매칭 TOP 8*', '1. University of Waterloo · 91% · 도전',
    '2. UBC · 88% · 적정', '3. Simon Fraser University · 84% · 안정', '*지역 TOP 3*', '1. ON · 86%', `inquiries/${ref.id}`]) {
    assert.ok(all.includes(needle), `블록에 "${needle}" 없음:\n${all}`);
  }
  assert.ok(!all.includes('<script>'), 'mrkdwn에 이스케이프되지 않은 <script>가 있어');
  assert.ok(all.includes('&lt;script&gt;') && all.includes('&amp; 장학금'), 'mrkdwn 이스케이프 확인 실패');

  // 중복 방지 문서 확인
  await new Promise((r) => setTimeout(r, 500));
  const note = await db.collection('notifications').doc(ref.id).get();
  assert.ok(note.exists && note.data().sentAt, 'notifications/<id>에 sentAt이 없어');

  console.log('\n--- Slack payload text ---\n' + payload.text);
  console.log('\n--- blocks (mrkdwn) ---');
  for (const b of payload.blocks) {
    if (b.fields) b.fields.forEach((f) => console.log(f.text.replace(/\n/g, ' ')));
    else if (b.text) console.log(b.text.text);
    else if (b.elements) console.log(b.elements[0].text);
  }
  console.log('\n✅ 에뮬레이터 테스트 통과');
  server.close(); process.exit(0);
})().catch((e) => { console.error('❌', e); server.close(); process.exit(1); });
