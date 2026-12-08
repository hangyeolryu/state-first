// 상담 신청(inquiries) 문서가 생성되면 Trigger Email from Firestore 확장(firestore-send-email)이
// 감시하는 컬렉션(기본 mail)에 메일 문서를 쓴다. 실제 발송·재시도·전달 상태(delivery.*)는 확장이 처리.
'use strict';

const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { setGlobalOptions, logger } = require('firebase-functions/v2');
const { defineString } = require('firebase-functions/params');

initializeApp();

// Firestore (default) DB가 nam5(미국 멀티리전)라 트리거 함수도 us-central1에 둔다.
setGlobalOptions({ region: 'us-central1', maxInstances: 5 });

// 수신 주소: 코드에 넣지 않고 배포 파라미터로 받는다(firebase deploy 시 프롬프트 → functions/.env.state-first 저장).
const NOTIFY_TO = defineString('NOTIFY_TO', {
  description: '상담 신청 알림을 받을 이메일 주소(쉼표로 여러 개)',
  input: { text: { validationRegex: '^[^@\\s]+@[^@\\s]+(\\s*,\\s*[^@\\s]+@[^@\\s]+)*$', validationErrorMessage: '이메일 형식이 아니야' } },
});
const MAIL_COLLECTION = defineString('MAIL_COLLECTION', {
  description: 'Trigger Email 확장이 감시하는 컬렉션 이름',
  default: 'mail',
});

const CONTACT_KO = { kakao: '카카오톡 ID', email: '이메일', phone: '전화번호' };
const FIT_KO = { reach: '도전', match: '적정', safe: '안정' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, max = 1000) => String(v ?? '').slice(0, max);

function kst(date) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(date) + ' KST';
}

function pickCreatedAt(data, event) {
  const ts = data.createdAt;
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (event && event.time) return new Date(event.time);
  return new Date();
}

// 메일 본문(텍스트·HTML)을 만든다. 모든 사용자 입력은 길이 제한 + HTML 이스케이프.
function buildMail(id, data, createdAt) {
  const name = str(data.name, 40) || '(이름 없음)';
  const contactType = CONTACT_KO[data.contactType] || str(data.contactType, 20) || '-';
  const contact = str(data.contact, 80) || '-';
  const grade = str(data.grade, 20) || '-';
  const memo = str(data.memo, 1000);
  const schools = Array.isArray(data.schools) ? data.schools.slice(0, 12).map((s) => str(s, 80)) : [];
  const results = data.results && typeof data.results === 'object' ? data.results : {};
  const top = Array.isArray(results.top) ? results.top.slice(0, 8) : [];
  const regions = Array.isArray(results.regions) ? results.regions.slice(0, 3) : [];
  const when = kst(createdAt);

  const topLines = top.map((r, i) => `${i + 1}. ${str(r.n, 80)} · ${Number(r.pct) || 0}% · ${FIT_KO[r.fit] || str(r.fit, 10) || '-'}`);
  const regionLines = regions.map((r, i) => `${i + 1}. ${str(r.s, 10)} · ${Number(r.pct) || 0}%`);

  const subject = `[State First] 상담 신청 · ${name} (${contactType})`;

  const text = [
    `State First 상담 신청이 들어왔어.`,
    ``,
    `이름: ${name}`,
    `연락: ${contactType} · ${contact}`,
    `학년: ${grade}`,
    `메모: ${memo || '-'}`,
    ``,
    `관심 학교 (${schools.length}곳):`,
    ...(schools.length ? schools.map((s) => `- ${s}`) : ['- (없음)']),
    ``,
    `매칭 TOP ${top.length}:`,
    ...(topLines.length ? topLines : ['- (없음)']),
    ``,
    `지역 TOP ${regions.length}:`,
    ...(regionLines.length ? regionLines : ['- (없음)']),
    ``,
    `접수 시각: ${when}`,
    `문서: inquiries/${id}`,
  ].join('\n');

  const li = (arr, empty) => (arr.length ? arr.map((x) => `<li>${esc(x)}</li>`).join('') : `<li>${esc(empty)}</li>`);
  const html = `<!doctype html><html lang="ko"><body style="font-family:-apple-system,Segoe UI,Roboto,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;font-size:15px;line-height:1.55;color:#111">
<h2 style="margin:0 0 12px">State First 상담 신청</h2>
<table cellpadding="4" style="border-collapse:collapse">
<tr><td style="color:#666">이름</td><td><b>${esc(name)}</b></td></tr>
<tr><td style="color:#666">연락</td><td>${esc(contactType)} · ${esc(contact)}</td></tr>
<tr><td style="color:#666">학년</td><td>${esc(grade)}</td></tr>
<tr><td style="color:#666;vertical-align:top">메모</td><td style="white-space:pre-wrap">${esc(memo || '-')}</td></tr>
<tr><td style="color:#666">접수</td><td>${esc(when)}</td></tr>
</table>
<h3 style="margin:18px 0 6px">관심 학교 (${schools.length}곳)</h3><ul style="margin:0">${li(schools, '(없음)')}</ul>
<h3 style="margin:18px 0 6px">매칭 TOP ${top.length}</h3><ol style="margin:0">${li(topLines.map((l) => l.replace(/^\d+\.\s/, '')), '(없음)')}</ol>
<h3 style="margin:18px 0 6px">지역 TOP ${regions.length}</h3><ol style="margin:0">${li(regionLines.map((l) => l.replace(/^\d+\.\s/, '')), '(없음)')}</ol>
<p style="color:#888;font-size:12px;margin-top:20px">Firestore 문서: inquiries/${esc(id)}</p>
</body></html>`;

  return { subject, text, html };
}

exports.notifyInquiry = onDocumentCreated('inquiries/{id}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const id = event.params.id;
  const data = snap.data() || {};
  const createdAt = pickCreatedAt(data, event);
  const { subject, text, html } = buildMail(id, data, createdAt);

  const to = NOTIFY_TO.value().split(',').map((s) => s.trim()).filter(Boolean);
  if (!to.length) {
    logger.error('NOTIFY_TO 파라미터가 비어 있어 알림을 보내지 않음', { id });
    return;
  }

  const mail = {
    to,
    message: { subject, text, html },
    inquiryId: id,
    createdAt: FieldValue.serverTimestamp(),
  };
  // 신청자가 이메일을 남겼으면 바로 답장할 수 있게 replyTo로 넣는다.
  if (data.contactType === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.contact || ''))) {
    mail.replyTo = String(data.contact).slice(0, 80);
  }

  // 문서 ID를 inquiry ID로 고정해 재시도(이벤트 중복 전달) 시 메일이 두 번 가지 않게 한다.
  await getFirestore().collection(MAIL_COLLECTION.value()).doc(`inquiry-${id}`).set(mail);
  logger.info('상담 신청 알림 메일 문서 생성', { id, to: to.length, collection: MAIL_COLLECTION.value() });
});

exports._buildMail = buildMail; // 테스트용
