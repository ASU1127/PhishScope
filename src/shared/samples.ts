export const exampleUrl =
  'https://microsoft.com.verify-portal.example/sign-in?next=https%3A%2F%2Fid-check.example%2Fverify'
export const incidentUrl = 'https://lumacampus.verify-portal.example/account/verify'
export const incidentQr = 'https://luma.example.verify-portal.example/account/verify'
export const goodUrl = 'https://id.luma.example/sign-in'
export const batchExample = [
  goodUrl,
  exampleUrl,
  'https://www.luma.example/events',
  'https://paypa1-secure.example/login',
  'http://192.0.2.42:8800/account/verify',
  'not a URL',
  goodUrl,
  'https://calendar.luma.example/events/6',
  'https://go.example/redirect?url=http%3A%2F%2F192.0.2.7%2Flogin',
].join('\n')

export const mailExample = [
  'From: Luma Campus <notice@student-bulletin.example>',
  'Reply-To: Help <reply@verify-portal.example>',
  'Return-Path: <dispatch@student-bulletin.example>',
  'To: Student <learner@luma.example>',
  'Received: from messenger.example by mail.luma.example with ESMTP',
  'Authentication-Results: mail.luma.example; spf=softfail smtp.mailfrom=student-bulletin.example;',
  ' dkim=fail header.d=student-bulletin.example; dmarc=fail header.from=student-bulletin.example',
  'Subject: Luma Campus - Account notice',
  'MIME-Version: 1.0',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Training simulation. No action is needed.</p>',
  '<p>Final notice. Verify your campus account within 2 hours.</p>',
  '<a href="' + incidentUrl + '">https://id.luma.example</a>',
].join('\r\n')

export const goodMail = [
  'From: Luma Campus <news@luma.example>',
  'Reply-To: Student Services <office@luma.example>',
  'Return-Path: <dispatch@news.luma.example>',
  'To: Student <learner@luma.example>',
  'Received: from dispatch.luma.example by mail.luma.example with ESMTP',
  'Authentication-Results: mail.luma.example; spf=pass smtp.mailfrom=luma.example;',
  ' dkim=pass header.d=luma.example; dmarc=pass header.from=luma.example',
  'Subject: Luma Campus - New library hours',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Campus library hours for this week are listed at https://library.luma.example/hours .',
].join('\r\n')

export function inlineMail(base64: string) {
  return (
    mailExample.replace(
      'Content-Type: text/html; charset=utf-8',
      'Content-Type: multipart/related; boundary="scope-20-sample"\r\n\r\n--scope-20-sample\r\nContent-Type: text/html; charset=utf-8',
    ) +
    '\r\n<img src="cid:scope-qr" alt="Training QR">\r\n\r\n--scope-20-sample\r\nContent-Type: image/png; name="example.png"\r\nContent-Disposition: inline; filename="example.png"\r\nContent-ID: <scope-qr>\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
    (base64.match(/.{1,76}/g) || []).join('\r\n') +
    '\r\n--scope-20-sample--\r\n'
  )
}
