import React, { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import {
  Banner, Body, Button, CompanyLogo, Label, Row, Screen, Signature, brandingUrl,
  useAuth, useI18n, useTheme, spacing, radius, ONOOBI,
} from '@statewide/shared';
import { takeAccess, setAccess } from '../src/accessStore';
import { printHtml } from '../src/exporters';

/** Access delivery: shown once after creating an employee or reissuing access. Credentials live only in memory. */
export default function Access() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { company } = useAuth();
  const [a] = useState(takeAccess());
  const [showPw, setShowPw] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!a) {
    return <Screen><Banner tone="info" text={t('access.expired')} /><Button title={t('common.back')} onPress={() => router.back()} /></Screen>;
  }
  const loginLine = a.login_email.endsWith('.employees.onoobi.app')
    ? `${t('auth.company_id')}: ${a.company_code}\n${t('auth.username')}: ${a.username}`
    : `${t('auth.email')}: ${a.login_email}`;
  const message = [
    t('access.msg_hello', { name: a.full_name.split(' ')[0] }),
    t('access.msg_intro', { company: a.company_name }),
    '',
    `${t('access.app')}: ${a.app_url}`,
    loginLine,
    a.temporary_password ? `${t('access.temp_password')}: ${a.temporary_password}` : '',
    a.activation_link ? `\n${t('access.activation_link')}: ${a.activation_link}` : '',
    '',
    t('access.msg_first'),
  ].filter((x) => x !== '').join('\n');

  const copy = async () => { await Clipboard.setStringAsync(message); setCopied(true); setTimeout(() => setCopied(false), 2500); };
  const whatsapp = () => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`);
  const email = () => Linking.openURL(`mailto:?subject=${encodeURIComponent(t('access.mail_subject', { company: a.company_name }))}&body=${encodeURIComponent(message)}`);
  const welcomeDoc = () => {
    const color = theme.primary;
    const logo = brandingUrl(company?.branding?.logo_light_path || company?.branding?.logo_path);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#0F1115;padding:40px;max-width:640px;margin:auto}
      h1{font-size:26px;margin:24px 0 8px} .muted{color:#6B7080} .box{border:1px solid #E6E7EB;border-radius:12px;padding:18px;margin:18px 0}
      .k{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#6B7080} .v{font-size:18px;font-weight:700;margin-bottom:10px}
      .bar{height:6px;background:${color};border-radius:3px} footer{margin-top:40px;font-size:11px;color:#6B7080}
      ol li{margin:6px 0}</style></head><body>
      <div class="bar"></div>
      ${logo ? `<img src="${logo}" style="height:48px;margin-top:24px"/>` : `<h2>${esc(a.company_name)}</h2>`}
      <h1>${esc(t('access.welcome_title', { name: a.full_name }))}</h1>
      <p class="muted">${esc(t('access.msg_intro', { company: a.company_name }))}</p>
      <div class="box">
        <div class="k">${esc(t('access.app'))}</div><div class="v">${esc(a.app_url)}</div>
        <div class="k">${esc(t('auth.company_id'))}</div><div class="v">${esc(a.company_code)}</div>
        <div class="k">${esc(t('auth.username'))}</div><div class="v">${esc(a.username)}</div>
        ${a.temporary_password ? `<div class="k">${esc(t('access.temp_password'))}</div><div class="v">${esc(a.temporary_password)}</div>` : ''}
      </div>
      <ol>
        <li>${esc(t('access.step1'))}</li><li>${esc(t('access.step2'))}</li><li>${esc(t('access.step3'))}</li><li>${esc(t('access.step4'))}</li>
      </ol>
      <footer>${esc(ONOOBI.signature)}</footer></body></html>`;
    printHtml(html, `Welcome-${a.username}.pdf`);
  };

  const box = { padding: spacing(5), borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, gap: spacing(3) } as const;
  return (
    <Screen edges={['bottom']}>
      <View style={{ maxWidth: 640, width: '100%', alignSelf: 'center', gap: spacing(4) }}>
        <Row gap={3}>
          {company && <CompanyLogo name={company.trade_name} branding={company.branding} size={36} />}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: theme.text }}>{a.full_name}</Text>
            <Body muted>{a.company_name} · {a.company_code}</Body>
          </View>
        </Row>
        <Banner tone="warning" text={t('access.once')} />

        <View style={box}>
          <Label>{t('access.credentials')}</Label>
          <Cred label={t('access.app')} value={a.app_url} />
          {a.login_email.endsWith('.employees.onoobi.app') ? (
            <>
              <Cred label={t('auth.company_id')} value={a.company_code} />
              <Cred label={t('auth.username')} value={a.username} />
            </>
          ) : <Cred label={t('auth.email')} value={a.login_email} />}
          {a.temporary_password && (
            <Row style={{ justifyContent: 'space-between' }}>
              <Cred label={t('access.temp_password')} value={showPw ? a.temporary_password : '••••••••••'} />
              <Button title={showPw ? t('access.hide') : t('access.show')} variant="ghost" onPress={() => setShowPw((v) => !v)} />
            </Row>
          )}
          <Body muted style={{ fontSize: 12 }}>{t('access.first_login')}</Body>
        </View>

        {(a.activation_link || a.app_url) && (
          <View style={[box, { alignItems: 'center' }]}>
            <Label>{a.activation_link ? t('access.qr_activation') : t('access.qr_app')}</Label>
            <View style={{ padding: 12, backgroundColor: '#FFFFFF', borderRadius: 12 }}>
              <QRCode value={a.activation_link ?? a.app_url} size={200} color="#0F1115" backgroundColor="#FFFFFF" />
            </View>
            <Body muted style={{ fontSize: 12, textAlign: 'center' }}>{a.activation_link ? t('access.qr_hint') : t('access.qr_app_hint')}</Body>
          </View>
        )}

        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          <Button style={{ flexGrow: 1 }} title={copied ? t('access.copied') : t('access.copy')} icon="copy-outline" variant="secondary" onPress={copy} />
          <Button style={{ flexGrow: 1 }} title="WhatsApp" icon="logo-whatsapp" variant="secondary" onPress={whatsapp} />
          <Button style={{ flexGrow: 1 }} title={t('access.email')} icon="mail-outline" variant="secondary" onPress={email} />
          <Button style={{ flexGrow: 1 }} title={t('access.welcome_doc')} icon="document-text-outline" variant="secondary" onPress={welcomeDoc} />
        </Row>
        <Button title={t('common.done')} big onPress={() => { setAccess(null); router.replace('/employees'); }} />
        <Signature />
      </View>
    </Screen>
  );
}

function Cred({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 11, color: theme.textMuted, fontWeight: '700', letterSpacing: 0.8 }}>{label.toUpperCase()}</Text>
      <Text selectable style={{ fontSize: 17, fontWeight: '700', color: theme.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}
