// 상담 신청(inquiries) 문서가 생성되면 Slack Incoming Webhook으로 운영 채널에 알림을 보낸다.
// 웹훅 URL은 Secret Manager 비밀(SLACK_WEBHOOK_URL)로 받는다(코드·저장소에 넣지 않음).
'use strict';

const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { setGlobalOptions, logger } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');

initializeApp();

// Firestore (default) DB가 nam5(미국 멀티리전)라 트리거 함수도 us-central1에 둔다.
setGlobalOptions({ region: 'us-central1', maxInstances: 5 });

// 배포 시 `firebase functions:secrets:set SLACK_WEBHOOK_URL`로 저장. 에뮬레이터는 functions/.secret.local에서 읽음.
const SLACK_WEBHOOK_URL = defineSecret('SLACK_WEBHOOK_URL');

const CONTACT_KO = { kakao: '카카오톡 ID', email: '이메일', phone: '전화번호' };
const FIT_KO = { reach: '도전', match: '적정', safe: '안정' };

// Slack mrkdwn에서 특수문자 이스케이프(&, <, >). 사용자 입력은 길이 제한도 함께.
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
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

// Slack 메시지(Block Kit + 알림용 text 폴백)를 만든다.
function buildSlackMessage(id, data, createdAt, projectId) {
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

  const topLines = top.map((r, i) => `${i + 1}. ${esc(str(r.n, 80))} · ${Number(r.pct) || 0}% · ${FIT_KO[r.fit] || esc(str(r.fit, 10)) || '-'}`);
  const regionLines = regions.map((r, i) => `${i + 1}. ${esc(str(r.s, 10))} · ${Number(r.pct) || 0}%`);
  const consoleUrl = projectId
    ? `https://console.firebase.google.com/project/${projectId}/firestore/databases/-default-/data/~2Finquiries~2F${encodeURIComponent(id)}`
    : null;

  const text = `📨 상담 신청 · ${name} (${contactType} ${contact}) · 관심 ${schools.length}곳`;
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: '📨 State First 상담 신청', emoji: true } },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*이름*\n${esc(name)}` },
        { type: 'mrkdwn', text: `*연락*\n${esc(contactType)} · ${esc(contact)}` },
        { type: 'mrkdwn', text: `*학년*\n${esc(grade)}` },
        { type: 'mrkdwn', text: `*접수 시각*\n${when}` },
      ],
    },
    { type: 'section', text: { type: 'mrkdwn', text: `*메모*\n${esc(memo) || '-'}` } },
    { type: 'section', text: { type: 'mrkdwn', text: `*관심 학교 (${schools.length}곳)*\n${schools.length ? schools.map((s) => `• ${esc(s)}`).join('\n') : '-'}` } },
    { type: 'section', text: { type: 'mrkdwn', text: `*매칭 TOP ${top.length}*\n${topLines.join('\n') || '-'}` } },
    { type: 'section', text: { type: 'mrkdwn', text: `*지역 TOP ${regions.length}*\n${regionLines.join('\n') || '-'}` } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: consoleUrl ? `<${consoleUrl}|Firestore에서 보기> · inquiries/${id}` : `inquiries/${id}` }] },
  ];
  return { text, blocks, unfurl_links: false };
}

exports.notifyInquiry = onDocumentCreated({ document: 'inquiries/{id}', secrets: [SLACK_WEBHOOK_URL] }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  const id = event.params.id;
  const data = snap.data() || {};
  const db = getFirestore();

  // 같은 이벤트가 두 번 전달돼도 Slack에 두 번 올리지 않도록 notifications/<id> 생성으로 선점한다.
  try {
    await db.collection('notifications').doc(id).create({ channel: 'slack', createdAt: FieldValue.serverTimestamp() });
  } catch (e) {
    if (e && e.code === 6) { logger.info('이미 알림을 보낸 신청, 건너뜀', { id }); return; } // ALREADY_EXISTS
    throw e;
  }

  const url = SLACK_WEBHOOK_URL.value();
  if (!url) { logger.error('SLACK_WEBHOOK_URL 비밀이 비어 있어 알림을 보내지 않음', { id }); return; }

  const projectId = process.env.GCLOUD_PROJECT || process.env.PROJECT_ID || null;
  const payload = buildSlackMessage(id, data, pickCreatedAt(data, event), projectId);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.text();
  if (!res.ok) {
    // 실패하면 선점 문서를 지워 다음 전달에서 다시 시도할 수 있게 한다.
    await db.collection('notifications').doc(id).delete().catch(() => {});
    logger.error('Slack 웹훅 실패', { id, status: res.status, body: body.slice(0, 200) });
    throw new Error(`Slack webhook ${res.status}: ${body.slice(0, 200)}`);
  }
  await db.collection('notifications').doc(id).set({ sentAt: FieldValue.serverTimestamp(), status: res.status }, { merge: true });
  logger.info('Slack 알림 전송', { id, status: res.status });
});

exports._buildSlackMessage = buildSlackMessage; // 테스트용
